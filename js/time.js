// Time-zone aware helpers. All instants inside the app are epoch milliseconds (UTC);
// these functions convert to and from wall-clock time in a named IANA time zone.

export const MINUTE = 60e3;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** Display time zone choices offered in the UI. */
export const TIME_ZONES = {
  pacific: { id: 'America/Los_Angeles', label: 'Pacific (PST/PDT)' },
  pst: { id: 'Etc/GMT+8', label: 'PST (UTC−8, no daylight time)' },
  utc: { id: 'UTC', label: 'UTC' },
};

export function tzId(key) {
  return (TIME_ZONES[key] || TIME_ZONES.pacific).id;
}

const partsFormatters = new Map();
function partsFormatter(tz) {
  let f = partsFormatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    partsFormatters.set(tz, f);
  }
  return f;
}

const offsetCache = new Map();

/**
 * Offset (ms) of the zone's wall clock from UTC at instant t, i.e. local = utc + offset.
 * Cached per UTC hour: real-world zone transitions happen on hour boundaries.
 */
export function tzOffsetMs(tz, t) {
  if (tz === 'UTC') return 0;
  const bucket = Math.floor(t / HOUR);
  const key = tz + '|' + bucket;
  let off = offsetCache.get(key);
  if (off !== undefined) return off;
  const probe = bucket * HOUR;
  const p = {};
  for (const { type, value } of partsFormatter(tz).formatToParts(new Date(probe))) p[type] = value;
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  off = asUtc - probe;
  if (offsetCache.size > 20000) offsetCache.clear();
  offsetCache.set(key, off);
  return off;
}

/** Wall-clock fields of instant t in zone tz. */
export function zonedParts(t, tz) {
  const d = new Date(t + tzOffsetMs(tz, t));
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
    weekday: d.getUTCDay(),
  };
}

/**
 * Instant for a wall-clock time in zone tz. Ambiguous times (the repeated hour when
 * daylight time ends) resolve to the first occurrence; non-existent times (the skipped
 * hour when it starts) move forward, as a clock would.
 */
export function zonedToEpoch(year, month, day, hour = 0, minute = 0, tz = 'UTC', second = 0) {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  const o1 = tzOffsetMs(tz, guess);
  const t1 = guess - o1;
  const o2 = tzOffsetMs(tz, t1);
  if (o1 === o2) return t1;
  const t2 = guess - o2;
  const o3 = tzOffsetMs(tz, t2);
  if (o3 === o2) return t2;
  return Math.max(t1, t2);
}

const pad2 = (n) => String(n).padStart(2, '0');

/** "YYYY-MM-DD HH:MM:SS" wall-clock string (the form Plotly treats as a literal time). */
export function wallString(t, tz) {
  const d = new Date(t + tzOffsetMs(tz, t));
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

/** Value for <input type="datetime-local">: "YYYY-MM-DDTHH:MM". */
export function toInputValue(t, tz) {
  return wallString(t, tz).slice(0, 16).replace(' ', 'T');
}

/** Parse "YYYY-MM-DDTHH:MM[:SS]" or "YYYY-MM-DD HH:MM[:SS]" wall-clock text in zone tz. */
export function parseWallString(s, tz) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/.exec(String(s).trim());
  if (!m) return NaN;
  return zonedToEpoch(+m[1], +m[2], +m[3], +(m[4] || 0), +(m[5] || 0), tz, +(m[6] || 0));
}

/** Local calendar date "YYYY-MM-DD" of instant t in zone tz. */
export function localDateString(t, tz) {
  return wallString(t, tz).slice(0, 10);
}

