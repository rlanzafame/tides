// Builds the analysis model for one render: cycle boundaries, aligned predictions,
// residuals, cycle-to-cycle changes, summary tables and covariate values.

import { HOUR, MINUTE, fmtInterval } from './time.js';
import { datumName, obsSourceLabel } from './config.js';
import { smoothSeries, normalizeAvg } from './smoothing.js';
import {
  interp,
  stepValue,
  extremum,
  mapSeries,
  sampleSeries,
  sliceSeries,
  lowerBound,
  upperBound,
  phaseAt,
  createCycleMapper,
  CYCLE_METHODS,
  LUNAR_DAY,
} from './tides.js';

const OBS_GAP = 45 * MINUTE;
const PRED_GAP = 30 * MINUTE;
/** Inverse-barometer response: about 1 cm of water per millibar = 0.0328 ft/mb. */
export const IB_FT_PER_MB = 0.0328;

export const VIEW_MODES = {
  abs: 'Water level (observed and tide only)',
  diff: 'ΔH: anomaly (observed − tide only)',
  change: 'ΔH Δt: change from the comparison point',
};

export const ALIGN_MODES = {
  auto: 'Match observed mean (plotted range)',
  cmp: 'Match at the comparison point',
  datum: 'Datum conversion',
  none: 'None (as published)',
  custom: 'Custom offset',
};

function windowTimes(series, t0, t1) {
  const i0 = lowerBound(series.t, t0);
  const i1 = upperBound(series.t, t1);
  return series.t.subarray(i0, i1);
}

/**
 * The offset added to the published predictions. It is one number for the whole plot, so it
 * moves every prediction up or down by the same amount and cancels in every change.
 */
function computeOffset({ alignMode, customOffset, site, obs, pred, from, to, C }) {
  const datum = site.datumOffset;
  const predDatum = datumName(site.noaa.datum);
  // Labels read after "predictions …" in notes, captions and the statement.
  const datumLabel = (d) =>
    d.phrase || (d.value === 0 ? `as published (${predDatum}, the same datum as the observed data)` : `shifted ${signed(d.value)} ft for the datum conversion`);
  if (alignMode === 'custom') {
    const v = Number(customOffset) || 0;
    return { value: v, mode: 'custom', label: `shifted ${signed(v)} ft by a custom offset` };
  }
  if (alignMode === 'none') return { value: 0, mode: 'none', label: `as published (${predDatum})` };
  if (alignMode === 'datum' && datum) return { value: datum.value, mode: 'datum', label: datumLabel(datum), note: datum.note };
  const matching = alignMode === 'auto' || alignMode === 'cmp';
  let fallback = '';
  if (alignMode === 'cmp') {
    // Observed and predicted agree at the comparison point, so non-tidal (observed − tide) at any
    // other moment is the non-tidal change since then.
    const o = interp(obs, C, OBS_GAP);
    const p = interp(pred, C, PRED_GAP);
    if (Number.isFinite(o) && Number.isFinite(p)) {
      const v = o - p;
      return { value: v, mode: 'cmp', label: `shifted ${signed(v)} ft to match the observed reading at the comparison point` };
    }
    fallback = 'No observed reading at the comparison point to match';
  }
  let n = 0;
  if (matching) {
    let sum = 0;
    for (const t of windowTimes(obs, from, to)) {
      const o = interp(obs, t, OBS_GAP);
      const p = interp(pred, t, PRED_GAP);
      if (Number.isFinite(o) && Number.isFinite(p)) {
        sum += o - p;
        n++;
      }
    }
    if (n >= 12) {
      const v = sum / n;
      return {
        value: v,
        mode: 'auto',
        label: `shifted ${signed(v)} ft to match the observed mean over the plotted range`,
        note: fallback ? `${fallback}, so the observed mean over the plotted range is used.` : '',
      };
    }
  }
  if (datum) {
    return {
      value: datum.value,
      mode: 'datum',
      label: datumLabel(datum),
      note: !matching
        ? datum.note
        : fallback
          ? `${fallback}, so the datum conversion is used.`
          : n
            ? `Too few observed readings in the plotted range to match (${n}; 12 are needed), so the datum conversion is used.`
            : 'No observed data in the plotted range to match, so the datum conversion is used.',
    };
  }
  return {
    value: 0,
    mode: 'none',
    label: `as published (${predDatum})`,
    note: alignMode === 'datum' ? 'No datum conversion is known for this site.' : fallback ? `${fallback}, so the tide-only curve is shown as published.` : '',
  };
}

