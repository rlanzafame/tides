import test from 'node:test';
import assert from 'node:assert/strict';
import { HOUR, MINUTE } from '../js/time.js';
import {
  makeSeries,
  interp,
  extremum,
  eventsFromSeries,
  classifyEvents,
  curveFromEvents,
  createCycleMapper,
  cycleBoundaries,
  findEvent,
  phaseAt,
  clampComparison,
  LUNAR_DAY,
  MIN_LAG,
  MAX_LAG,
} from '../js/tides.js';

// Synthetic mixed, mainly semidiurnal tide (like San Francisco Bay): M2, S2, K1, O1.
const DEG = Math.PI / 180;
const CONST = [
  { a: 1.9, speed: 28.984104, phase: 0 }, // M2 (deg/h)
  { a: 0.45, speed: 30.0, phase: 40 }, // S2
  { a: 1.2, speed: 15.041069, phase: 100 }, // K1
  { a: 0.75, speed: 13.943035, phase: 60 }, // O1
];
const T0 = Date.UTC(2026, 11, 1);
function tide(t) {
  const h = (t - T0) / HOUR;
  return 3 + CONST.reduce((s, c) => s + c.a * Math.cos((c.speed * h + c.phase) * DEG), 0);
}
function synthetic(days, step = 6 * MINUTE) {
  const rows = [];
  for (let t = T0; t <= T0 + days * 24 * HOUR; t += step) rows.push([t, tide(t)]);
  return makeSeries(rows);
}

test('interp is linear and respects gaps', () => {
  const s = makeSeries([
    [0, 0],
    [10 * MINUTE, 1],
    [120 * MINUTE, 5],
  ]);
  assert.equal(interp(s, 5 * MINUTE), 0.5);
  assert.ok(Number.isNaN(interp(s, 60 * MINUTE))); // gap of 110 min > 45 min
  assert.equal(interp(s, 60 * MINUTE, 3 * HOUR), 1 + (4 * 50) / 110);
  assert.ok(Number.isNaN(interp(s, -1)));
});

test('regular series use O(1) lookup consistently with binary search', () => {
  const s = synthetic(2);
  assert.ok(s.step > 0);
  const irregular = makeSeries([...s.t].map((t, i) => [t, s.v[i]]).filter((_, i) => i !== 7));
  for (const x of [T0 + 61 * MINUTE, T0 + 13.3 * HOUR, T0 + 40 * HOUR]) {
    assert.ok(Math.abs(interp(s, x) - interp(irregular, x)) < 0.02);
  }
});

test('events alternate and are classified into the four tide types', () => {
  const s = synthetic(10);
  const ev = classifyEvents(eventsFromSeries(s));
  assert.ok(ev.length >= 36 && ev.length <= 40, `got ${ev.length} events`);
  for (let i = 1; i < ev.length; i++) assert.notEqual(ev[i].kind, ev[i - 1].kind);
  for (const e of ev) {
    if (e.kind === 'H') assert.ok(e.type === 'HHW' || e.type === 'LHW');
    else assert.ok(e.type === 'LLW' || e.type === 'HLW');
  }
  // Every higher high is at least as high as the neighbouring highs.
  const highs = ev.filter((e) => e.kind === 'H');
  for (let i = 1; i < highs.length - 1; i++) {
    if (highs[i].type === 'HHW' && highs[i - 1].type === 'LHW' && highs[i + 1].type === 'LHW') {
      assert.ok(highs[i].v >= highs[i - 1].v && highs[i].v >= highs[i + 1].v);
    }
  }
  // Refined extreme times are close to the true extremes (sub-sample accuracy).
  const hi = ev.find((e) => e.kind === 'H' && e.t > T0 + 2 * HOUR);
  const fine = [];
  for (let t = hi.t - 30 * MINUTE; t <= hi.t + 30 * MINUTE; t += 10e3) fine.push([t, tide(t)]);
  const best = fine.reduce((a, b) => (b[1] > a[1] ? b : a));
  assert.ok(Math.abs(best[0] - hi.t) < 2 * MINUTE);
});

