// Compare Cycles on the Home tab (Δt): the comparison point t−Δt for each time t, the series
// shifted onto t, and the short texts. Page-free, for the tests.
//
// Notation (Documentation → Notation): H water level, ΔH the anomaly (observed − tide only),
// ΔH @ t the anomaly at the time of interest, ΔH @ t−Δt at the comparison point, and
// ΔH Δt = ΔH @ t − ΔH @ t−Δt, the change between them.

import { HOUR, MINUTE } from './time.js';
import { interp, makeSeries, createCycleMapper, findEvent } from './tides.js';

/**
 * The comparison mapper: back(t) gives t−Δt.
 * mode: { kind: 'phase' } (same point in the tide cycle one tidal day earlier, tide-phase
 * matching) or { kind: 'lag', lag } (a fixed Δt, e.g. from a chosen higher high).
 */
export function compareMapper(events, mode = { kind: 'phase' }) {
  if (mode && mode.kind === 'lag' && Number.isFinite(mode.lag)) return createCycleMapper({ events, lag: mode.lag });
  return createCycleMapper({ events });
}

/**
 * A series drawn at t with the values of `series` at back(t), on a regular grid over [t0, t1].
 * Gaps where back(t) has no value (more than maxGap from a sample).
 */
export function shiftedSeries(series, back, t0, t1, step = 10 * MINUTE, maxGap = 45 * MINUTE) {
  const rows = [];
  if (!series || !series.length || !(t1 > t0)) return makeSeries(rows);
  for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) {
    const v = interp(series, back(t), maxGap);
    if (Number.isFinite(v)) rows.push([t, v]);
  }
  return makeSeries(rows);
}

/** A duration as "DD HH:mm" (days, hours, minutes), e.g. 24 h 50 min → "01 00:50". */
export function ddhhmm(ms) {
  if (!Number.isFinite(ms)) return '—';
  const sign = ms < 0 ? '−' : '';
  const m = Math.round(Math.abs(ms) / MINUTE);
  const p2 = (n) => String(n).padStart(2, '0');
  return `${sign}${p2(Math.floor(m / 1440))} ${p2(Math.floor((m % 1440) / 60))}:${p2(m % 60)}`;
}

/** The higher high tides (classified events) in [t0, t1]. */
export function higherHighs(events, t0 = -Infinity, t1 = Infinity) {
  return events.filter((e) => e.type === 'HHW' && e.t >= t0 && e.t <= t1);
}

/**
 * Δt that puts a chosen earlier higher high under the higher high nearest the time of
 * interest T: lag = (that higher high) − chosen. NaN if there is none or it is not earlier.
 */
export function lagToHigh(events, T, chosenT) {
  const ref = findEvent(events, 'HHW', T, 'closest');
  if (!ref || !Number.isFinite(chosenT)) return NaN;
  const lag = ref.t - chosenT;
  return lag >= HOUR ? lag : NaN;
}

/** The next earlier (dir −1) or later (dir +1) higher high from t, or null. */
export function stepHigh(events, t, dir) {
  return findEvent(events, 'HHW', t, dir < 0 ? 'prior' : 'next');
}

/** The three readout views, in toggle order. */
export const RD_VIEWS = [
  { key: 't', label: 't', title: 'Values at the time of interest t' },
  { key: 'c', label: 't−Δt', title: 'Values at the comparison point t−Δt' },
  { key: 'd', label: 'Δt', title: 'Change: values at t minus values at t−Δt' },
];

/** The next view key after `k` (t → t−Δt → Δt → t). */
export function nextView(k) {
  const i = RD_VIEWS.findIndex((v) => v.key === k);
  return RD_VIEWS[(i + 1) % RD_VIEWS.length].key;
}

/** Difference of two readouts (a at t, b at t−Δt), field by field. */
export function readoutDiff(a, b) {
  const d = (x, y) => (Number.isFinite(x) && Number.isFinite(y) ? x - y : NaN);
  return { level: d(a.level, b.level), tide: d(a.tide, b.tide), anomaly: d(a.anomaly, b.anomaly), cov: d(a.cov, b.cov) };
}
