import test from 'node:test';
import assert from 'node:assert/strict';
import {
  zonedToEpoch,
  wallString,
  toInputValue,
  parseWallString,
  fmtSignedHM,
  fmtDuration,
  fmtInterval,
  parseDuration,
  relativeDayWord,
  localDateString,
  tzAbbrev,
  HOUR,
  MINUTE,
} from '../js/time.js';

const LA = 'America/Los_Angeles';

test('winter wall time in Pacific is UTC-8', () => {
  assert.equal(new Date(zonedToEpoch(2026, 12, 9, 21, 30, LA)).toISOString(), '2026-12-10T05:30:00.000Z');
});

test('summer wall time in Pacific is UTC-7', () => {
  assert.equal(new Date(zonedToEpoch(2025, 7, 1, 12, 0, LA)).toISOString(), '2025-07-01T19:00:00.000Z');
});

test('non-existent spring-forward time moves forward', () => {
  // 2025-03-09 02:30 does not exist in Pacific time; a clock would read 03:30 PDT.
  assert.equal(new Date(zonedToEpoch(2025, 3, 9, 2, 30, LA)).toISOString(), '2025-03-09T10:30:00.000Z');
});

test('ambiguous fall-back time resolves to the first (daylight) occurrence', () => {
  assert.equal(new Date(zonedToEpoch(2025, 11, 2, 1, 30, LA)).toISOString(), '2025-11-02T08:30:00.000Z');
});

test('fixed PST zone never observes daylight time', () => {
  assert.equal(new Date(zonedToEpoch(2025, 7, 1, 12, 0, 'Etc/GMT+8')).toISOString(), '2025-07-01T20:00:00.000Z');
});

test('wall strings round-trip through parse', () => {
  const t = Date.UTC(2026, 6, 4, 18, 45);
  for (const tz of [LA, 'UTC', 'Etc/GMT+8']) {
    assert.equal(parseWallString(wallString(t, tz), tz), t);
    assert.equal(parseWallString(toInputValue(t, tz), tz), t);
  }
  assert.equal(wallString(t, LA), '2026-07-04 11:45:00');
  assert.equal(toInputValue(t, LA), '2026-07-04T11:45');
});

test('signed hour:minute formatting', () => {
  assert.equal(fmtSignedHM(5 * HOUR + 23 * MINUTE), '+05:23');
  assert.equal(fmtSignedHM(-(19 * HOUR + 31 * MINUTE)), '−19:31');
  assert.equal(fmtSignedHM(0), '+00:00');
});

test('duration formatting and parsing', () => {
  assert.equal(fmtDuration(24 * HOUR + 48 * MINUTE), '24 h 48 min');
  assert.equal(fmtDuration(45 * MINUTE), '45 min');
  assert.equal(parseDuration('24:50'), (24 * 60 + 50) * MINUTE);
  assert.equal(parseDuration('24h 30m'), (24 * 60 + 30) * MINUTE);
  assert.equal(parseDuration('24.5'), 24.5 * HOUR);
  assert.ok(Number.isNaN(parseDuration('abc')));
});

test('intervals over 26 hours are given in days, hours and minutes', () => {
  assert.equal(fmtInterval(24 * HOUR + 50 * MINUTE), '24 h 50 min');
  assert.equal(fmtInterval(26 * HOUR), '26 h');
  assert.equal(fmtInterval(35 * HOUR + MINUTE), '1 d 11 h 1 min');
  assert.equal(fmtInterval(7 * 24 * HOUR), '7 d');
  assert.equal(fmtInterval(2 * 24 * HOUR + 5 * HOUR), '2 d 5 h');
  assert.equal(fmtInterval(3 * 24 * HOUR + 40 * MINUTE), '3 d 40 min');
  assert.equal(fmtInterval(-(30 * HOUR)), '1 d 6 h');
});

test('relative day words', () => {
  const ref = zonedToEpoch(2026, 12, 9, 21, 30, LA);
  assert.equal(relativeDayWord(ref - 24 * HOUR - 48 * MINUTE, ref, LA), 'yesterday');
  assert.equal(relativeDayWord(ref - 2 * HOUR, ref, LA), 'today');
  assert.equal(localDateString(ref, LA), '2026-12-09');
});

test('zone abbreviations', () => {
  assert.equal(tzAbbrev(Date.UTC(2026, 11, 10, 5), LA), 'PST');
  assert.equal(tzAbbrev(Date.UTC(2026, 6, 10, 5), LA), 'PDT');
});