test('phase mapping sends each event to the same-kind event one tidal day earlier', () => {
  const s = synthetic(10);
  const ev = classifyEvents(eventsFromSeries(s));
  const m = createCycleMapper({ events: ev });
  assert.equal(m.method, 'phase');
  for (let k = 6; k < ev.length - 2; k++) {
    const b = m.back(ev[k].t);
    const target = ev.find((e) => Math.abs(e.t - b) < 1000);
    assert.ok(target, `event ${k} maps onto an event`);
    assert.equal(target.kind, ev[k].kind);
    const d = ev[k].t - b;
    assert.ok(d > 22.5 * HOUR && d < 27.5 * HOUR, `duration ${d / HOUR} h`);
  }
  // Midpoints map to midpoints, and forward() inverts back().
  for (let t = T0 + 3 * 24 * HOUR; t < T0 + 8 * 24 * HOUR; t += 97 * MINUTE) {
    const b = m.back(t);
    assert.ok(Math.abs(m.forward(b) - t) < 60e3);
    const d = m.durationAt(t);
    assert.ok(d > 22 * HOUR && d < 28 * HOUR);
  }
});

test('a chosen comparison point is a fixed interval; out-of-range intervals fall back to tide-phase matching', () => {
  const s = synthetic(10);
  const ev = classifyEvents(eventsFromSeries(s));
  const T = T0 + 6 * 24 * HOUR + 5 * HOUR;
  const phase = createCycleMapper({ events: ev });
  const pb = cycleBoundaries(phase, T, 3);
  assert.equal(pb.length, 4);
  for (let i = 1; i < pb.length; i++) {
    const d = pb[i - 1] - pb[i];
    assert.ok(d > 22 * HOUR && d < 28 * HOUR, `phase: ${d / HOUR}`);
  }
  const manual = createCycleMapper({ events: ev, lag: 30 * HOUR });
  assert.equal(manual.method, 'manual');
  assert.equal(manual.durationAt(T), 30 * HOUR);
  assert.deepEqual(cycleBoundaries(manual, T, 2), [T, T - 30 * HOUR, T - 60 * HOUR]);
  assert.equal(manual.forward(T - 30 * HOUR), T);
  for (const lag of [0, 10 * MINUTE, MAX_LAG + HOUR, NaN]) {
    const m = createCycleMapper({ events: ev, lag });
    assert.equal(m.method, 'phase', `lag ${lag}`);
    assert.ok(Number.isNaN(m.lag));
  }
  // Without enough events, the fallback is one mean tidal day.
  assert.equal(createCycleMapper({ events: ev.slice(0, 3) }).durationAt(T), LUNAR_DAY);
});

test('phaseAt places a time between the surrounding highs and lows', () => {
  const ev = classifyEvents(eventsFromSeries(synthetic(5)));
  const k = 8;
  const mid = (ev[k].t + ev[k + 1].t) / 2;
  const p = phaseAt(ev, mid);
  assert.equal(p.from, ev[k]);
  assert.equal(p.to, ev[k + 1]);
  assert.ok(Math.abs(p.fraction - 0.5) < 1e-9);
  assert.equal(phaseAt(ev, ev[0].t - HOUR), null);
});

test('curve from high/low events passes through the events', () => {
  const s = synthetic(3);
  const ev = eventsFromSeries(s);
  const c = curveFromEvents(ev, T0, T0 + 3 * 24 * HOUR);
  for (const e of ev.slice(1, -1)) {
    const v = interp(c, e.t, HOUR);
    assert.ok(Math.abs(v - e.v) < 0.05, `${v} vs ${e.v}`);
  }
  const mx = extremum(c, T0, T0 + 3 * 24 * HOUR, 'max');
  assert.ok(mx.v <= Math.max(...ev.map((e) => e.v)) + 1e-9);
});

test('findEvent next / prior / closest', () => {
  const ev = classifyEvents(eventsFromSeries(synthetic(5)));
  const t = T0 + 50 * HOUR;
  const next = findEvent(ev, 'HHW', t, 'next');
  const prior = findEvent(ev, 'HHW', t, 'prior');
  const closest = findEvent(ev, 'HHW', t, 'closest');
  assert.ok(next.t > t && prior.t < t);
  assert.ok(closest === next || closest === prior);
  assert.equal(findEvent(ev, 'HHW', next.t, 'next').t > next.t, true);
});

test('a comparison point is kept between 1 hour and 7 days before the time of interest', () => {
  const T = Date.UTC(2026, 11, 10, 12);
  assert.deepEqual(clampComparison(T, T - 5 * HOUR), { C: T - 5 * HOUR, message: '' });
  const near = clampComparison(T, T - 10 * MINUTE);
  assert.equal(near.C, T - MIN_LAG);
  assert.match(near.message, /at least 1 hour/);
  assert.equal(clampComparison(T, T + HOUR).C, T - MIN_LAG);
  const far = clampComparison(T, T - 8 * 24 * HOUR);
  assert.equal(far.C, T - MAX_LAG);
  assert.match(far.message, /at most 7 days/);
});
