import test from 'node:test';
import assert from 'node:assert/strict';
import { HOUR, MINUTE, DAY } from '../js/time.js';
import { makeSeries } from '../js/tides.js';
import { topContributions, MECHANISMS } from '../js/mechanisms.js';
import { noonOf, meanPressure, nwsPressure, minusTide, readoutAt, midnights } from '../js/home.js';

const PT = 'America/Los_Angeles';

test('topContributions lists the largest share first and a second only when large enough', () => {
  const row = { coastal: 0.1, ocean: 0.05, pressure: 0.2, outflow: 0.6, unexplained: 0.05 };
  const top = topContributions(row, MECHANISMS);
  assert.deepEqual(top.map((c) => c.name), ['Delta outflow', 'Air pressure']);
  assert.equal(Math.round(top[0].share * 100), 60);
  assert.equal(Math.round(top[1].share * 100), 20);
  // Pressure at 15% is below the 20% cut-off: only one is listed.
  const one = topContributions({ ...row, pressure: 0.15, outflow: 0.65 }, MECHANISMS);
  assert.equal(one.length, 1);
});

test('topContributions uses sizes, so a part that lowers the level counts too', () => {
  const top = topContributions({ pressure: -0.4, outflow: 0.5, unexplained: 0.1 }, MECHANISMS.filter((m) => !['coastal', 'ocean'].includes(m.key)));
  assert.deepEqual(top.map((c) => c.key), ['outflow', 'pressure']);
  assert.equal(top[1].value, -0.4);
});

test('topContributions is empty for an incomplete split', () => {
  assert.deepEqual(topContributions({ pressure: 0.2, unexplained: NaN }, MECHANISMS), []);
  assert.deepEqual(topContributions(null, MECHANISMS), []);
});

test('noonOf gives noon local time', () => {
  assert.equal(new Date(noonOf('2026-12-20', PT)).toISOString(), '2026-12-20T20:00:00.000Z');
  assert.equal(new Date(noonOf('2026-07-04', PT)).toISOString(), '2026-07-04T19:00:00.000Z');
});

test('meanPressure averages the models that have a value', () => {
  const s = meanPressure({ times: [0, HOUR, 2 * HOUR], series: { a: [1010, null, 1000], b: [1012, 1014, null] } }, ['a', 'b']);
  assert.deepEqual(Array.from(s.v), [1011, 1014, 1000]);
  assert.equal(meanPressure({ error: 'x' }, ['a']), null);
});

test('nwsPressure reads sea-level pressure in mb, sorted, skipping gaps and repeats', () => {
  const f = (ts, v) => ({ properties: { timestamp: ts, seaLevelPressure: { value: v } } });
  const s = nwsPressure({ features: [f('2026-12-22T05:55:00+00:00', 101960), f('2026-12-22T04:55:00+00:00', null), f('2026-12-22T03:55:00+00:00', 101860), f('2026-12-22T03:55:00+00:00', 101860)] });
  assert.deepEqual(Array.from(s.v), [1018.6, 1019.6]);
});

test('minusTide subtracts the tide-only level where there is one', () => {
  const tide = makeSeries([[0, 1], [30 * MINUTE, 2]]);
  const obs = makeSeries([[0, 1.5], [30 * MINUTE, 2.5], [5 * HOUR, 9]]);
  const a = minusTide(obs, tide);
  assert.equal(a.length, 2);
  assert.ok(Math.abs(a.v[1] - 0.5) < 1e-9);
});

test('readoutAt uses the observed level, else the forecast, and the anomaly from either', () => {
  const d = {
    obs: makeSeries([[0, 5], [15 * MINUTE, 5.2]]),
    fc: makeSeries([[0, 4], [HOUR, 6], [2 * HOUR, 6]]),
    tide: makeSeries([0, 1, 2, 3, 4].map((k) => [k * 30 * MINUTE, 4.5])),
    pObs: makeSeries([[-2 * HOUR, 1015]]),
    pFc: makeSeries([[0, 1014], [3 * HOUR, 1010]]),
  };
  const a = readoutAt(0, d);
  assert.equal(a.levelKind, 'observed');
  assert.ok(Math.abs(a.anomaly - 0.5) < 1e-9);
  assert.equal(a.pressureKind, 'observed');
  const b = readoutAt(2 * HOUR, d);
  assert.equal(b.levelKind, 'forecast');
  assert.ok(Math.abs(b.anomaly - 1.5) < 1e-9);
  assert.equal(b.pressureKind, 'forecast');
});

test('midnights lists each day boundary from the first day on', () => {
  const t0 = noonOf('2026-12-20', PT) - DAY;
  const m = midnights(t0, t0 + 3 * DAY, PT);
  assert.equal(m.length, 4);
  assert.equal(new Date(m[1]).toISOString(), '2026-12-20T08:00:00.000Z');
});
