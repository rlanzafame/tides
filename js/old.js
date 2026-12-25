// Calculations for the "I'm Old" mode (js/oldmode.js), kept free of the page for the tests:
// the high tides around the time of interest, moving by one high tide, and the big-type formats.

import { zonedParts, localDateString } from './time.js';

export const OLD_VIEWS = [
  { key: 'overview', title: 'Overview' },
  { key: 'about', title: 'What You See' },
  { key: 'plot', title: 'Water Levels' },
  { key: 'highs', title: 'High Tides' },
  { key: 'cmphighs', title: 'Compare Anomaly' },
  { key: 'anomaly', title: 'Anomaly' },
  { key: 'forecast', title: 'Forecast' },
  { key: 'covariates', title: 'Covariates' },
];

/** One word for each value box when it is shown in the largest type. */
export const OLD_WORD = { level: 'Level', anomaly: 'Anomaly', pressure: 'Barometer', outflow: 'Outflow', wind: 'Wind', coastal: 'Coast' };

/**
 * The n high tides before t (t' < t) and the n at or after it, from tide events
 * [{ t, v, kind: 'H' | 'L' }] in any order.
 */
export function pickHighs(events, t, n = 2) {
  const highs = (events || []).filter((e) => e.kind === 'H').sort((a, b) => a.t - b.t);
  const i = highs.findIndex((e) => e.t >= t);
  const k = i < 0 ? highs.length : i;
  return { before: highs.slice(Math.max(0, k - n), k), after: highs.slice(k, k + n) };
}

/**
 * The time of interest one high tide earlier (dir −1) or later (+1): later puts the first high
 * at or after t just before it; earlier puts the last high before t at it. NaN if none.
 */
export function shiftHigh(events, t, dir) {
  const { before, after } = pickHighs(events, t, 1);
  if (dir > 0) return after.length ? after[0].t + 60e3 : NaN;
  return before.length ? before[0].t : NaN;
}

/** "1.23" (or "N/A"). */
export const oldNum = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : 'N/A');
/** "+0.12" / "−0.12" (or "N/A"). */
export const oldSigned = (v, d = 2) => (Number.isFinite(v) ? `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d)}` : 'N/A');

const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WD3 = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n) => String(n).padStart(2, '0');

/** "Tuesday, 13:40" */
export function oldDayTime(t, tz) {
  if (!Number.isFinite(t)) return 'N/A';
  const z = zonedParts(t, tz);
  return `${WD[z.weekday]}, ${p2(z.hour)}:${p2(z.minute)}`;
}

/** "Tue 22 Dec 13:40" (the time button: the same format on every view). */
export function oldStamp(t, tz) {
  if (!Number.isFinite(t)) return 'N/A';
  const z = zonedParts(t, tz);
  return `${WD3[z.weekday]} ${z.day} ${MO[z.month - 1]} ${p2(z.hour)}:${p2(z.minute)}`;
}

/** "Tue 13:40" (table rows). */
export function oldShort(t, tz) {
  if (!Number.isFinite(t)) return 'N/A';
  const z = zonedParts(t, tz);
  return `${WD3[z.weekday]} ${p2(z.hour)}:${p2(z.minute)}`;
}

/** Shares of each part (|value| / summed |values|) for the anomaly bars, largest first. */
export function anomalyParts(row, list) {
  if (!row) return [];
  const parts = list.filter((m) => Number.isFinite(row[m.key])).map((m) => ({ key: m.key, value: row[m.key] }));
  const total = parts.reduce((s, p) => s + Math.abs(p.value), 0);
  for (const p of parts) p.share = total > 0 ? Math.abs(p.value) / total : 0;
  return parts.sort((a, b) => b.share - a.share);
}

/**
 * The highest tide book high on a local day (YYYY-MM-DD): { t, book } with the datum offset
 * added, or null. events: [{ t, v, kind }].
 */
export function dayHighest(events, day, tz, offset = 0) {
  let best = null;
  for (const e of events || []) {
    if (e.kind !== 'H' || localDateString(e.t, tz) !== day) continue;
    if (!best || e.v > best.v) best = e;
  }
  return best ? { t: best.t, book: best.v + offset } : null;
}

/**
 * The forecast for the high (kind 'H') or low near time t from the latest bulletin issued before
 * t that has one within ± window: { t, v, issued }, or null. bulletins: as parseBulletins.
 */
export function forecastFor(bulletins, t, kind = 'H', window = 2 * 3600e3) {
  if (!Number.isFinite(t)) return null;
  for (let i = (bulletins || []).length - 1; i >= 0; i--) {
    const b = bulletins[i];
    if (b.issued >= t) continue;
    let near = null;
    for (const e of b.extremes) {
      if (e.kind === kind && Math.abs(e.t - t) <= window && (!near || Math.abs(e.t - t) < Math.abs(near.t - t))) near = e;
    }
    if (near) return { t: near.t, v: near.v, issued: b.issued };
  }
  return null;
}

/** Whether a left/right swipe (dx, dy in px) should change the view: −1 next, +1 previous, 0 none. */
export function swipeDir(dx, dy, min = 60) {
  if (Math.abs(dx) < min || Math.abs(dx) < 1.5 * Math.abs(dy)) return 0;
  return dx < 0 ? -1 : 1;
}
