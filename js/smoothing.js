// Averaging of the anomaly ΔH (observed − tide only), per research/anomaly-smoothing (T69/T88).
// Page-free: the filters, the shared averaging setting (saved in this browser) and a cached
// "smoothed anomaly at t" that any page (Home, Explorer, Focused View) can call.
//
// The same filter is applied at t and at t−Δt, so ΔH Δt = ΔHs(t) − ΔHs(t−Δt) is simply the
// difference of two smoothed values.

import { makeSeries, interp } from './tides.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

/** The averaging choices, in picker order. */
export const AVG_MODES = [
  { key: 'raw', short: 'Raw', label: 'Raw (no averaging)', live: true },
  { key: 'ema1', short: '1 h', label: '1 h average', live: true },
  { key: 'ema3', short: '3 h', label: '3 h average', live: true },
  { key: 'mean25', short: '25 h', label: '25 h mean (hindsight)', live: false },
];
export const DEFAULT_AVG = 'ema1';
const KEYS = new Set(AVG_MODES.map((m) => m.key));

/** A valid mode key ('ema1' for anything unknown). */
export function normalizeAvg(k) {
  return KEYS.has(k) ? k : DEFAULT_AVG;
}

export function avgInfo(k) {
  return AVG_MODES.find((m) => m.key === normalizeAvg(k));
}

/**
 * Exponential average with time constant tau, for irregular sampling: each step weighs the new
 * value by 1 − exp(−dt/tau). Starts again (at the raw value) after a gap longer than maxGap.
 * Causal: works up to the latest reading; lags about tau behind a steady trend.
 */
export function emaSeries(s, tau, maxGap = 3 * HOUR) {
  if (!s || !s.length) return makeSeries([]);
  const rows = [];
  let y = NaN;
  for (let i = 0; i < s.length; i++) {
    const v = s.v[i];
    const dt = i ? s.t[i] - s.t[i - 1] : Infinity;
    if (!Number.isFinite(y) || dt > maxGap) y = v;
    else y += (1 - Math.exp(-dt / tau)) * (v - y);
    rows.push([s.t[i], y]);
  }
  return makeSeries(rows);
}

/**
 * Centred time-weighted mean over `width` (25 h by default), only where the whole window is
 * covered with no gap longer than maxGap; elsewhere (incl. the last ~12.5 h) no value.
 */
export function centredMean(s, width = 25 * HOUR, maxGap = HOUR) {
  const n = s ? s.length : 0;
  if (n < 2) return makeSeries([]);
  const t = s.t;
  const v = s.v;
  // Cumulative trapezoid integral and count of long gaps up to each sample.
  const I = new Float64Array(n);
  const G = new Int32Array(n);
  for (let i = 1; i < n; i++) {
    const dt = t[i] - t[i - 1];
    I[i] = I[i - 1] + (dt * (v[i] + v[i - 1])) / 2;
    G[i] = G[i - 1] + (dt > maxGap ? 1 : 0);
  }
  // Integral from t[0] to x (x inside the data), interpolating within a segment.
  const at = (x, j) => {
    // j: index with t[j] <= x < t[j+1]
    if (j >= n - 1) return I[n - 1];
    const f = (x - t[j]) / (t[j + 1] - t[j]);
    const vx = v[j] + f * (v[j + 1] - v[j]);
    return I[j] + ((x - t[j]) * (v[j] + vx)) / 2;
  };
  const h = width / 2;
  const rows = [];
  let a = 0;
  let b = 0;
  for (let i = 0; i < n; i++) {
    const lo = t[i] - h;
    const hi = t[i] + h;
    if (lo < t[0] || hi > t[n - 1]) continue;
    while (a < n - 1 && t[a + 1] <= lo) a++;
    while (b < n - 1 && t[b + 1] <= hi) b++;
    // Gaps between samples a..b+1 (the segments the window touches).
    const end = Math.min(b + 1, n - 1);
    if (G[end] - G[a] > 0) continue;
    rows.push([t[i], (at(hi, b) - at(lo, a)) / width]);
  }
  return makeSeries(rows);
}

/** The series averaged by mode ('raw' returns it unchanged). */
export function smoothSeries(s, mode = DEFAULT_AVG) {
  switch (normalizeAvg(mode)) {
    case 'raw':
      return s;
    case 'ema3':
      return emaSeries(s, 3 * HOUR, 4 * HOUR);
    case 'mean25':
      return centredMean(s);
    default:
      return emaSeries(s, HOUR);
  }
}

