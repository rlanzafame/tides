import test from 'node:test';
import assert from 'node:assert/strict';
import { compareText, compareTextPlain, fmtDeltaT, focusBullets, cyclesPhrase, hhmm, focusDaily } from '../js/comparetext.js';

const LA = 'America/Los_Angeles';
const MIN = 60e3;

test('Δt as DD HH:mm', () => {
  assert.equal(fmtDeltaT(23 * 60 * MIN + 30 * MIN), '00 23:30');
  assert.equal(fmtDeltaT((24 * 60 + 30) * MIN), '01 00:30');
  assert.equal(fmtDeltaT((2 * 1440 + 3 * 60 + 5) * MIN), '02 03:05');
  assert.equal(fmtDeltaT(NaN), '—');
});

// The Dec 22 example: low tide ~5:40, reading 4.21 ft at 7:00; yesterday ~6:30 it was 4.92 ft.
const example = {
  T: Date.parse('2026-12-22T15:00:00Z'), // 7:00 AM PST
  C: Date.parse('2026-12-21T14:30:00Z'), // 6:30 AM PST yesterday
  tz: LA,
  obsT: 4.21,
  obsC: 4.92,
  anomT: 0.3,
  anomC: 0.85,
  phaseT: { from: { t: Date.parse('2026-12-22T13:40:00Z'), kind: 'L', type: 'LLW' }, to: { t: Date.parse('2026-12-22T20:00:00Z'), kind: 'H', type: 'HHW' }, fraction: 0.2 },
  isLatest: true,
};

test('the Dec 22 example in plain words', () => {
  assert.equal(
    compareTextPlain(compareText(example)),
    'Low tide (LLW) ~5:40 AM, now rising. ' +
      'At 7:00 AM the water level is 4.21 ft. ' +
      'At the same point in the tide cycle yesterday (~6:30 AM) it was 4.92 ft, so 0.71 ft higher yesterday. ' +
      'Against the tide book, ΔH @ t is +0.30 ft and ΔH @ t−Δt was +0.85 ft, so ΔH Δt = −0.55 ft; today should be less bad vs the tide book.',
  );
});

test('past time, rising anomaly, chosen comparison point', () => {
  const s = compareTextPlain(compareText({ ...example, isLatest: false, matched: false, anomT: 0.9, anomC: 0.4, obsC: 4.0 }));
  assert.match(s, /now|then rising/);
  assert.match(s, /At 7:00 AM the water level was 4\.21 ft\./);
  assert.match(s, /At the comparison point yesterday \(~6:30 AM\) it was 4\.00 ft, so 0\.21 ft lower yesterday\./);
  assert.match(s, /ΔH Δt = \+0\.50 ft; today should be worse vs the tide book\./);
});

test('missing readings', () => {
  const s = compareTextPlain(compareText({ ...example, obsT: NaN, obsC: NaN, anomT: NaN, anomC: NaN, phaseT: null }));
  assert.equal(s, 'At 7:00 AM there is no observed reading. At the same point in the tide cycle yesterday (~6:30 AM) there is no observed reading.');
});

test('Focused View bullets, 24-hour clock', () => {
  const lines = focusBullets(example).map((l) => compareTextPlain([l]));
  assert.deepEqual(lines, [
    'The last low tide (LLW) was at 05:40 and is now rising.',
    'The last observed water level is 07:00 at 4.21 ft.',
    'This is 0.30 ft higher than the tide book.',
    'At the same point 1 cycle before (06:30), the water level was 4.92 ft.',
    'This was 0.85 ft higher than the tide book.',
  ]);
  const three = focusBullets({ ...example, n: 3, isLatest: false, anomC: -0.2 });
  assert.equal(three[3].find((s) => s.act === 'cycles').b, '3');
  assert.match(compareTextPlain([three[3]]), /3 cycles before/);
  assert.equal(compareTextPlain([three[4]]), 'This was 0.20 ft lower than the tide book.');
  assert.equal(compareTextPlain([three[1]]), 'The observed water level at 07:00 was 4.21 ft.');
});

test('cycles phrase and hh:mm', () => {
  assert.equal(cyclesPhrase(1), 'the previous tidal cycle');
  assert.equal(cyclesPhrase(4), '4 cycles ago');
  assert.equal(hhmm(Date.parse('2026-12-22T21:05:00Z'), LA), '13:05');
});

test('focusDaily: today and yesterday lines in a 24-hour clock', () => {
  const t0 = Date.UTC(2026, 11, 25, 8); // 00:00 PST
  const o = focusDaily({
    tz: LA,
    today: { t: t0 + 14 * 60 * MIN, book: 5.2, fc: { t: t0 + (14 * 60 + 20) * MIN, v: 5.65 } },
    yesterday: { t: t0 - 10 * 60 * MIN, book: 5.0, obs: { t: t0 - (10 * 60 - 5) * MIN, v: 4.8 }, fc: { t: 0, v: 5.1 } },
    updated: t0 + (7 * 60 + 2) * MIN,
  });
  const plain = o.sections.map((s) => [s.title, ...s.lines.map((l) => compareTextPlain([l]))]);
  assert.deepEqual(plain, [
    ['For the highest tide today', 'River forecast center: 5.65 ft at 14:20', 'Tide book: 5.20 ft', 'That is 0.45 ft higher'],
    ['For the highest tide yesterday', 'Actual high tide: 4.80 ft at 14:05', 'Tide book: 5.00 ft', 'The forecast is for 5.10 ft', 'That was 0.20 ft lower'],
  ]);
  assert.equal(compareTextPlain([o.updated]), 'Data in this app was last updated at 07:02.');
  const none = focusDaily({ tz: LA, today: { t: t0, book: 5, fc: null }, yesterday: null, updated: t0 });
  assert.equal(compareTextPlain([none.sections[0].lines[0]]), 'River forecast center: not available');
  assert.equal(compareTextPlain([none.sections[0].lines[2]]), 'That is not known against the tide book');
});