/** Name of moment i (bounds[i]): the time of interest, the comparison point, then earlier ones. */
export function momentLabel(m, i) {
  if (i === 0) return 'Time of interest';
  if (i === 1) return 'Comparison point';
  return m.method && m.method.key === 'manual' ? `${i} × ${fmtInterval(m.method.lag)} earlier` : `${i} cycles earlier`;
}

/** Name of cycle i, the interval from bounds[i + 1] to bounds[i]. */
export function cycleLabel(m, i) {
  if (!(m.method && m.method.key === 'manual')) return i === 0 ? 'Current cycle' : `${i} cycle${i > 1 ? 's' : ''} earlier`;
  if (i === 0) return 'Comparison point to time of interest';
  const d = fmtInterval(m.method.lag);
  return i === 1 ? `${d} earlier` : `${i} × ${d} earlier`;
}

/** Median spacing of a series' samples (ms); 0 when it has fewer than two. */
function typicalStep(s) {
  const n = Math.min(s.length - 1, 400);
  if (n < 1) return 0;
  const d = [];
  for (let k = 0; k < n; k++) {
    const i = Math.floor((k * (s.length - 1)) / n);
    d.push(s.t[i + 1] - s.t[i]);
  }
  d.sort((a, b) => a - b);
  return d[Math.floor(d.length / 2)];
}

export function signed(v, digits = 2) {
  if (!Number.isFinite(v)) return '—';
  const s = Math.abs(v).toFixed(digits);
  if (Number(s) === 0) return (0).toFixed(digits);
  return (v < 0 ? '−' : '+') + s;
}

/**
 * Why there is no observed reading: a gap in the record, or data this page could not load.
 * @param {'cdec'|'noaa'} source the site's observed source
 */
export function missingReason(err, snapshot, source = 'cdec') {
  const agency = source === 'noaa' ? 'NOAA' : 'CDEC';
  if (!err) return `(gap in the ${agency} record)`;
  if (source === 'cdec' && err.kind === 'noroute' && snapshot) {
    return '(this page can only show recent CDEC data, from the snapshot published with the site; older readings need the local server or a proxy, see Settings)';
  }
  if (source === 'cdec' && err.kind === 'noroute') return '(CDEC cannot be read from this page; run the local server or set a proxy in Settings)';
  return `(${agency} data could not be loaded: ${err.message})`;
}

/** Whether a series has a value between t0 and t1. */
function hasValueIn(s, t0, t1) {
  if (!s || !s.length) return false;
  const end = upperBound(s.t, t1);
  for (let i = lowerBound(s.t, t0); i < end; i++) if (Number.isFinite(s.v[i])) return true;
  return false;
}

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Where the site's own anomaly comes from: "CDEC MAL − NOAA 9415112, predictions converted …". */
function ownAnomalySource(site, a) {
  const o = site.obs;
  if (o.source === 'noaa' && o.station === site.noaa.station) return `NOAA ${o.station}, observed and tide only in ${datumName(o.datum)}`;
  return `${obsSourceLabel(site)} − NOAA ${site.noaa.station}${a.mode === 'datum' && a.value !== 0 ? `, tide-only curve ${a.label}` : ''}`;
}

/**
 * The water level anomaly shown, and why. The site's own is shown when it has values in the
 * plotted range. Otherwise the caller loads the alternative site's (a NOAA station nearby)
 * and analyses again, so `cov` is the alternative; with neither, nothing is shown.
 * @returns {{source: 'site'|'alternative'|'none', def: object, place: string, reason: string, why: string}}
 *   reason: why the site's own is not shown ('' when it is); why: the full explanation.
 */