// --- Cached anomaly ------------------------------------------------------------------------

const cache = new WeakMap(); // obs series → Map(tide series → Map(key → smoothed anomaly))

/** observed − tide only (NaN-free; tide interpolated within maxGap). */
export function rawAnomaly(obs, tide, maxGap = 30 * MINUTE) {
  if (!obs || !obs.length || !tide) return makeSeries([]);
  const rows = [];
  for (let i = 0; i < obs.length; i++) {
    const p = interp(tide, obs.t[i], maxGap);
    if (Number.isFinite(p)) rows.push([obs.t[i], obs.v[i] - p]);
  }
  return makeSeries(rows);
}

/**
 * The averaged anomaly series of obs (observed or forecast) against tide, cached per pair of
 * series objects and mode, so readouts and plots on any page share one computation.
 */
export function anomalySeries(obs, tide, mode = getAveraging(), maxGap = 30 * MINUTE) {
  if (!obs || !tide) return makeSeries([]);
  let byTide = cache.get(obs);
  if (!byTide) cache.set(obs, (byTide = new WeakMap()));
  let byMode = byTide.get(tide);
  if (!byMode) byTide.set(tide, (byMode = new Map()));
  const key = `${normalizeAvg(mode)}|${maxGap}`;
  if (!byMode.has(key)) {
    const raw = byMode.get(`raw|${maxGap}`) || rawAnomaly(obs, tide, maxGap);
    byMode.set(`raw|${maxGap}`, raw);
    byMode.set(key, smoothSeries(raw, mode));
  }
  return byMode.get(key);
}

/**
 * The averaged anomaly ΔH at time t (NaN where there is none, e.g. the last ~12.5 h with the
 * 25 h mean). Just past the last sample (within `near`), the last value. This is the hook for
 * Focused View's Overview text and other readouts.
 */
export function anomalyAt(obs, tide, t, mode = getAveraging(), near = 20 * MINUTE) {
  const s = anomalySeries(obs, tide, mode);
  if (!s.length || !Number.isFinite(t)) return NaN;
  const v = interp(s, t, Math.max(near, 45 * MINUTE));
  if (Number.isFinite(v)) return v;
  const n = s.length - 1;
  if (t >= s.t[n] && t - s.t[n] <= near) return s.v[n];
  return NaN;
}

// --- Shared setting ------------------------------------------------------------------------

const LS_KEY = 'tides.avg';
const listeners = new Set();
let current = null;

/** The averaging window chosen (saved in this browser; 'ema1' by default). */
export function getAveraging() {
  if (current) return current;
  let v = null;
  try {
    v = globalThis.localStorage ? JSON.parse(globalThis.localStorage.getItem(LS_KEY)) : null;
  } catch {
    v = null;
  }
  return (current = normalizeAvg(v));
}

/** Sets (and saves) the averaging window; listeners are told if it changed. */
export function setAveraging(k) {
  const m = normalizeAvg(k);
  if (m === getAveraging()) return m;
  current = m;
  try {
    if (globalThis.localStorage) {
      if (m === DEFAULT_AVG) globalThis.localStorage.removeItem(LS_KEY);
      else globalThis.localStorage.setItem(LS_KEY, JSON.stringify(m));
    }
  } catch {
    /* private mode */
  }
  for (const f of listeners) f(m);
  return m;
}

/** Calls fn(mode) whenever the averaging changes; returns an unsubscribe function. */
export function onAveragingChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * A compact picker (a <select>) bound to the shared setting; stays in step with other pickers.
 * Needs a DOM; `doc` defaults to document.
 */
export function averagingPicker({ id, className = 'avg-picker', prefix = '', long = false, doc = globalThis.document } = {}) {
  const sel = doc.createElement('select');
  if (id) sel.id = id;
  sel.className = className;
  sel.title = 'Averaging of the anomaly ΔH (same at t and t−Δt)';
  sel.setAttribute('aria-label', 'Averaging of ΔH');
  for (const m of AVG_MODES) {
    const o = doc.createElement('option');
    o.value = m.key;
    o.textContent = prefix + (long ? m.label : m.short);
    o.title = m.label;
    sel.append(o);
  }
  sel.value = getAveraging();
  sel.addEventListener('change', () => setAveraging(sel.value));
  onAveragingChange((m) => {
    if (sel.value !== m) sel.value = m;
  });
  return sel;
}
