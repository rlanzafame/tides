import test from 'node:test';
import assert from 'node:assert/strict';
import { HOUR, MINUTE } from '../js/time.js';
import { makeSeries, classifyEvents } from '../js/tides.js';
import { compareMapper, clampCycles, cyclesForLag, MAX_CYCLES, shiftedSeries, ddhhmm, higherHighs, lagToHigh, stepHigh, nextView, readoutDiff } from '../js/cyclecompare.js';

const LUNAR = 24 * HOUR + 50 * MINUTE;

// Semidiurnal tide with a diurnal inequality, events every ~6 h 12.5 min.
function events(n = 24) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = i * (LUNAR / 4);
    const kind = i % 2 === 0 ? 'H' : 'L';
    const big = Math.floor(i / 2) % 2 === 0;
    out.push({ t, kind, v: kind === 'H' ? (big ? 6 : 5) : big ? 1 : 2 });
  }
  return classifyEvents(out);
}

test('ddhhmm formats days, hours and minutes', () => {
  assert.equal(ddhhmm(LUNAR), '1d 0h 50m');
  assert.equal(ddhhmm(3 * HOUR + 5 * MINUTE), '0d 3h 5m');
  assert.equal(ddhhmm(NaN), '—');
});

test('phase mapper puts t one tidal day earlier at the same point of the cycle', () => {
  const ev = events();
  const m = compareMapper(ev);
  const t = ev[10].t + 2 * HOUR;
  assert.ok(Math.abs(m.back(t) - (t - LUNAR)) < MINUTE);
});

test('phase mapper n tidal days back steps cycle by cycle; old lags map to the nearest n', () => {
  const ev = events(48);
  const t = ev[30].t + HOUR;
  const m3 = compareMapper(ev, { kind: 'phase', n: 3 });
  assert.ok(Math.abs(m3.back(t) - (t - 3 * LUNAR)) < MINUTE);
  assert.ok(Math.abs(m3.durationAt(t) - 3 * LUNAR) < MINUTE);
  assert.equal(clampCycles(0), 1);
  assert.equal(clampCycles(30), MAX_CYCLES);
  assert.equal(cyclesForLag(2 * LUNAR + 2 * HOUR), 2);
});

test('a fixed lag from a chosen higher high lines the two highs up', () => {
  const ev = events();
  const hh = higherHighs(ev);
  assert.ok(hh.length >= 4);
  const T = hh[3].t + 20 * MINUTE;
  const lag = lagToHigh(ev, T, hh[1].t);
  assert.equal(lag, hh[3].t - hh[1].t);
  const m = compareMapper(ev, { kind: 'lag', lag });
  assert.equal(m.back(hh[3].t), hh[1].t);
  assert.ok(Number.isNaN(lagToHigh(ev, T, hh[3].t))); // not earlier
  assert.equal(stepHigh(ev, hh[2].t, -1).t, hh[1].t);
  assert.equal(stepHigh(ev, hh[2].t, 1).t, hh[3].t);
});

test('shiftedSeries draws the values of back(t) at t', () => {
  const s = makeSeries([[0, 1], [HOUR, 2], [2 * HOUR, 3], [3 * HOUR, 4]]);
  const sh = shiftedSeries(s, (t) => t - HOUR, HOUR, 4 * HOUR, 30 * MINUTE);
  assert.equal(sh.t[0], HOUR);
  assert.equal(sh.v[0], 1);
  assert.equal(sh.v[sh.length - 1], 4);
});

test('readout views cycle t → t−Δt → Δt and differences are field by field', () => {
  assert.equal(nextView('t'), 'c');
  assert.equal(nextView('c'), 'd');
  assert.equal(nextView('d'), 't');
  const d = readoutDiff({ level: 4.21, tide: 3, anomaly: 1.21, cov: 1010 }, { level: 4.92, tide: 3.2, anomaly: 1.72, cov: NaN });
  assert.ok(Math.abs(d.level + 0.71) < 1e-9);
  assert.ok(Math.abs(d.anomaly + 0.51) < 1e-9);
  assert.ok(Number.isNaN(d.cov));
});