function anomalyStatus({ site, cov, anomaly, anomalyOffset, obs, from, to, obsError, cdecSnapshot }) {
  const name = site.name;
  let reason = '';
  let detail = '';
  if (!site.obs) reason = `${name} has no observed water level`;
  else if (!hasValueIn(obs, from, to)) {
    reason = `${name} has no observed data for this period`;
    detail = ' ' + missingReason(obsError, cdecSnapshot, site.obs.source);
  } else if (!anomalyOffset) reason = `${name} has too few observed readings in the plotted range to set the anomaly’s level (no datum conversion is known)`;
  else if (!hasValueIn(anomaly, from, to)) reason = `there is no tide-only level for ${name} to compare with for this period`;
  const def = cov.def;
  if (def.kind === 'gauge-anomaly') {
    if (reason) {
      const alt = site.covariates && site.covariates.anomalyAlt;
      return { source: 'none', def, place: name, reason, why: `${capitalize(reason)}${detail}${alt ? '' : ', and there is no alternative site for it'}.` };
    }
    const level = anomalyOffset.mode === 'relative' ? ' No datum conversion is known, so its level is relative to the plotted range; its changes are exact.' : '';
    return {
      source: 'site',
      def,
      place: name,
      reason: '',
      why: `Non-tidal water level (observed minus tide) at ${name} itself (${ownAnomalySource(site, anomalyOffset)}).${level} Shown because ${name} has observed data for this period.`,
    };
  }
  const where = `${def.place} (NOAA ${def.station})`;
  const lead = capitalize(reason || `${name} has no water level anomaly of its own`) + detail;
  if (!hasValueIn(cov.series, from, to)) {
    return { source: 'none', def, place: def.place, reason, why: `${lead}, and the alternative site, ${where}, has no data for this period either.` };
  }
  return {
    source: 'alternative',
    def,
    place: def.place,
    reason,
    why:
      `${lead}, so this is the anomaly at ${where}, the alternative site: NOAA observed minus tide only there. ` +
      `It shows conditions across the area, such as wind, air pressure and river flow, but not those local to ${name}.`,
  };
}

// Each source publishes on its own schedule, so the newest covariate reading can trail the
// newest water level by a report or two; up to this long, the latest reading is used.
const COV_HOLD = 12 * MINUTE;

function covValueAt(c, t) {
  if (!c.series || !c.series.length) return NaN;
  if (c.def.step) return stepValue(c.series, t, 2.5 * 24 * HOUR);
  const v = interp(c.series, t, (c.def.maxGapMin || 60) * MINUTE);
  if (Number.isFinite(v)) return v;
  const n = c.series.length;
  const last = c.series.t[n - 1];
  return t > last && t - last <= COV_HOLD ? c.series.v[n - 1] : NaN;
}

function circularValueAt(series, t, maxGap = 60 * MINUTE) {
  // Nearest direction reading (directions do not interpolate linearly across north).
  if (!series || !series.length) return NaN;
  const i = lowerBound(series.t, t);
  let best = -1;
  for (const j of [i - 1, i]) {
    if (j < 0 || j >= series.length) continue;
    if (Math.abs(series.t[j] - t) > maxGap) continue;
    if (best < 0 || Math.abs(series.t[j] - t) < Math.abs(series.t[best] - t)) best = j;
  }
  return best < 0 ? NaN : series.v[best];
}

/** At most this many moments (the time of interest, the comparison point and earlier ones). */
export const MAX_MOMENTS = 15;
/** An earlier moment this close before the plotted range still counts, and widens it. */
const RANGE_TOL = 1.5 * HOUR;

export const RANGE_ANCHORS = { toi: 'the time of interest', cmp: 'the comparison point' };

/**
 * The plotted range and the moments in it.
 * @param {number} T time of interest
 * @param {object} mapper cycle mapper: back(T) is the comparison point
 * @param {{before: number, after: number, anchor: 'toi'|'cmp'}} range tidal cycles (mean
 *   tidal days) before and after the anchor
 * @returns {{windowStart: number, windowEnd: number, anchorT: number, bounds: number[], n: number}}
 *   bounds[0..n-1] are the moments: the time of interest, the comparison point (always, even
 *   outside the range), then earlier ones at the same interval while they fall in the range,
 *   at most one per tidal cycle of it before the anchor. bounds[n] is one interval before the
 *   oldest moment, for its change.
 */
