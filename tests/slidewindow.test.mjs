import test from 'node:test';
import assert from 'node:assert/strict';
import { forwardLimits, stepCenter, needsEarlier, needsLater, mergeSeries, mergeRows } from '../js/slidewindow.js';

test('forwardLimits: last series is the hard end, earlier ends are stops', () => {
  const r = forwardLimits([
    { t: 300, label: 'Limit of tide' },
    { t: 100, label: 'Limit of barometer forecast' },
    { t: NaN, label: 'none' },
    { t: 200, label: 'Limit of water level forecast' },
  ]);
  assert.equal(r.max, 300);
  assert.deepEqual(r.stops.map((s) => s.t), [100, 200]);
});

test('forwardLimits: stops close to the end or each other are merged', () => {
  const r = forwardLimits([{ t: 100, label: 'a' }, { t: 105, label: 'b' }, { t: 298, label: 'c' }, { t: 300, label: 'd' }], 10);
  assert.deepEqual(r.stops.map((s) => s.label), ['a']);
  assert.deepEqual(forwardLimits([]), { max: NaN, stops: [] });
});

test('stepCenter pauses at a stop until it is released', () => {
  const lim = { min: 0, max: 300, stops: [{ t: 100, label: 'baro' }] };
  const released = new Set();
  let r = stepCenter(50, 80, lim, released);
  assert.equal(r.c, 100);
  assert.equal(r.hit.label, 'baro');
  r = stepCenter(100, 20, lim, released); // same gesture: stays
  assert.equal(r.c, 100);
  released.add(100); // gesture ended at the stop
  r = stepCenter(100, 20, lim, released);
  assert.equal(r.c, 120);
  assert.equal(r.hit, null);
  r = stepCenter(120, 500, lim, released);
  assert.equal(r.c, 300);
  assert.equal(r.edge, 'max');
});

test('stepCenter clamps at min and re-arms stops when going back', () => {
  const lim = { min: 0, max: 300, stops: [{ t: 100, label: 'baro' }] };
  const released = new Set([100]);
  const r = stepCenter(120, -200, lim, released);
  assert.equal(r.c, 0);
  assert.equal(r.edge, 'min');
  assert.equal(released.size, 0);
  // Backward moves never hit stops.
  assert.equal(stepCenter(150, -100, lim).hit, null);
});

test('needsEarlier / needsLater', () => {
  assert.equal(needsEarlier(100, 50, 0, 10), false);
  assert.equal(needsEarlier(55, 50, 0, 10), true);
  assert.equal(needsLater(100, 50, 200, 10), false);
  assert.equal(needsLater(145, 50, 200, 10), true);
  assert.equal(needsEarlier(0, 1, NaN), false);
});

test('mergeSeries merges sorted, later wins on equal times', () => {
  const a = { t: [1, 3, 5], v: [10, 30, 50], length: 3 };
  const b = { t: [0, 3, 6], v: [0, 31, 60], length: 3 };
  const m = mergeSeries(a, b);
  assert.deepEqual(m.t, [0, 1, 3, 5, 6]);
  assert.deepEqual(m.v, [0, 10, 31, 50, 60]);
  assert.equal(mergeSeries(null, b).length, 3);
});

test('mergeRows dedupes by time', () => {
  const m = mergeRows([{ t: 2, x: 'a' }, { t: 1 }], [{ t: 2, x: 'b' }]);
  assert.deepEqual(m.map((r) => r.t), [1, 2]);
  assert.equal(m[1].x, 'b');
});
