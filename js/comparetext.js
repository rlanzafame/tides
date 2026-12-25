// Plain-words comparison of the time of interest t with the comparison point t−Δt, in the
// notation of the Explorer: ΔH = anomaly (observed − tide only); ΔH @ t and ΔH @ t−Δt at the
// two moments; ΔH Δt = ΔH @ t − ΔH @ t−Δt. Page-free, so the Explorer and Focused View can
// share the wording.
//
// Output: one segment list per sentence; a segment is a plain string or { b: 'bold' }.
// compareTextPlain() joins them into one string.

import { MINUTE, fmtTime, relativeDayWord, zonedParts } from './time.js';

/** Δt as "DD HH:mm": 23 h 30 min → "00 23:30", 2 d 3 h 5 min → "02 03:05". */
export function fmtDeltaT(ms) {
  if (!Number.isFinite(ms)) return '—';
  const total = Math.round(Math.abs(ms) / MINUTE);
  const d = Math.floor(total / 1440);
  const h = Math.floor((total % 1440) / 60);
  const m = total % 60;
  const p2 = (n) => String(n).padStart(2, '0');
  return `${ms < 0 && total ? '−' : ''}${p2(d)} ${p2(h)}:${p2(m)}`;
}

const ft = (v) => `${Math.abs(v).toFixed(2)} ft`;
const sft = (v) => `${v < -0.005 ? '−' : v > 0.005 ? '+' : '±'}${Math.abs(v).toFixed(2)} ft`;

/**
 * @param {object} o
 * @param {number} o.T time of interest t (epoch ms)
 * @param {number} o.C comparison point t−Δt
 * @param {string} o.tz display time zone
 * @param {number} [o.obsT] observed water level at t
 * @param {number} [o.obsC] observed water level at t−Δt
 * @param {number} [o.anomT] ΔH @ t (observed − tide only)
 * @param {number} [o.anomC] ΔH @ t−Δt
 * @param {object} [o.phaseT] where t falls between tides: { from: {t, kind:'H'|'L', type}, to, fraction } (tides.js phaseAt)
 * @param {boolean} [o.isLatest] t is the latest reading (present tense)
 * @param {boolean} [o.matched] the comparison point is at the same point in the tide cycle (tide-phase matching)
 * @param {string} [o.units] 'ft'
 * @returns {Array<Array>} sentences
 */