export function plotRange(T, mapper, range) {
  const C = mapper.back(T);
  const anchorIndex = range.anchor === 'cmp' ? 1 : 0;
  const anchorT = anchorIndex ? C : T;
  let windowStart = anchorT - range.before * LUNAR_DAY;
  const windowEnd = anchorT + range.after * LUNAR_DAY;
  const maxBefore = Math.ceil(range.before - 1e-9);
  const bounds = [T, C];
  while (bounds.length < MAX_MOMENTS && bounds.length - 1 - anchorIndex < maxBefore) {
    const prev = mapper.back(bounds[bounds.length - 1]);
    if (!(prev >= windowStart - RANGE_TOL)) break;
    bounds.push(prev);
  }
  const n = bounds.length;
  // Start the plot at the oldest moment in it, when that is a little before the range.
  for (let k = 1; k < n; k++) if (bounds[k] >= windowStart - RANGE_TOL) windowStart = Math.min(windowStart, bounds[k]);
  bounds.push(mapper.back(bounds[n - 1]));
  return { windowStart, windowEnd, anchorT, bounds, n };
}

/**
 * @param {object} o
 * @param {object} o.site
 * @param {number} o.T time of interest
 * @param {{before: number, after: number, anchor: string}} o.range plotted range (see plotRange)
 * @param {object} o.mapper cycle mapper (tides.createCycleMapper): back(T) is the comparison point
 * @param {object} o.obs observed series (may be empty)
 * @param {object} o.pred predicted series (as published)
 * @param {Array} o.events classified high/low tide events (as published)
 * @param {string} o.alignMode
 * @param {number} o.customOffset
 * @param {number} o.latestObsT time of the latest observation available (or NaN)
 * @param {Array} o.covariates [{ key, def, series, dir }]; the 'anomaly' entry is the site's own
 *   (derived here) or, when the site has none, the alternative site's (see anomalyStatus)
 * @param {boolean} o.hiloOnly predictions interpolated from highs/lows
 * @param {object} [o.obsError] why the observed series could not be loaded, if it could not
 * @param {boolean} [o.cdecSnapshot] CDEC data come from the snapshot published with the site
 * @param {string} [o.avg] averaging of ΔH (js/smoothing.js: 'raw' default, 'ema1', 'ema3',
 *   'mean25'); the same filter at t and t−Δt, so ΔH Δt = ΔHavg(t) − ΔHavg(t−Δt)
 */
