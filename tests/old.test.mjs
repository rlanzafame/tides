import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickHighs, shiftHigh, oldNum, oldSigned, oldDayTime, oldStamp, oldShort, anomalyParts, swipeDir, OLD_VIEWS, dayHighest, forecastFor } from '../js/old.js';

const H = 3600e3;
const ev = [
  { t: 1 * H, v: 5, kind: 'H' },
  { t: 7 * H, v: 1, kind: 'L' },
  { t: 13 * H, v: 4, kind: 'H' },
  { t: 26 * H, v: 5, kind: 'H' },
  { t: 19 * H, v: 0, kind: 'L' },
  { t: 38 * H, v: 4, kind: 'H' },
];

test('pickHighs: two before and two after, lows ignored, any order', () => {
  const r = pickHighs(ev, 20 * H);
  assert.deepEqual(r.before.map((e) => e.t / H), [1, 13]);
  assert.deepEqual(r.after.map((e) => e.t / H), [26, 38]);
});

test('pickHighs: a high at t counts as after; edges give fewer', () => {
  assert.deepEqual(pickHighs(ev, 13 * H).after.map((e) => e.t / H), [13, 26]);
  assert.deepEqual(pickHighs(ev, 0).before, []);
  assert.deepEqual(pickHighs(ev, 50 * H).after, []);
  assert.deepEqual(pickHighs(null, 0), { before: [], after: [] });
});

test('shiftHigh moves by one high tide both ways', () => {
  const later = shiftHigh(ev, 20 * H, 1);
  assert.ok(later > 26 * H && later < 27 * H);
  assert.deepEqual(pickHighs(ev, later).before.map((e) => e.t / H), [13, 26]);
  const earlier = shiftHigh(ev, 20 * H, -1);
  assert.equal(earlier, 13 * H);
  assert.deepEqual(pickHighs(ev, earlier).after.map((e) => e.t / H), [13, 26]);
  assert.ok(Number.isNaN(shiftHigh(ev, 0, -1)));
  assert.ok(Number.isNaN(shiftHigh(ev, 50 * H, 1)));
});

test('formats: numbers, N/A and times', () => {
  assert.equal(oldNum(1.234), '1.23');
  assert.equal(oldNum(NaN), 'N/A');
  assert.equal(oldSigned(0.1), '+0.10');
  assert.equal(oldSigned(-0.1), '−0.10');
  assert.equal(oldSigned(undefined), 'N/A');
  const t = Date.UTC(2026, 11, 22, 13, 40);
  assert.equal(oldDayTime(t, 'UTC'), 'Tuesday, 13:40');
  assert.equal(oldStamp(t, 'UTC'), 'Tue 22 Dec 13:40');
  assert.equal(oldShort(t, 'UTC'), 'Tue 13:40');
  assert.equal(oldStamp(NaN, 'UTC'), 'N/A');
});

test('anomalyParts: shares sum to one, largest first, missing parts left out', () => {
  const list = [{ key: 'coastal' }, { key: 'pressure' }, { key: 'outflow' }, { key: 'unexplained' }];
  const p = anomalyParts({ coastal: 0.3, pressure: -0.1, outflow: NaN, unexplained: 0.1 }, list);
  assert.deepEqual(p.map((x) => x.key), ['coastal', 'pressure', 'unexplained']);
  assert.ok(Math.abs(p.reduce((s, x) => s + x.share, 0) - 1) < 1e-9);
  assert.equal(Math.round(p[0].share * 100), 60);
  assert.deepEqual(anomalyParts(null, list), []);
});

test('swipeDir: sideways only, past a threshold', () => {
  assert.equal(swipeDir(-80, 10), -1);
  assert.equal(swipeDir(80, 10), 1);
  assert.equal(swipeDir(40, 0), 0);
  assert.equal(swipeDir(80, 70), 0);
});

test('eight views; What You See second, Compare Anomaly after High Tides', () => {
  assert.deepEqual(OLD_VIEWS.map((v) => v.key), ['overview', 'about', 'plot', 'highs', 'cmphighs', 'anomaly', 'forecast', 'covariates']);
});

test('dayHighest: the higher high of the local day, with the offset', () => {
  const H = 3600e3;
  const d0 = Date.UTC(2026, 11, 24, 8); // 00:00 PST
  const ev = [
    { t: d0 + 3 * H, v: 4, kind: 'H' },
    { t: d0 + 9 * H, v: 1, kind: 'L' },
    { t: d0 + 15 * H, v: 5, kind: 'H' },
    { t: d0 + 27 * H, v: 6, kind: 'H' }, // next day
  ];
  assert.deepEqual(dayHighest(ev, '2026-12-24', 'America/Los_Angeles', 0.5), { t: d0 + 15 * H, book: 5.5 });
  assert.equal(dayHighest(ev, '2026-12-20', 'America/Los_Angeles'), null);
});

test('forecastFor: latest bulletin issued before t with a high near t', () => {
  const H = 3600e3;
  const t = 100 * H;
  const b = [
    { issued: 70 * H, extremes: [{ t: t + H, v: 5.1, kind: 'H' }] },
    { issued: 90 * H, extremes: [{ t: t - 0.5 * H, v: 5.3, kind: 'H' }, { t: t + 6 * H, v: 2, kind: 'L' }] },
    { issued: 101 * H, extremes: [{ t, v: 9, kind: 'H' }] }, // after t
    { issued: 95 * H, extremes: [{ t: t + 5 * H, v: 7, kind: 'H' }] }, // too far
  ].sort((a, c) => a.issued - c.issued);
  assert.deepEqual(forecastFor(b, t), { t: t - 0.5 * H, v: 5.3, issued: 90 * H });
  assert.equal(forecastFor([], t), null);
});
