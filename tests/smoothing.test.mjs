import test from 'node:test';
import assert from 'node:assert/strict';
import { makeSeries } from '../js/tides.js';
import { emaSeries, centredMean, smoothSeries, anomalySeries, anomalyAt, normalizeAvg, getAveraging, setAveraging, onAveragingChange, DEFAULT_AVG } from '../js/smoothing.js';

const MIN = 60000;
const H = 60 * MIN;
const ser = (n, step, f) => makeSeries(Array.from({ length: n }, (_, i) => [i * step, f(i * step)]));

test('EMA: constant stays constant; step approaches with time constant tau', () => {
  const c = emaSeries(ser(20, 15 * MIN, () => 2), H);
  assert.ok([...c.v].every((v) => Math.abs(v - 2) < 1e-12));
  const s = emaSeries(ser(41, 15 * MIN, (t) => (t > 0 ? 1 : 0)), H);
  // After 1 h (4 steps): 1 − e^−1.
  assert.ok(Math.abs(s.v[4] - (1 - Math.exp(-1))) < 1e-9);
});

test('EMA restarts after a long gap and is causal (no future data used)', () => {
  const s = makeSeries([[0, 0], [15 * MIN, 0], [10 * H, 5], [10 * H + 15 * MIN, 5]]);
  const e = emaSeries(s, H);
  assert.equal(e.v[2], 5);
  const a = emaSeries(ser(10, 15 * MIN, (t) => t / H), H);
  const b = emaSeries(ser(20, 15 * MIN, (t) => t / H), H);
  for (let i = 0; i < 10; i++) assert.equal(a.v[i], b.v[i]);
});

test('25 h mean: removes a 12.42 h wobble, only where the window is complete', () => {
  const P = 12.42 * H;
  const s = ser(4 * 24 * 4, 15 * MIN, (t) => 1 + 0.3 * Math.sin((2 * Math.PI * t) / P));
  const m = centredMean(s);
  assert.ok(m.length > 0);
  assert.ok(m.t[0] >= 12.5 * H && m.t[m.length - 1] <= s.t[s.length - 1] - 12.5 * H);
  // 25 h ≈ 2 periods (24.84 h): the wobble almost cancels.
  for (const v of m.v) assert.ok(Math.abs(v - 1) < 0.01, `got ${v}`);
});

test('25 h mean: no value across a gap', () => {
  const rows = [];
  for (let t = 0; t <= 60 * H; t += 15 * MIN) if (t < 20 * H || t > 23 * H) rows.push([t, 1]);
  const m = centredMean(makeSeries(rows));
  for (const t of m.t) assert.ok(t + 12.5 * H < 20 * H || t - 12.5 * H > 23 * H);
});

test('smoothSeries raw is identity; unknown mode → default', () => {
  const s = ser(5, 15 * MIN, (t) => t);
  assert.equal(smoothSeries(s, 'raw'), s);
  assert.equal(normalizeAvg('nonsense'), DEFAULT_AVG);
});

test('anomalySeries/anomalyAt: observed − tide, cached, same filter at t and t−Δt', () => {
  const tide = ser(200, 6 * MIN, (t) => Math.sin(t / H));
  const obs = ser(80, 15 * MIN, (t) => Math.sin(t / H) + 0.5);
  const a = anomalySeries(obs, tide, 'ema1');
  assert.equal(anomalySeries(obs, tide, 'ema1'), a);
  assert.ok(Math.abs(anomalyAt(obs, tide, 10 * H, 'ema1') - 0.5) < 1e-3);
  assert.ok(Math.abs(anomalyAt(obs, tide, 10 * H, 'raw') - 0.5) < 1e-3);
  assert.ok(Number.isNaN(anomalyAt(obs, tide, 10 * H, 'mean25'))); // only 20 h of data
});

test('setting: default, set, listeners', () => {
  assert.equal(getAveraging(), DEFAULT_AVG);
  const seen = [];
  const off = onAveragingChange((m) => seen.push(m));
  setAveraging('ema3');
  setAveraging('ema3');
  assert.equal(getAveraging(), 'ema3');
  assert.deepEqual(seen, ['ema3']);
  off();
  setAveraging(DEFAULT_AVG);
});
