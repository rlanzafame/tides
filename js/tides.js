// Tide analysis: time-series helpers, high/low classification, and "tidal cycle" mapping
// (finding the same moment in the previous tidal cycle).

import { HOUR, MINUTE } from './time.js';

/** Mean lunar (tidal) day: 24 h 50.47 min. */
export const LUNAR_DAY = 24.8412 * HOUR;

// ---------------------------------------------------------------------------
// Series: { t: Float64Array, v: Float64Array, step, length }, sorted by t, finite values.
// ---------------------------------------------------------------------------

function finalizeSeries(t, v) {
  let step = 0;
  if (t.length > 2) {
    const s = t[1] - t[0];
    let regular = s > 0;
    for (let i = 2; i < t.length && regular; i++) if (t[i] - t[i - 1] !== s) regular = false;
    if (regular) step = s;
  }
  return { t, v, step, length: t.length };
}

export function emptySeries() {
  return finalizeSeries(new Float64Array(0), new Float64Array(0));
}

/** Build a series from rows of [t, v] (other columns ignored); sorts and de-duplicates. */
export function makeSeries(rows, vIndex = 1) {
  const pts = [];
  for (const r of rows) {
    const t = r[0];
    const v = r[vIndex];
    if (Number.isFinite(t) && Number.isFinite(v)) pts.push([t, v]);
  }
  pts.sort((a, b) => a[0] - b[0]);
  const t = [];
  const v = [];
  for (const [ti, vi] of pts) {
    if (t.length && t[t.length - 1] === ti) {
      v[v.length - 1] = vi;
      continue;
    }
    t.push(ti);
    v.push(vi);
  }
  return finalizeSeries(Float64Array.from(t), Float64Array.from(v));
}

