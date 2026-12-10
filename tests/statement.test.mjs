import test from 'node:test';
import assert from 'node:assert/strict';
import { clockShiftPhrase, elapsedPhrase, compass, missingReason } from '../js/statement.js';

const LA = 'America/Los_Angeles';
const min = (h, m) => (h * 60 + m) * 60e3;

test('clock shift on an ordinary day', () => {
  const T = Date.parse('2026-12-10T06:15:00Z'); // Dec 9, 10:15 PM PST
  const prev = T - min(24, 39);
  assert.equal(clockShiftPhrase(prev, T, LA), '39 min earlier in the day');
  assert.equal(elapsedPhrase(prev, T, LA), '24 h 39 min earlier');
});

test('clock shift uses wall-clock time when clocks go back (Nov 1, 2026)', () => {
  const T = Date.parse('2026-11-01T20:00:00Z'); // 12:00 PM PST
  const prev = T - min(25, 13); // Oct 31, 11:47 AM PDT
  assert.equal(clockShiftPhrase(prev, T, LA), '13 min earlier in the day');
  assert.equal(elapsedPhrase(prev, T, LA), '25 h 13 min earlier; the clocks went back an hour in between');
});

test('clock shift uses wall-clock time when clocks go forward (Mar 8, 2026)', () => {
  const T = Date.parse('2026-03-08T19:00:00Z'); // 12:00 PM PDT
  const prev = T - min(24, 50); // Mar 7, 10:10 AM PST
  assert.equal(clockShiftPhrase(prev, T, LA), '1 h 50 min earlier in the day');
  assert.equal(elapsedPhrase(prev, T, LA), '24 h 50 min earlier; the clocks went forward an hour in between');
});

test('clock shift later in the day and same clock time', () => {
  const T = Date.parse('2026-12-10T06:15:00Z');
  assert.equal(clockShiftPhrase(T - min(23, 40), T, LA), '20 min later in the day');
  assert.equal(clockShiftPhrase(T - min(24, 0), T, LA), 'at the same clock time');
  // A fixed-offset zone never reports a clock change.
  assert.equal(elapsedPhrase(T - min(24, 50), T, 'Etc/GMT+8'), '24 h 50 min earlier');
});

test('a missing reading is explained in terms of its own source', () => {
  assert.equal(missingReason(null, false, 'cdec'), '(gap in the CDEC record)');
  assert.equal(missingReason(null, false, 'noaa'), '(gap in the NOAA record)');
  assert.match(missingReason({ kind: 'noroute', message: 'x' }, true, 'cdec'), /snapshot published with the site/);
  assert.match(missingReason({ kind: 'noroute', message: 'x' }, false, 'cdec'), /run the local server/);
  assert.equal(missingReason({ kind: 'network', message: 'timed out' }, false, 'noaa'), '(NOAA data could not be loaded: timed out)');
});

test('compass points', () => {
  assert.equal(compass(0), 'N');
  assert.equal(compass(67.5), 'ENE');
  assert.equal(compass(359), 'N');
  assert.equal(compass(-90), 'W');
  assert.equal(compass(NaN), '');
});