export function analyze(o) {
  const { site, T, mapper, obs, pred, events, alignMode, customOffset, latestObsT } = o;
  const range = { before: 2, after: 0.5, anchor: 'toi', ...o.range };
  const { windowStart, windowEnd, anchorT, bounds, n: nMoments } = plotRange(T, mapper, range);
  // Complete cycles (intervals between moments) shown.
  const cycles = nMoments - 1;
  const durations = bounds.slice(0, nMoments).map((t, i) => t - bounds[i + 1]);
  // Observed and predicted are matched over the plotted range, up to the time of interest.
  const matchTo = Math.min(windowEnd, T);

  const offset = computeOffset({ alignMode, customOffset, site, obs, pred, from: windowStart, to: matchTo, C: bounds[1] });
  const predA = mapSeries(pred, (t, v) => v + offset.value);
  const obsAt = (t) => interp(obs, t, OBS_GAP);
  // Same arithmetic as anomalyAt below, so with equal offsets the two agree to the last bit
  // (CDEC and NOAA values have 2–3 decimals, so differences often land on a rounding edge).
  const predAt = (t) => interp(pred, t, PRED_GAP) + offset.value;

  // Water level anomaly at the gauge, computed like the anomaly at a NOAA reference station:
  // with the datum conversion (a fixed offset) rather than the plotted mean, so it keeps its
  // level. Without a known conversion it is relative to the plotted range.
  let anomalyOffset = null;
  if (site.obs) {
    const a = computeOffset({ alignMode: site.datumOffset ? 'datum' : 'auto', customOffset: 0, site, obs, pred, from: windowStart, to: matchTo });
    if (a.mode === 'datum') anomalyOffset = { ...a, mode: 'datum' };
    else if (a.mode === 'auto') anomalyOffset = { ...a, mode: 'relative' };
  }
  const anomalyAt = (t) => (anomalyOffset ? obsAt(t) - (interp(pred, t, PRED_GAP) + anomalyOffset.value) : NaN);
  const anomaly = anomalyOffset ? mapSeries(obs, (t, v) => v - (interp(pred, t, PRED_GAP) + anomalyOffset.value)) : mapSeries(obs, () => NaN);

  const latest = Number.isFinite(latestObsT) ? latestObsT : NaN;
  const obsAtT = obsAt(T);
  const isFuture = !Number.isFinite(obsAtT) && (!Number.isFinite(latest) || T > latest);

  // Window slices for plotting (with a small margin).
  const pad = 30 * MINUTE;
  const obsWin = sliceSeries(obs, windowStart - pad, windowEnd + pad);
  const predWin = sliceSeries(predA, windowStart - pad, windowEnd + pad);

  // Same moment in the previous cycle, aligned onto the current time axis.
  const obsPrev = sampleSeries(windowTimes(obs, windowStart - pad, windowEnd + pad), (t) => obsAt(mapper.back(t)));
  const predPrev = sampleSeries(windowTimes(predA, windowStart - pad, windowEnd + pad), (t) => predAt(mapper.back(t)));

  // Differences.
  const avg = normalizeAvg(o.avg || 'raw');
  const residualRaw = mapSeries(obsWin, (t, v) => v - predAt(t));
  // Averaged ΔH over all observed data (so a causal average is warmed up at the window's start
  // and the comparison point), then read at t and t−Δt with the same filter.
  const residAll = avg === 'raw' ? null : smoothSeries(mapSeries(obs, (t, v) => v - predAt(t)), avg);
  const residAt = residAll ? (t) => interp(residAll, t, OBS_GAP) : (t) => obsAt(t) - predAt(t);
  const residual = residAll ? sliceSeries(residAll, windowStart - pad, windowEnd + pad) : residualRaw;
  // ΔH one comparison interval earlier (ΔH @ t−Δt), moved forward onto the current time axis.
  const residPrev = sampleSeries(windowTimes(obs, windowStart - pad, windowEnd + pad), (t) => residAt(mapper.back(t)));
  const dObs = mapSeries(obsWin, (t, v) => v - obsAt(mapper.back(t)));
  const dPred = mapSeries(predWin, (t, v) => v - predAt(mapper.back(t)));
  const dNonTidalRaw = mapSeries(dObs, (t, v) => v - interp(dPred, t, PRED_GAP));
  const dNonTidal = residAll ? mapSeries(residual, (t, v) => v - residAt(mapper.back(t))) : dNonTidalRaw;

  // Key moments: T, the comparison point and earlier ones at the same interval.
  const moments = bounds.slice(0, nMoments).map((t, i) => {
    const ob = obsAt(t);
    const pr = predAt(t);
    return { i, t, obs: ob, pred: pr, resid: residAll ? residAt(t) : ob - pr };
  });
  for (let i = 0; i < moments.length - 1; i++) {
    const a = moments[i];
    const b = moments[i + 1];
    a.dObs = a.obs - b.obs;
    a.dPred = a.pred - b.pred;
    a.dNonTidal = residAll ? a.resid - b.resid : a.dObs - a.dPred;
  }
  {
    // Change for the oldest moment relative to the cycle before it.
    const a = moments[moments.length - 1];
    const tb = bounds[moments.length];
    a.dObs = a.obs - obsAt(tb);
    a.dPred = a.pred - predAt(tb);
    a.dNonTidal = residAll ? a.resid - residAt(tb) : a.dObs - a.dPred;
  }

  // Cycle summaries (min / max within each cycle).
  const edgeTol = 20 * MINUTE;
  const flag = (x, a, b) => (x ? { ...x, edge: x.t - a < edgeTol || b - x.t < edgeTol } : null);
  const obsLast = obs.length ? obs.t[obs.length - 1] : -Infinity;
  const cycleSummary = [];
  // One extra (unshown) cycle so that the oldest shown cycle also has a "change" value.
  for (let i = 0; i <= cycles; i++) {
    const end = bounds[i];
    const start = bounds[i + 1];
    const obsCovered = obs.length && obs.t[0] <= start + HOUR && obsLast >= end - HOUR;
    const oMax = obsCovered ? flag(extremum(obs, start, end, 'max'), start, end) : null;
    const oMin = obsCovered ? flag(extremum(obs, start, end, 'min'), start, end) : null;
    const pMax = flag(extremum(predA, start, end, 'max'), start, end);
    const pMin = flag(extremum(predA, start, end, 'min'), start, end);
    let rs = 0;
    let rn = 0;
    let rMax = -Infinity;
    let rMin = Infinity;
    for (let k = lowerBound(residual.t, start); k < upperBound(residual.t, end); k++) {
      rs += residual.v[k];
      rn++;
      rMax = Math.max(rMax, residual.v[k]);
      rMin = Math.min(rMin, residual.v[k]);
    }
    cycleSummary.push({
      i,
      start,
      end,
      duration: end - start,
      obsMax: oMax,
      obsMin: oMin,
      predMax: pMax,
      predMin: pMin,
      obsRange: oMax && oMin ? oMax.v - oMin.v : NaN,
      predRange: pMax && pMin ? pMax.v - pMin.v : NaN,
      residMean: rn ? rs / rn : NaN,
      residMax: rn ? rMax : NaN,
      residMin: rn ? rMin : NaN,
      partial: !obsCovered,
    });
  }
  for (let i = 0; i < cycleSummary.length; i++) {
    const a = cycleSummary[i];
    const b = cycleSummary[i + 1];
    if (!b) continue;
    a.dObsMax = a.obsMax && b.obsMax ? a.obsMax.v - b.obsMax.v : NaN;
    a.dObsMin = a.obsMin && b.obsMin ? a.obsMin.v - b.obsMin.v : NaN;
    a.dPredMax = a.predMax && b.predMax ? a.predMax.v - b.predMax.v : NaN;
    a.dPredMin = a.predMin && b.predMin ? a.predMin.v - b.predMin.v : NaN;
  }
  cycleSummary.length = cycles;

  // Predicted high/low events in the window, matched to the observed extreme nearby. An
  // extreme at the edge of the search window, or next to a gap in the record, may not be the
  // real one (the peak can fall in the gap), so it is not used.
  const search = 2.5 * HOUR;
  const gapLimit = Math.max(30 * MINUTE, 2.5 * typicalStep(obs));
  const observedExtreme = (t, kind) => {
    const x = extremum(obs, t - search, t + search, kind === 'H' ? 'max' : 'min');
    if (!x || x.t - (t - search) <= 15 * MINUTE || t + search - x.t <= 15 * MINUTE) return null;
    const before = x.i > 0 ? x.t - obs.t[x.i - 1] : Infinity;
    const after = x.i < obs.length - 1 ? obs.t[x.i + 1] - x.t : Infinity;
    return before > gapLimit || after > gapLimit ? { gap: true } : x;
  };
  const tideEvents = events
    .filter((e) => e.t >= windowStart - 5 * MINUTE && e.t <= windowEnd + 5 * MINUTE)
    .map((e) => {
      const ev = { ...e, v: e.v + offset.value, published: e.v };
      const observed = obs.length && obs.t[0] <= e.t - 1.5 * HOUR && obsLast >= e.t + 1.5 * HOUR;
      if (observed) {
        const x = observedExtreme(e.t, e.kind);
        if (x && x.gap) ev.gap = true;
        else if (x) {
          ev.obs = x;
          ev.dv = x.v - ev.v;
          ev.dt = x.t - e.t;
        }
      }
      ev.pending = !observed && e.t > (Number.isFinite(latest) ? latest : -Infinity);
      return ev;
    });
  // Change of each event's height from the same tide one tidal day earlier. Tides are always
  // paired by tide-phase matching: a chosen comparison interval (5 h, 7 days) need not pair them.
  const tideMapper = mapper.method === 'manual' ? createCycleMapper({ events }) : mapper;
  for (const ev of tideEvents) {
    const prevT = tideMapper.back(ev.t);
    const prev = events.reduce((best, e) => (e.kind === ev.kind && Math.abs(e.t - prevT) < 3 * HOUR && (!best || Math.abs(e.t - prevT) < Math.abs(best.t - prevT)) ? e : best), null);
    if (prev) {
      ev.prevPredicted = prev;
      ev.dPredPrev = ev.published - prev.v;
      if (ev.obs) {
        const x = observedExtreme(prev.t, ev.kind);
        if (x && !x.gap) ev.dObsPrev = ev.obs.v - x.v;
      }
    }
  }

  // Covariates at the key moments.
  const covariates = (o.covariates || []).map((c0) => {
    const derived = c0.def.kind === 'gauge-anomaly';
    const c = derived ? { ...c0, series: anomaly, error: null } : c0;
    // The gauge anomaly uses the same interpolation as `moments`, so its change over the
    // cycle equals the non-tidal change.
    const valueAt = derived ? anomalyAt : (t) => covValueAt(c, t);
    const atT = valueAt(T);
    const atPrev = valueAt(bounds[1]);
    const out = { ...c, atT, atPrev, change: atT - atPrev, valueAt };
    if (c.dir) {
      out.dirAt = (t) => circularValueAt(c.dir, t);
      out.dirAtT = out.dirAt(T);
      out.dirAtPrev = out.dirAt(bounds[1]);
    }
    if (c.key === 'pressure' && Number.isFinite(out.change)) out.ibEffect = -out.change * IB_FT_PER_MB;
    if (c.series && c.series.length) {
      const win = sliceSeries(c.series, bounds[1], T);
      if (win.length) {
        let s = 0;
        let mx = -Infinity;
        for (let k = 0; k < win.length; k++) {
          s += win.v[k];
          mx = Math.max(mx, win.v[k]);
        }
        out.cycleMean = s / win.length;
        out.cycleMax = mx;
      }
    }
    return out;
  });

  // Which water level anomaly is shown, and why (only when it is selected).
  const anomalyCov = (o.covariates || []).find((c) => c.key === 'anomaly');
  const anomalyInfo = anomalyCov
    ? anomalyStatus({ site, cov: anomalyCov, anomaly, anomalyOffset, obs, from: windowStart, to: windowEnd, obsError: o.obsError, cdecSnapshot: o.cdecSnapshot })
    : null;

  // Next high tide after T (for the statement).
  const nextHigh = events.find((e) => e.kind === 'H' && e.t > T + MINUTE) || null;

  return {
    site,
    T,
    C: bounds[1],
    cycles,
    range,
    anchorT,
    bounds,
    durations,
    windowStart,
    windowEnd,
    method: { key: mapper.method, ...CYCLE_METHODS[mapper.method], lag: mapper.lag },
    explainT: mapper.explain ? mapper.explain(T) : null,
    // Where the time of interest and the comparison point fall between high and low tides.
    phaseT: phaseAt(events, T),
    phaseC: phaseAt(events, bounds[1]),
    offset,
    anomalyOffset,
    anomaly: anomalyInfo,
    obsError: o.obsError || null,
    cdecSnapshot: !!o.cdecSnapshot,
    hiloOnly: !!o.hiloOnly,
    latestObsT: latest,
    latestObsV: Number.isFinite(latest) ? obsAt(latest) : NaN,
    obsAtT,
    isFuture,
    obs,
    obsWin,
    predWin,
    obsPrev,
    predPrev,
    residual,
    residualRaw,
    avg,
    residPrev,
    dObs,
    dNonTidal,
    dNonTidalRaw,
    moments,
    cycleSummary,
    tideEvents,
    covariates,
    nextHigh: nextHigh ? { ...nextHigh, aligned: nextHigh.v + offset.value } : null,
    hasObsSource: !!site.obs,
    obsSource: obsSourceLabel(site),
    obsLabel: site.obs ? `${site.obs.label} (${obsSourceLabel(site)})` : '',
    predLabel: `NOAA ${site.noaa.station} tide only`,
    units: (site.obs && site.obs.units) || 'ft',
    // With no observed series the plot shows predictions in their own datum (when aligned
    // "as published"); otherwise values are in the observed datum.
    obsDatum: site.obs ? datumName(site.obs.datum) : offset.value === 0 ? datumName(site.noaa.datum) : '',
  };
}