/** Add whole calendar days to a "YYYY-MM-DD" string. */
export function addDaysToDateString(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** NOAA-style compact date "YYYYMMDD" (UTC) for a UTC day index. */
export function utcDayCompact(dayIndex) {
  return new Date(dayIndex * DAY).toISOString().slice(0, 10).replace(/-/g, '');
}

export function utcDayIndex(t) {
  return Math.floor(t / DAY);
}

const displayFormatters = new Map();
function displayFormatter(tz, kind) {
  const key = tz + '|' + kind;
  let f = displayFormatters.get(key);
  if (!f) {
    const base = { timeZone: tz };
    const opts = {
      datetime: { ...base, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' },
      datetimeYear: { ...base, weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' },
      time: { ...base, hour: 'numeric', minute: '2-digit' },
      date: { ...base, weekday: 'short', month: 'short', day: 'numeric' },
      shortDate: { ...base, month: 'short', day: 'numeric' },
      tzName: { ...base, timeZoneName: 'short', hour: 'numeric' },
    }[kind];
    f = new Intl.DateTimeFormat('en-US', opts);
    displayFormatters.set(key, f);
  }
  return f;
}

/** "Wed, Dec 9, 9:30 PM" */
export function fmtDateTime(t, tz, withYear = false) {
  if (!Number.isFinite(t)) return '—';
  return displayFormatter(tz, withYear ? 'datetimeYear' : 'datetime').format(new Date(t));
}

/** "9:30 PM" */
export function fmtTime(t, tz) {
  if (!Number.isFinite(t)) return '—';
  return displayFormatter(tz, 'time').format(new Date(t));
}

/** "Wed, Dec 9" */
export function fmtDate(t, tz) {
  if (!Number.isFinite(t)) return '—';
  return displayFormatter(tz, 'date').format(new Date(t));
}

/** "Dec 9" */
export function fmtShortDate(t, tz) {
  if (!Number.isFinite(t)) return '—';
  return displayFormatter(tz, 'shortDate').format(new Date(t));
}

/** Short zone name at instant t: "PST", "PDT", "GMT-8", "UTC". */
export function tzAbbrev(t, tz) {
  const part = displayFormatter(tz, 'tzName').formatToParts(new Date(t)).find((p) => p.type === 'timeZoneName');
  return part ? part.value : tz;
}

/** "24 h 48 min", "3 h", "45 min" (sign ignored). */
export function fmtDuration(ms) {
  if (!Number.isFinite(ms)) return '—';
  const totalMin = Math.round(Math.abs(ms) / MINUTE);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h && m) return `${h} h ${m} min`;
  if (h) return `${h} h`;
  return `${m} min`;
}

/**
 * An interval between two moments: as fmtDuration up to 26 hours (so a tidal day reads
 * "24 h 50 min"), and in days beyond that: "1 d 11 h 1 min", "2 d", "3 d 40 min".
 */
export function fmtInterval(ms) {
  if (!Number.isFinite(ms)) return '—';
  const totalMin = Math.round(Math.abs(ms) / MINUTE);
  if (totalMin <= 26 * 60) return fmtDuration(ms);
  const d = Math.floor(totalMin / 1440);
  const h = Math.floor((totalMin % 1440) / 60);
  const m = totalMin % 60;
  return [`${d} d`, h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
}

/** Signed "+05:23" / "−19:31" (hours:minutes). */
export function fmtSignedHM(ms) {
  if (!Number.isFinite(ms)) return '—';
  const totalMin = Math.round(Math.abs(ms) / MINUTE);
  const sign = ms < 0 && totalMin > 0 ? '−' : '+';
  return `${sign}${pad2(Math.floor(totalMin / 60))}:${pad2(totalMin % 60)}`;
}

/** Parse "24:50", "24h50m", "24.83" (hours) into ms; NaN when unreadable. */
export function parseDuration(s) {
  const str = String(s).trim().toLowerCase();
  let m = /^(\d{1,3}):(\d{1,2})$/.exec(str);
  if (m) return (+m[1] * 60 + +m[2]) * MINUTE;
  m = /^(?:(\d{1,3})\s*h)?\s*(?:(\d{1,3})\s*m(?:in)?)?$/.exec(str);
  if (m && (m[1] || m[2])) return ((+m[1] || 0) * 60 + (+m[2] || 0)) * MINUTE;
  const x = Number(str);
  if (Number.isFinite(x) && x > 0) return x * HOUR;
  return NaN;
}

/**
 * Describe where `t` falls relative to `ref` in calendar terms: "today", "yesterday",
 * "tomorrow", or the weekday/date.
 */
export function relativeDayWord(t, ref, tz) {
  const a = localDateString(t, tz);
  const b = localDateString(ref, tz);
  if (a === b) return 'today';
  if (a === addDaysToDateString(b, -1)) return 'yesterday';
  if (a === addDaysToDateString(b, 1)) return 'tomorrow';
  return 'on ' + fmtDate(t, tz);
}

/** Minutes since local midnight (wall clock). */
export function minutesOfDay(t, tz) {
  const p = zonedParts(t, tz);
  return p.hour * 60 + p.minute + p.second / 60;
}