export function compareText(o) {
  const { T, C, tz, obsT, obsC, anomT, anomC, phaseT, isLatest = false, matched = true } = o;
  const out = [];
  const was = isLatest ? 'is' : 'was';
  const dayC = relativeDayWord(C, T, tz); // 'today', 'yesterday', 'on Mon, Dec 21'
  const thenWord = dayC === 'today' || dayC === 'yesterday' ? dayC : 'then';

  // 1. Where t is in the tide: "Low tide ~5:40 AM, now rising."
  if (phaseT && phaseT.from) {
    const low = phaseT.from.kind === 'L';
    out.push([
      `${low ? 'Low' : 'High'} tide (${phaseT.from.type}) ~${fmtTime(phaseT.from.t, tz)}, `,
      { b: `${isLatest ? 'now' : 'then'} ${low ? 'rising' : 'falling'}` },
      '.',
    ]);
  }

  // 2. The reading at t.
  const hasT = Number.isFinite(obsT);
  if (hasT) out.push([`At ${fmtTime(T, tz)} the water level ${was} `, { b: ft(obsT) }, '.']);
  else out.push([`At ${fmtTime(T, tz)} there is no observed reading.`]);

  // 3. The reading at t−Δt, and the difference.
  const where = matched ? `At the same point in the tide cycle ${dayC} (~${fmtTime(C, tz)})` : `At the comparison point ${dayC} (~${fmtTime(C, tz)})`;
  if (Number.isFinite(obsC)) {
    const s = [`${where} it was `, { b: ft(obsC) }];
    if (hasT) {
      const d = obsC - obsT;
      if (Math.abs(d) < 0.005) s.push(', the same.');
      else s.push(', so ', { b: `${ft(d)} ${d > 0 ? 'higher' : 'lower'} ${thenWord}` }, '.');
    } else s.push('.');
    out.push(s);
  } else {
    out.push([`${where} there is no observed reading.`]);
  }

  // 4. The anomaly: ΔH @ t, ΔH @ t−Δt, ΔH Δt, and what that means against the tide book.
  if (Number.isFinite(anomT) && Number.isFinite(anomC)) {
    const dd = anomT - anomC;
    const s = ['Against the tide book, ΔH @ t ', was, ' ', { b: sft(anomT) }, ' and ΔH @ t−Δt was ', { b: sft(anomC) }, ', so ΔH Δt = ', { b: sft(dd) }];
    if (Math.abs(dd) < 0.005) s.push(': about the same vs the tide book as ', thenWord === 'then' ? 'at the comparison point' : thenWord, '.');
    else {
      const today = thenWord === 'yesterday' ? 'today' : isLatest ? 'now' : 'at t';
      s.push(`; ${today} should be `, { b: dd < 0 ? 'less bad' : 'worse' }, ' vs the tide book.');
    }
    out.push(s);
  } else if (Number.isFinite(anomT)) {
    out.push(['Against the tide book, ΔH @ t ', was, ' ', { b: sft(anomT) }, '.']);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Focused View (js/oldmode.js): short bullets in a 24-hour clock
// ---------------------------------------------------------------------------

const p2 = (n) => String(n).padStart(2, '0');
/** "05:45" in the display time zone. */
export function hhmm(t, tz) {
  if (!Number.isFinite(t)) return '--:--';
  const z = zonedParts(t, tz);
  return `${p2(z.hour)}:${p2(z.minute)}`;
}

/** "the previous tidal cycle" (n = 1) or "3 cycles ago". */
export function cyclesPhrase(n) {
  return n > 1 ? `${n} cycles ago` : 'the previous tidal cycle';
}

/** [{ b: '0.42 ft' }, ' ', { b: 'higher' }] for a difference against the tide book. */
function vsBook(v) {
  if (Math.abs(v) < 0.005) return [{ b: 'the same as' }];
  return [{ b: ft(v) }, ' ', { b: v > 0 ? 'higher' : 'lower' }, ' than'];
}

/**
 * The Overview's bullet list: one segment list per bullet. A segment is a string,
 * { b } (a value) or { b, act: 'cycles' } (a value that opens the cycles picker).
 * The values come in ready-made (obsT, obsC, anomT, anomC), so a smoothed value can be passed in
 * place of the raw reading without changing the wording.
 * @param {object} o as compareText, plus n (tidal cycles back)
 */
export function focusBullets(o) {
  const { T, C, tz, obsT, obsC, anomT, anomC, phaseT, isLatest = false, n = 1 } = o;
  const out = [];
  if (phaseT && phaseT.from) {
    const low = phaseT.from.kind === 'L';
    out.push([
      `The last ${low ? 'low' : 'high'} tide (`, { b: phaseT.from.type }, ') was at ', { b: hhmm(phaseT.from.t, tz) },
      ` and ${isLatest ? 'is now' : 'was then'} `, { b: low ? 'rising' : 'falling' }, '.',
    ]);
  }
  const hasT = Number.isFinite(obsT);
  if (hasT) {
    out.push(isLatest
      ? ['The last observed water level is ', { b: hhmm(T, tz) }, ' at ', { b: ft(obsT) }, '.']
      : ['The observed water level at ', { b: hhmm(T, tz) }, ' was ', { b: ft(obsT) }, '.']);
  } else out.push(['There is no observed water level at ', { b: hhmm(T, tz) }, '.']);
  if (hasT && Number.isFinite(anomT)) out.push([isLatest ? 'This is ' : 'This was ', ...vsBook(anomT), ' the tide book.']);
  const cyc = { b: String(n), act: 'cycles' };
  const before = [`At the same point `, cyc, ` cycle${n > 1 ? 's' : ''} before`,
    ...(Number.isFinite(C) ? [' (', { b: hhmm(C, tz) }, ')'] : []), ', '];
  if (Number.isFinite(obsC)) {
    out.push([...before, 'the water level was ', { b: ft(obsC) }, '.']);
    if (Number.isFinite(anomC)) out.push(['This was ', ...vsBook(anomC), ' the tide book.']);
  } else out.push([...before, 'there is no observed water level.']);
  return out;
}

/** "That is 0.42 ft higher" (than the tide book), "… the same as the tide book", or not known. */
function diffLine(verb, d) {
  if (!Number.isFinite(d)) return [`${verb} not known against the tide book`];
  if (Math.abs(d) < 0.005) return [`${verb} `, { b: 'the same' }, ' as the tide book'];
  return [`${verb} `, { b: ft(d) }, ' ', { b: d > 0 ? 'higher' : 'lower' }];
}
const val = (v) => ({ b: Number.isFinite(v) ? `${v.toFixed(2)} ft` : 'not available' });

/**
 * The Focused View Overview: the highest tide today and yesterday, as
 * [{ title, lines: [segments] }], plus the last update. A segment is a string or { b }.
 * @param {object} o { tz, today: { t, book, fc: { t, v } | null } | null,
 *   yesterday: { t, book, obs: { t, v } | null, fc: { t, v } | null } | null, updated }
 */
export function focusDaily(o) {
  const { tz, today, yesterday, updated } = o;
  const sections = [];
  if (today) {
    const f = today.fc;
    sections.push({
      title: 'For the highest tide today',
      lines: [
        ['River forecast center: ', val(f && f.v), ...(f ? [' at ', { b: hhmm(f.t, tz) }] : [])],
        ['Tide book: ', val(today.book)],
        diffLine('That is', f ? f.v - today.book : NaN),
      ],
    });
  }
  if (yesterday) {
    const a = yesterday.obs;
    sections.push({
      title: 'For the highest tide yesterday',
      lines: [
        ['Actual high tide: ', val(a && a.v), ...(a ? [' at ', { b: hhmm(a.t, tz) }] : [])],
        ['Tide book: ', val(yesterday.book)],
        ['The forecast is for ', val(yesterday.fc && yesterday.fc.v)],
        diffLine('That was', a ? a.v - yesterday.book : NaN),
      ],
    });
  }
  return { sections, updated: ['Data in this app was last updated at ', { b: hhmm(updated, tz) }, '.'] };
}

/** The sentences as one plain string. */
export function compareTextPlain(sentences) {
  return sentences.map((s) => s.map((x) => (typeof x === 'string' ? x : x.b ?? x.muted ?? '')).join('')).join(' ');
}
