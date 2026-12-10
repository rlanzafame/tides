import test from 'node:test';
import assert from 'node:assert/strict';
import { phaseJde, moonPhases, moonPhasesAround } from '../js/moon.js';

test('new moon of February 1977 matches Meeus example 49.a', () => {
  // Astronomical Algorithms, example 49.a: k = −283, JDE 2443192.65118 (1977 Feb 18, 3h37m42s TD).
  assert.ok(Math.abs(phaseJde(-283) - 2443192.65118) < 0.00002, String(phaseJde(-283)));
});

test('the principal phases of January 2025 agree with published times to within two minutes', () => {
  // US Naval Observatory: first quarter Jan 6 23:56, full Jan 13 22:27, last quarter Jan 21 20:31,
  // new moon Jan 29 12:36 (UT).
  const got = moonPhases(Date.UTC(2025, 0, 1), Date.UTC(2025, 1, 1));
  const want = [
    ['First quarter', Date.UTC(2025, 0, 6, 23, 56)],
    ['Full moon', Date.UTC(2025, 0, 13, 22, 27)],
    ['Last quarter', Date.UTC(2025, 0, 21, 20, 31)],
    ['New moon', Date.UTC(2025, 0, 29, 12, 36)],
  ];
  assert.equal(got.length, 4);
  got.forEach((p, i) => {
    assert.equal(p.name, want[i][0]);
    assert.ok(Math.abs(p.t - want[i][1]) < 2 * 60e3, `${p.name}: ${new Date(p.t).toISOString()}`);
  });
});

test('the phases around a moment bracket it', () => {
  const t = Date.UTC(2025, 0, 10);
  const { prev, next } = moonPhasesAround(t);
  assert.equal(prev.name, 'First quarter');
  assert.equal(next.name, 'Full moon');
  assert.ok(prev.t <= t && next.t > t);
});