/** First index i with arr[i] > x. */
export function upperBound(arr, x) {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** First index i with arr[i] >= x. */
export function lowerBound(arr, x) {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid] < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Linear interpolation at x; NaN outside the data or across a gap longer than maxGap. */
export function interp(s, x, maxGap = 45 * MINUTE) {
  const n = s.length;
  if (!n || !Number.isFinite(x)) return NaN;
  const t = s.t;
  if (x < t[0] || x > t[n - 1]) return NaN;
  if (n === 1) return x === t[0] ? s.v[0] : NaN;
  let i;
  if (s.step) i = Math.min(n - 2, Math.max(0, Math.floor((x - t[0]) / s.step)));
  else i = Math.min(n - 2, Math.max(0, upperBound(t, x) - 1));
  const t0 = t[i];
  const t1 = t[i + 1];
  if (x === t0) return s.v[i];
  if (x === t1) return s.v[i + 1];
  if (t1 - t0 > maxGap) return NaN;
  return s.v[i] + ((s.v[i + 1] - s.v[i]) * (x - t0)) / (t1 - t0);
}

/** Last value at or before x, if no older than maxAge (step-function lookup, e.g. daily data). */
export function stepValue(s, x, maxAge = Infinity) {
  const i = upperBound(s.t, x) - 1;
  if (i < 0 || x - s.t[i] > maxAge) return NaN;
  return s.v[i];
}

/** Index of the sample nearest to x (or -1). */
export function nearestIndex(s, x) {
  if (!s.length) return -1;
  const i = lowerBound(s.t, x);
  if (i <= 0) return 0;
  if (i >= s.length) return s.length - 1;
  return x - s.t[i - 1] <= s.t[i] - x ? i - 1 : i;
}

export function sliceSeries(s, t0, t1) {
  const i0 = lowerBound(s.t, t0);
  const i1 = upperBound(s.t, t1);
  return finalizeSeries(s.t.slice(i0, i1), s.v.slice(i0, i1));
}

/** New series with v' = fn(t, v, i); non-finite results are dropped. */
export function mapSeries(s, fn) {
  const t = [];
  const v = [];
  for (let i = 0; i < s.length; i++) {
    const y = fn(s.t[i], s.v[i], i);
    if (Number.isFinite(y)) {
      t.push(s.t[i]);
      v.push(y);
    }
  }
  return finalizeSeries(Float64Array.from(t), Float64Array.from(v));
}

/** Series sampled at the given times with fn(t); non-finite results dropped. */
export function sampleSeries(times, fn) {
  const t = [];
  const v = [];
  for (const x of times) {
    const y = fn(x);
    if (Number.isFinite(y)) {
      t.push(x);
      v.push(y);
    }
  }
  return finalizeSeries(Float64Array.from(t), Float64Array.from(v));
}

/** Max or min sample within [t0, t1]: { t, v, i } or null. */
export function extremum(s, t0, t1, kind) {
  const i0 = lowerBound(s.t, t0);
  const i1 = upperBound(s.t, t1);
  let best = -1;
  for (let i = i0; i < i1; i++) {
    if (best < 0 || (kind === 'max' ? s.v[i] > s.v[best] : s.v[i] < s.v[best])) best = i;
  }
  return best < 0 ? null : { t: s.t[best], v: s.v[best], i: best };
}

/** Mean of samples within [t0, t1]; NaN if none. */
export function meanOver(s, t0, t1) {
  const i0 = lowerBound(s.t, t0);
  const i1 = upperBound(s.t, t1);
  if (i1 <= i0) return NaN;
  let sum = 0;
  for (let i = i0; i < i1; i++) sum += s.v[i];
  return sum / (i1 - i0);
}

/** Time of the last sample (or NaN). */
export function lastTime(s) {
  return s.length ? s.t[s.length - 1] : NaN;
}

// ---------------------------------------------------------------------------
// High and low tide events
// ---------------------------------------------------------------------------

export const EVENT_TYPES = ['HHW', 'LLW', 'LHW', 'HLW'];
export const EVENT_NAMES = {
  HHW: 'Higher high water',
  LHW: 'Lower high water',
  HLW: 'Higher low water',
  LLW: 'Lower low water',
};

/**
 * Label highs as HHW/LHW and lows as HLW/LLW. A high that is higher than both
 * neighbouring highs is HHW, lower than both is LHW (and likewise for lows); highs
 * in a monotone run (where the diurnal inequality changes over) take the opposite
 * label of their predecessor, since higher and lower highs alternate.
 * @param {{t:number, v:number, kind:'H'|'L'}[]} events
 */
export function classifyEvents(events) {
  const out = events.map((e) => ({ ...e })).sort((a, b) => a.t - b.t);
  for (const kind of ['H', 'L']) {
    const idx = [];
    out.forEach((e, i) => {
      if (e.kind === kind) idx.push(i);
    });
    const vals = idx.map((i) => out[i].v);
    const m = vals.length;
    const lab = new Array(m).fill(null);
    for (let a = 0; a < m; a++) {
      const nb = [];
      if (a > 0) nb.push(vals[a - 1]);
      if (a < m - 1) nb.push(vals[a + 1]);
      if (!nb.length) continue;
      if (nb.every((x) => vals[a] > x)) lab[a] = 'upper';
      else if (nb.every((x) => vals[a] < x)) lab[a] = 'lower';
    }
    const flip = (x) => (x === 'upper' ? 'lower' : 'upper');
    for (let a = 1; a < m; a++) if (!lab[a] && lab[a - 1]) lab[a] = flip(lab[a - 1]);
    for (let a = m - 2; a >= 0; a--) if (!lab[a] && lab[a + 1]) lab[a] = flip(lab[a + 1]);
    for (let a = 0; a < m; a++) {
      const upper = (lab[a] || 'upper') === 'upper';
      out[idx[a]].type = kind === 'H' ? (upper ? 'HHW' : 'LHW') : upper ? 'HLW' : 'LLW';
    }
  }
  return out;
}

/**
 * Local maxima/minima of a (regularly sampled) curve, refined by fitting a parabola
 * through each extreme sample and its neighbours.
 */
export function eventsFromSeries(s) {
  const raw = [];
  const { t, v } = s;
  for (let i = 1; i < s.length - 1; i++) {
    const a = v[i - 1];
    const b = v[i];
    const c = v[i + 1];
    let kind = null;
    if (b > a && b >= c) kind = 'H';
    else if (b < a && b <= c) kind = 'L';
    if (!kind) continue;
    let tt = t[i];
    let vv = b;
    const h0 = t[i] - t[i - 1];
    const h1 = t[i + 1] - t[i];
    const denom = a - 2 * b + c;
    if (denom !== 0 && h0 === h1) {
      const off = (0.5 * (a - c)) / denom;
      if (Math.abs(off) <= 1) {
        tt = t[i] + off * h0;
        vv = b - 0.25 * (a - c) * off;
      }
    }
    raw.push({ t: tt, v: vv, kind });
  }
  // Enforce alternation (keep the more extreme of repeated kinds) and drop tiny wiggles.
  const out = [];
  for (const e of raw) {
    const last = out[out.length - 1];
    if (last && last.kind === e.kind) {
      if ((e.kind === 'H' && e.v > last.v) || (e.kind === 'L' && e.v < last.v)) out[out.length - 1] = e;
      continue;
    }
    if (last && e.t - last.t < 1.5 * HOUR && Math.abs(e.v - last.v) < 0.05) {
      out.pop();
      continue;
    }
    out.push(e);
  }
  return out;
}

/**
 * Smooth curve through high/low events (half-cosine between successive extremes) —
 * used when a station only publishes high/low predictions (NOAA subordinate stations).
 */
export function curveFromEvents(events, t0, t1, step = 6 * MINUTE) {
  const ev = [...events].sort((a, b) => a.t - b.t);
  if (ev.length < 2) return emptySeries();
  const start = Math.ceil(Math.max(t0, ev[0].t) / step) * step;
  const end = Math.min(t1, ev[ev.length - 1].t);
  const ts = [];
  const vs = [];
  let k = 0;
  for (let x = start; x <= end; x += step) {
    while (k < ev.length - 2 && ev[k + 1].t <= x) k++;
    const a = ev[k];
    const b = ev[k + 1];
    const f = (x - a.t) / (b.t - a.t);
    ts.push(x);
    vs.push((a.v + b.v) / 2 + ((a.v - b.v) / 2) * Math.cos(Math.PI * f));
  }
  return finalizeSeries(Float64Array.from(ts), Float64Array.from(vs));
}

/**
 * Find a tide event of the given type relative to time t.
 * direction: 'next' (strictly after), 'prior' (strictly before) or 'closest'.
 */
export function findEvent(events, type, t, direction) {
  const eps = 30e3;
  const list = events.filter((e) => e.type === type);
  if (direction === 'next') return list.find((e) => e.t > t + eps) || null;
  if (direction === 'prior') {
    for (let i = list.length - 1; i >= 0; i--) if (list[i].t < t - eps) return list[i];
    return null;
  }
  let best = null;
  for (const e of list) if (!best || Math.abs(e.t - t) < Math.abs(best.t - t)) best = e;
  return best;
}

// ---------------------------------------------------------------------------
// Tidal-cycle mapping: back(t) is the comparison point for t, "the same moment in the
// previous tidal cycle". Either found by tide-phase matching, or a fixed interval chosen by
// the user (the comparison point they picked, kept the same distance before the time of
// interest).
// ---------------------------------------------------------------------------

export const CYCLE_METHODS = {
  phase: {
    label: 'Tide-phase matching',
    short: 'tide-phase matching',
    help:
      'Places the time of interest at the same fraction of the way between the surrounding predicted high and low tides, ' +
      'then finds that point between the corresponding high/low tides one tidal day earlier (same kind of tide, about 24 h 50 min before).',
  },
  manual: {
    label: 'Comparison point you chose',
    short: 'your comparison point',
    help: 'A fixed interval before the time of interest, chosen in the comparison point window. It stays the same when the time of interest moves.',
  },
};

/** Shortest and longest interval allowed between a chosen comparison point and the time of interest. */
export const MIN_LAG = HOUR;
export const MAX_LAG = 7 * 24 * HOUR;

/**
 * Keep a comparison point C between MIN_LAG and MAX_LAG before the time of interest T.
 * @returns {{ C: number, message: string }} the allowed point, and why it moved ('' if it did not)
 */
export function clampComparison(T, C) {
  if (T - C < MIN_LAG) return { C: T - MIN_LAG, message: 'The comparison point must be at least 1 hour before the time of interest.' };
  if (T - C > MAX_LAG) return { C: T - MAX_LAG, message: 'The comparison point can be at most 7 days before the time of interest.' };
  return { C, message: '' };
}

/** Where t falls between the predicted high/low events around it: { from, to, fraction } or null. */
export function phaseAt(events, t) {
  const ev = events.filter((e) => Number.isFinite(e.t)).sort((a, b) => a.t - b.t);
  const k = upperBound(ev.map((e) => e.t), t) - 1;
  if (k < 0 || k >= ev.length - 1) return null;
  return { from: ev[k], to: ev[k + 1], fraction: (t - ev[k].t) / (ev[k + 1].t - ev[k].t) };
}

function phaseMapper(events) {
  const ev = [...events].sort((a, b) => a.t - b.t);
  const n = ev.length;
  const ts = ev.map((e) => e.t);
  const cp = new Int32Array(n).fill(-1);
  for (let k = 0; k < n; k++) {
    let best = -1;
    let bestErr = Infinity;
    for (let j = k - 1; j >= 0 && ts[k] - ts[j] < LUNAR_DAY + 6 * HOUR; j--) {
      if (ev[j].kind !== ev[k].kind) continue;
      const err = Math.abs(ts[k] - ts[j] - LUNAR_DAY);
      if (err < bestErr) {
        bestErr = err;
        best = j;
      }
    }
    if (best >= 0 && bestErr < 4 * HOUR) cp[k] = best;
  }
  const fw = new Int32Array(n).fill(-1);
  for (let k = 0; k < n; k++) if (cp[k] >= 0 && fw[cp[k]] < 0) fw[cp[k]] = k;

  function bracket(t) {
    const k = upperBound(ts, t) - 1;
    if (k < 0 || k >= n - 1) return null;
    return { k, f: (t - ts[k]) / (ts[k + 1] - ts[k]) };
  }

  function back(t) {
    const b = bracket(t);
    if (!b) return t - LUNAR_DAY;
    const { k, f } = b;
    const j0 = cp[k];
    const j1 = cp[k + 1];
    if (j0 >= 0 && j1 === j0 + 1) return ts[j0] + f * (ts[j1] - ts[j0]);
    if (j0 >= 0) return t - (ts[k] - ts[j0]);
    if (j1 >= 0) return t - (ts[k + 1] - ts[j1]);
    return t - LUNAR_DAY;
  }

  function forward(t) {
    const b = bracket(t);
    if (!b) return t + LUNAR_DAY;
    const { k: j, f } = b;
    const k0 = fw[j];
    const k1 = fw[j + 1];
    if (k0 >= 0 && k1 === k0 + 1) return ts[k0] + f * (ts[k1] - ts[k0]);
    if (k0 >= 0) return t + (ts[k0] - ts[j]);
    if (k1 >= 0) return t + (ts[k1] - ts[j + 1]);
    return t + LUNAR_DAY;
  }

  /** The events bracketing t and their counterparts one cycle earlier (for explanations). */
  function explain(t) {
    const b = bracket(t);
    if (!b) return null;
    const { k, f } = b;
    const j0 = cp[k];
    const j1 = cp[k + 1];
    return {
      from: ev[k],
      to: ev[k + 1],
      fraction: f,
      prevFrom: j0 >= 0 ? ev[j0] : null,
      prevTo: j1 >= 0 ? ev[j1] : null,
    };
  }

  return { back, forward, explain };
}

function fixedMapper(ms) {
  return { back: (t) => t - ms, forward: (t) => t + ms, explain: () => null };
}

/**
 * @param {object} o
 * @param {Array} o.events classified predicted high/low events
 * @param {number} [o.lag] interval to a comparison point chosen by the user (ms); when
 *   missing, the comparison point is found by tide-phase matching
 */
export function createCycleMapper({ events = [], lag = NaN } = {}) {
  let m;
  let method = 'phase';
  if (Number.isFinite(lag) && lag >= MIN_LAG && lag <= MAX_LAG) {
    m = fixedMapper(lag);
    method = 'manual';
  } else if (events.length >= 6) m = phaseMapper(events);
  else m = fixedMapper(LUNAR_DAY);
  return { method, lag: method === 'manual' ? lag : NaN, ...m, durationAt: (t) => t - m.back(t) };
}

/** [T, back(T), back(back(T)), ...] with n+1 entries. */
export function cycleBoundaries(mapper, T, n) {
  const out = [T];
  for (let i = 0; i < n; i++) out.push(mapper.back(out[out.length - 1]));
  return out;
}
