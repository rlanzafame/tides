// Mechanisms behind non-tidal water level (observed − tide): splits the anomaly at a site into
// the coastal sea level (El Niño, coastal Kelvin waves), air pressure, the ocean signal
// arriving through the Golden Gate, Delta outflow, and an unexplained remainder. Coefficients
// follow van der Kooij (2020), "Fysische mechanismen die de waterstand bij Van Sickle Eiland
// beïnvloeden" (BSc thesis, TU Delft), or are fitted to the window by least squares. Pure
// functions: no DOM, no fetching.

import { HOUR, MINUTE, DAY } from './time.js';
import { interp, stepValue, extremum, makeSeries, mapSeries, nearestIndex, lowerBound, upperBound } from './tides.js';

export const FT_PER_M = 3.28084;
export const M3S_PER_CFS = 0.0283168;

/** San Francisco (Golden Gate): where the ocean signal is measured. */
export const SF_STATION = { id: '9414290', name: 'San Francisco' };

/**
 * Monterey, about 120 km south of the Golden Gate: where the coastal sea level is measured.
 * Coastal Kelvin waves, including those El Niño sends up the coast, travel north past it.
 */
export const COASTAL_STATION = { id: '9413450', name: 'Monterey' };

/** The coastal sea level is the average over the past 25 hours, which removes the tide. */
export const COASTAL_AVERAGE = 25 * HOUR;

/**
 * Mechanisms in display order. `word` is the name used inside a sentence, `legend` the
 * figure's legend entry.
 */
export const MECHANISMS = [
  { key: 'coastal', label: 'Coastal sea level (El Niño, Kelvin waves)', short: 'Coastal', word: 'coastal sea level', legend: 'Coastal sea level' },
  { key: 'ocean', label: 'Ocean signal (Golden Gate)', short: 'Ocean', word: 'ocean', legend: 'Ocean signal (Golden Gate)' },
  { key: 'pressure', label: 'Air pressure', short: 'Pressure', word: 'pressure', legend: 'Air pressure' },
  { key: 'outflow', label: 'Delta outflow', short: 'Outflow', word: 'outflow', legend: 'Delta outflow' },
  { key: 'unexplained', label: 'Unexplained (wind, local and other effects)', short: 'Unexplained', word: 'unexplained', legend: 'Unexplained' },
];

/**
 * The mechanisms shown for a site. Where the coastal sea level is split off, the Golden Gate
 * term is the rest of that signal (what changes within a day or two). Where the site is the
 * Golden Gate itself, that signal is not split off, so the remainder is labelled as containing
 * it.
 */
export function mechanismList(cfg) {
  const coastal = cfg.coastal != null;
  const ocean = cfg.ocean != null;
  const out = [];
  for (const m of MECHANISMS) {
    if ((m.key === 'coastal' && !coastal) || (m.key === 'ocean' && !ocean)) continue;
    if (m.key === 'ocean' && coastal) out.push({ ...m, label: 'Ocean signal, short-term (Golden Gate)', word: 'short-term ocean', legend: 'Ocean signal, short-term' });
    else if (m.key === 'unexplained' && !ocean) {
      out.push({ ...m, label: coastal ? 'Unexplained (short-term ocean signal, wind and other effects)' : 'Unexplained (ocean signal, wind and other effects)' });
    } else out.push(m);
  }
  return out;
}

/**
 * Values from van der Kooij (2020), calibrated at San Francisco Golden Gate (SFGG) and Port
 * Chicago (PC) on high waters of water years 2016–17 and 2018–19.
 */
export const REPORT = {
  citation:
    'van der Kooij, B. (2020). Fysische mechanismen die de waterstand bij Van Sickle Eiland beïnvloeden. BSc thesis, TU Delft.',
  // §6.2.1: SFGG anomaly = −0.009449·p + 9.675 (m, p in mbar); zero at p ≈ 1023.9 mbar.
  pressureSlopeM: -0.009449,
  pressureInterceptM: 9.675,
  // §6.1.1: PC − SFGG anomaly = 3.42e-5·Q + 0.008148 (m, Q in m³/s), only for Q > 600 m³/s.
  outflowSlopeM: 3.42e-5,
  outflowInterceptM: 0.008148,
  outflowThreshold: 600,
  // §6.1.3 and §6.4: non-tidal signal SFGG → PC × 0.89; PC → Mallard Island × 0.98.
  factorSfToPc: 0.89,
  factorPcToMal: 0.98,
  // §6.6: mean travel time of high water from SFGG to PC.
  lagSfToPc: 2 * HOUR + 23 * MINUTE,
  // §6.5–6.6: Van Sickle Island flooded when the observed water level at PC (and Mallard
  // Island) reached 1.27 m above mean tide level (MTL = NAVD88 − 1.12 m at PC), i.e. 2.39 m
  // NAVD88; for the modelled sum of mechanisms the threshold is 1.29 m above MTL (2.41 m).
  floodObservedNavd88M: 2.39,
  floodSumNavd88M: 2.41,
};

/** Reference pressure (mbar) at which the report's pressure effect is zero. */
export const P_REF = REPORT.pressureInterceptM / -REPORT.pressureSlopeM;

/** Pressure effect at San Francisco, ft, from the report's fit. */
export function pressureEffectFt(p) {
  return REPORT.pressureSlopeM * (p - P_REF) * FT_PER_M;
}

/** Delta outflow effect at Port Chicago, ft, from the report's fit (Q in cfs). */
export function outflowEffectFt(cfs) {
  const q = cfs * M3S_PER_CFS;
  if (!Number.isFinite(q)) return NaN;
  return q > REPORT.outflowThreshold ? (REPORT.outflowSlopeM * q + REPORT.outflowInterceptM) * FT_PER_M : 0;
}

/** Outflow regressor for the fit: m³/s above the report's 600 m³/s threshold. */
export function outflowExcess(cfs) {
  const q = cfs * M3S_PER_CFS;
  return Number.isFinite(q) ? Math.max(0, q - REPORT.outflowThreshold) : NaN;
}

/**
 * How the report's coefficients carry over to a site.
 * - ocean: factor F on the Golden Gate signal (null where the site is the Golden Gate).
 * - coastal: factor on the coastal sea level (1 at San Francisco; elsewhere it arrives as part
 *   of the Golden Gate signal, so F; null where the site is Monterey itself).
 * - pressure: 'sf' (San Francisco pressure, delayed and scaled by F, as the report does for
 *   Port Chicago) or 'local' (the site's own pressure covariate).
 * - outflow: factor on the report's outflow effect (0 = not applied).
 * - calibrated: whether the report calibrated these at or next to the site.
 */
export function mechSiteConfig(site) {
  const cfg = siteConfig(site);
  if (site.noaa && site.noaa.station === COASTAL_STATION.id) cfg.coastal = null;
  return cfg;
}

function siteConfig(site) {
  const r = REPORT;
  const fMal = r.factorSfToPc * r.factorPcToMal;
  if (site.id === SF_STATION.id || (site.noaa && site.noaa.station === SF_STATION.id && site.obs && site.obs.source === 'noaa')) {
    return {
      ocean: null,
      coastal: 1,
      pressure: 'local',
      outflow: 0,
      calibrated: true,
      note:
        'San Francisco is where the Golden Gate signal is measured, so that is not split off here. The coastal sea level outside the Golden Gate is, measured at Monterey; ' +
        'the rest of what the ocean does at San Francisco (short-term surge, for example) is part of the unexplained remainder.',
      flood: null,
    };
  }
  if (site.region === 'delta') {
    const known = {
      MRZ: { ocean: r.factorSfToPc, outflow: 1, calibrated: true, note: 'Martinez is about 10 km below Port Chicago; the report’s Port Chicago factors are used.' },
      MAL: { ocean: fMal, outflow: r.factorPcToMal, calibrated: true, note: 'Port Chicago factors × 0.98 (Port Chicago → Mallard Island, r = 0.97).' },
    }[site.id];
    const c = known || {
      ocean: fMal,
      outflow: r.factorPcToMal,
      calibrated: false,
      note: `The report did not calibrate ${site.name}; the Mallard Island factors are used as a stand-in.`,
    };
    return {
      ...c,
      coastal: c.ocean,
      pressure: 'sf',
      flood:
        site.id === 'MAL'
          ? {
              value: r.floodObservedNavd88M * FT_PER_M,
              label: 'Van Sickle Island overflow level',
              phrase: 'Van Sickle Island overflow level',
              note:
                'Observed water level at which Van Sickle Island flooded in January 2017 and February 2019: 1.27 m above mean tide level at Port Chicago and Mallard Island, 2.39 m (7.84 ft) NAVD88 (van der Kooij 2020, §6.5).',
            }
          : null,
    };
  }
  return {
    ocean: 1,
    coastal: 1,
    pressure: 'local',
    outflow: 0,
    calibrated: false,
    note: 'The report did not calibrate this site: the Golden Gate signal is applied with factor 1, the pressure effect with San Francisco’s coefficient, and no outflow effect (the report found none at San Francisco).',
    flood: null,
  };
}

/**
 * Travel time of high water from San Francisco to the site: the median, over the site's
 * high tides, of the time since the latest San Francisco high at most 1 h after it and
 * at most 9 h before it. NaN when nothing matches.
 */
export function highWaterLag(siteEvents, sfEvents) {
  const sf = sfEvents.filter((e) => e.kind === 'H').map((e) => e.t).sort((a, b) => a - b);
  const lags = [];
  for (const e of siteEvents) {
    if (e.kind !== 'H') continue;
    const i = upperBound(sf, e.t + HOUR) - 1;
    if (i >= 0 && e.t - sf[i] <= 9 * HOUR) lags.push(e.t - sf[i]);
  }
  if (!lags.length) return NaN;
  lags.sort((a, b) => a - b);
  const m = lags.length >> 1;
  return lags.length % 2 ? lags[m] : (lags[m - 1] + lags[m]) / 2;
}

/**
 * interp(), or else the nearest sample within `hold`: for drivers that change slowly and whose
 * latest value can be a little older than the latest water level (pressure is often published
 * a few minutes behind).
 */
export function interpHold(s, x, maxGap, hold) {
  if (!s || !s.length) return NaN;
  const v = interp(s, x, maxGap);
  if (Number.isFinite(v)) return v;
  const i = nearestIndex(s, x);
  return i >= 0 && Math.abs(s.t[i] - x) <= hold ? s.v[i] : NaN;
}

/** Ocean (non-tidal, non-pressure) signal at San Francisco: anomaly minus pressure effect. */
export function sfOceanSignal(sfAnomaly, sfPressure) {
  return mapSeries(sfAnomaly, (t, v) => v - pressureEffectFt(interpHold(sfPressure, t, HOUR, HOUR)));
}

/**
 * Coastal sea level (ft) at each hour in [t0, t1]: the average over the past 25 hours of
 * Monterey's non-tidal (observed − tide) minus its pressure effect (the report's San Francisco fit).
 * Averaging over 25 hours removes the tide and short-lived surge; what is left changes over
 * days to months: El Niño, coastal Kelvin waves, and sea-level rise since the tidal datum
 * epoch (NOAA's predictions use 1983–2001 mean sea level).
 */
export function coastalLevel(anomaly, pressure, t0, t1) {
  if (!anomaly || !anomaly.length || !pressure || !pressure.length) return makeSeries([]);
  const corrected = mapSeries(anomaly, (t, v) => v - pressureEffectFt(interpHold(pressure, t, HOUR, HOUR)));
  if (!corrected.length) return makeSeries([]);
  // Up to the last reading only: later averages would only repeat older data.
  const end = Math.min(t1, corrected.t[corrected.length - 1]);
  const at = [];
  for (let x = Math.ceil(t0 / HOUR) * HOUR; x <= end; x += HOUR) at.push(x);
  const v = runningMean(corrected.t, corrected.v, at, COASTAL_AVERAGE, 0.7, 'trailing');
  return makeSeries(at.map((x, i) => [x, v[i]]));
}

/**
 * Regressors at time t, before coefficients: pressure (mbar), ocean signal (ft), coastal sea
 * level (ft) and outflow (cfs). The Golden Gate signal, and with it the coastal sea level, and
 * San Francisco pressure are read `lag` earlier.
 */
function drivers(inp, cfg, t) {
  const lag = Number.isFinite(inp.lag) ? inp.lag : 0;
  const pSeries = cfg.pressure === 'sf' ? inp.sfPressure : inp.pressure;
  const pT = cfg.pressure === 'sf' ? t - lag : t;
  return {
    p: pSeries ? interpHold(pSeries, pT, HOUR, HOUR) : NaN,
    ocean: cfg.ocean != null && inp.sfOcean ? interp(inp.sfOcean, t - lag, 45 * MINUTE) : NaN,
    coastal: cfg.coastal != null && inp.coastal ? interpHold(inp.coastal, cfg.ocean != null ? t - lag : t, 90 * MINUTE, 90 * MINUTE) : NaN,
    q: inp.outflow ? stepValue(inp.outflow, t, 2.5 * DAY) : NaN,
  };
}

/**
 * The anomaly at the site and the datum offset it uses. With no known datum conversion, the
 * level is set by the window mean of non-tidal (observed − tide) (mode 'relative').
 */
export function siteAnomaly({ obs, pred, t0, t1, datumOffset }) {
  const i0 = lowerBound(obs.t, t0);
  const i1 = upperBound(obs.t, t1);
  const t = [];
  const raw = [];
  const ov = [];
  for (let i = i0; i < i1; i++) {
    const p = interp(pred, obs.t[i], 30 * MINUTE);
    if (!Number.isFinite(p)) continue;
    t.push(obs.t[i]);
    ov.push(obs.v[i]);
    raw.push(obs.v[i] - p);
  }
  let offset = Number.isFinite(datumOffset) ? datumOffset : NaN;
  const mode = Number.isFinite(offset) ? 'datum' : 'relative';
  if (mode === 'relative') offset = raw.length ? raw.reduce((a, b) => a + b, 0) / raw.length : 0;
  return { t: Float64Array.from(t), v: Float64Array.from(raw.map((x) => x - offset)), obs: Float64Array.from(ov), offset, mode };
}

/**
 * Report coefficients for a site, in the form decompose() uses:
 * component = a·(regressor) with regressors p − P_REF (mbar), ocean (ft), outflow (cfs, via the
 * report's threshold formula).
 */
export function reportCoefficients(cfg) {
  const pScale = cfg.pressure === 'sf' ? cfg.ocean ?? 1 : 1;
  return {
    mode: 'report',
    pressure: REPORT.pressureSlopeM * FT_PER_M * pScale,
    ocean: cfg.ocean,
    coastal: cfg.coastal ?? null,
    outflow: cfg.outflow,
    constant: 0,
  };
}

/** The mechanisms that apply at a site, as decompose() keys them. */
function mechanismKeys(cfg) {
  return ['pressure', ...(cfg.ocean != null ? ['ocean'] : []), ...(cfg.coastal != null ? ['coastal'] : []), 'outflow'];
}

function componentValues(coeffs, d) {
  const pressure = Number.isFinite(coeffs.pressure) ? coeffs.pressure * (d.p - P_REF) : 0;
  // Where the coastal sea level is split off, the ocean term is the rest of the Golden Gate signal.
  const split = coeffs.coastal != null;
  const coastal = split ? coeffs.coastal * d.coastal : 0;
  const ocean = coeffs.ocean == null ? 0 : coeffs.ocean * (split ? d.ocean - d.coastal : d.ocean);
  let outflow = 0;
  if (coeffs.mode === 'fit') outflow = coeffs.outflow ? coeffs.outflow * outflowExcess(d.q) : 0;
  else if (coeffs.outflow) outflow = coeffs.outflow * outflowEffectFt(d.q);
  return { pressure, ocean, coastal, outflow };
}

/**
 * Split the anomaly into mechanisms at each observed time.
 * @param {object} inp { obs, pred (published), datumOffset, t0, t1, pressure, sfPressure,
 *   sfOcean, coastal, outflow, lag }
 * @param {object} cfg mechSiteConfig(site)
 * @param {object} coeffs reportCoefficients(cfg) or fitCoefficients(...).coeffs
 * @returns aligned Float64Arrays: t, observed, predicted (with offset), anomaly, pressure,
 *   ocean, coastal, outflow, explained, unexplained. Where a mechanism's driver has no data,
 *   that mechanism, the explained sum and the unexplained part are NaN (the anomaly is not
 *   split there); `missing` counts those samples per mechanism.
 */
export function decompose(inp, cfg, coeffs) {
  const a = siteAnomaly(inp);
  const n = a.t.length;
  const keys = mechanismKeys(cfg);
  const out = { t: a.t, anomaly: a.v, observed: a.obs, offset: a.offset, offsetMode: a.mode, keys, missing: { pressure: 0, ocean: 0, coastal: 0, outflow: 0 } };
  for (const k of ['predicted', 'pressure', 'ocean', 'coastal', 'outflow', 'explained', 'unexplained']) out[k] = new Float64Array(n).fill(NaN);
  for (let i = 0; i < n; i++) {
    out.predicted[i] = a.obs[i] - a.v[i];
    const c = componentValues(coeffs, drivers(inp, cfg, a.t[i]));
    let sum = 0;
    for (const k of keys) {
      out[k][i] = c[k];
      sum += c[k];
      if (!Number.isFinite(c[k])) out.missing[k]++;
    }
    if (Number.isFinite(sum)) {
      out.explained[i] = sum;
      out.unexplained[i] = a.v[i] - sum;
    }
  }
  if (a.mode === 'relative') {
    // No datum conversion: the anomaly's level is unknown, so set it to make the unexplained
    // part average zero (the mechanisms account for the mean level).
    let s = 0;
    let m = 0;
    for (const v of out.unexplained) if (Number.isFinite(v)) (s += v), m++;
    const shift = m ? s / m : 0;
    for (let i = 0; i < n; i++) {
      out.anomaly[i] -= shift;
      out.unexplained[i] -= shift;
      out.predicted[i] += shift;
    }
    out.offset += shift;
  }
  return out;
}

/** Least squares by normal equations with partial pivoting; null if singular. */
export function leastSquares(X, y) {
  const k = X[0].length;
  const A = Array.from({ length: k }, () => new Array(k + 1).fill(0));
  for (let r = 0; r < X.length; r++) {
    const x = X[r];
    for (let i = 0; i < k; i++) {
      for (let j = 0; j < k; j++) A[i][j] += x[i] * x[j];
      A[i][k] += x[i] * y[r];
    }
  }
  for (let c = 0; c < k; c++) {
    let piv = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    if (Math.abs(A[piv][c]) < 1e-12) return null;
    [A[c], A[piv]] = [A[piv], A[c]];
    for (let r = 0; r < k; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let j = c; j <= k; j++) A[r][j] -= f * A[c][j];
    }
  }
  return A.map((row, i) => row[k] / row[i]);
}

/**
 * The fit uses 25-hour running means (two semidiurnal tidal cycles): the mechanisms act over
 * hours to days, while what varies at tidal periods (errors in the tide-only level's timing or
 * range) is not one of them and would otherwise swamp the fit.
 */
export const FIT_AVERAGE = 25 * HOUR;
/** Minimum span of averaged values (so a window of about 2.5 days or more). */
export const FIT_MIN_SPAN = 36 * HOUR;
const FIT_MIN_ROWS_PER_TERM = 10;

/**
 * Running mean of (t, v) at each time x in `at`, skipping NaN: centred, over [x − w/2, x + w/2],
 * or trailing, over [x − w, x]. NaN where fewer than `minFill` of the samples expected in the
 * window are present.
 */
export function runningMean(t, v, at, w, minFill = 0.7, align = 'centre') {
  const n = t.length;
  const cs = new Float64Array(n + 1);
  const cn = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const ok = Number.isFinite(v[i]);
    cs[i + 1] = cs[i] + (ok ? v[i] : 0);
    cn[i + 1] = cn[i] + (ok ? 1 : 0);
  }
  const expected = w / typicalStep(t);
  const before = align === 'trailing' ? w : w / 2;
  const after = align === 'trailing' ? 0 : w / 2;
  return at.map((x) => {
    const i0 = lowerBound(t, x - before);
    const i1 = upperBound(t, x + after);
    const c = cn[i1] - cn[i0];
    return c > 0 && c >= minFill * expected ? (cs[i1] - cs[i0]) / c : NaN;
  });
}

/**
 * Fit anomaly = c + a_p·(p − P_REF) + a_o·ocean + a_q·max(0, Q − 600 m³/s) over the window, on
 * hourly values of 25-hour running means. Terms whose regressor does not vary (e.g. outflow that
 * never exceeds 600 m³/s) are left out. The coastal sea level is part of the Golden Gate signal,
 * so it takes the ocean coefficient; at San Francisco it is measured, not fitted (factor 1), and
 * the fit is to what is left after it.
 * @returns {{ok:boolean, reason?:string, coeffs?, r2?, rmse?, n?, dropped:string[], collinear?,
 *   coastalFixed:boolean}}
 */
export function fitCoefficients(inp, cfg) {
  const a = siteAnomaly(inp);
  const terms = [
    { key: 'pressure', x: (d) => d.p - P_REF },
    ...(cfg.ocean != null ? [{ key: 'ocean', x: (d) => d.ocean }] : []),
    { key: 'outflow', x: (d) => outflowExcess(d.q) },
  ];
  const coastalFixed = cfg.ocean == null && cfg.coastal != null;
  const short = { ok: false, reason: 'too little overlapping data to fit (about 2½ days are needed)', dropped: [], coastalFixed };
  if (a.t.length < 2) return short;
  const D = Array.from(a.t, (t) => drivers(inp, cfg, t));
  // Hourly times at which the running means are evaluated.
  const at = [];
  for (let x = Math.ceil(a.t[0] / HOUR) * HOUR; x <= a.t[a.t.length - 1]; x += HOUR) at.push(x);
  const y0 = coastalFixed ? Array.from(a.v, (v, i) => v - cfg.coastal * D[i].coastal) : a.v;
  const yf = runningMean(a.t, y0, at, FIT_AVERAGE);
  const dropped = [];
  const use = [];
  for (const tm of terms) {
    const xf = runningMean(a.t, D.map((d) => tm.x(d)), at, FIT_AVERAGE);
    const vals = xf.filter(Number.isFinite);
    const mean = vals.reduce((s, v) => s + v, 0) / Math.max(1, vals.length);
    const sd = Math.sqrt(vals.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, vals.length));
    if (vals.length < FIT_MIN_ROWS_PER_TERM || sd < 1e-6) dropped.push(tm.key);
    else use.push({ ...tm, xf });
  }
  if (!use.length) return { ok: false, reason: 'none of the drivers has data that varies in this window', dropped, coastalFixed };
  const idx = [];
  for (let j = 0; j < at.length; j++) if (Number.isFinite(yf[j]) && use.every((tm) => Number.isFinite(tm.xf[j]))) idx.push(j);
  const span = idx.length ? at[idx[idx.length - 1]] - at[idx[0]] : 0;
  if (span < FIT_MIN_SPAN || idx.length < FIT_MIN_ROWS_PER_TERM * (use.length + 1)) return { ...short, dropped };
  const X = idx.map((j) => [1, ...use.map((tm) => tm.xf[j])]);
  const y = idx.map((j) => yf[j]);
  const b = leastSquares(X, y);
  if (!b) return { ok: false, reason: 'the drivers are too closely related to separate in this window', dropped, coastalFixed };
  const coeffs = { mode: 'fit', pressure: 0, ocean: cfg.ocean == null ? null : 0, coastal: null, outflow: 0, constant: b[0] };
  use.forEach((tm, i) => (coeffs[tm.key] = b[i + 1]));
  if (cfg.coastal != null) coeffs.coastal = coastalFixed ? cfg.coastal : coeffs.ocean;
  let ss = 0;
  let st = 0;
  const my = y.reduce((s, v) => s + v, 0) / y.length;
  X.forEach((x, r) => {
    const f = x.reduce((s, xi, i) => s + xi * b[i], 0);
    ss += (y[r] - f) ** 2;
    st += (y[r] - my) ** 2;
  });
  // Drivers that move together (storms bring low pressure and high river flow) cannot be
  // separated well: report pairs with |r| ≥ 0.6.
  const collinear = [];
  for (let i = 0; i < use.length; i++) {
    for (let j = i + 1; j < use.length; j++) {
      const r = correlation(X.map((x) => x[i + 1]), X.map((x) => x[j + 1]));
      if (Math.abs(r) >= 0.6) collinear.push({ a: use[i].key, b: use[j].key, r });
    }
  }
  return { ok: true, coeffs, r2: st > 0 ? 1 - ss / st : NaN, rmse: Math.sqrt(ss / y.length), n: y.length, dropped, collinear, coastalFixed };
}

/** Pearson correlation of two equal-length arrays. */
export function correlation(x, y) {
  const n = x.length;
  if (n < 2) return NaN;
  const mx = x.reduce((s, v) => s + v, 0) / n;
  const my = y.reduce((s, v) => s + v, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : NaN;
}

/** Root-mean-square of the unexplained part (a fit-quality measure for either mode). */
export function rms(arr) {
  let s = 0;
  let n = 0;
  for (const v of arr) {
    if (!Number.isFinite(v)) continue;
    s += v * v;
    n++;
  }
  return n ? Math.sqrt(s / n) : NaN;
}

function typicalStep(t) {
  if (t.length < 2) return 6 * MINUTE;
  const d = [];
  for (let i = 1; i < Math.min(t.length, 200); i++) d.push(t[i] - t[i - 1]);
  d.sort((a, b) => a - b);
  return d[d.length >> 1];
}

/**
 * Each high tide in [t0, t1] with the observed peak within ±2.5 h and the
 * mechanisms at the tide time. Peaks at the edge of the search window or next to a gap
 * in the record are not used (`gap: true`).
 * @param dec decompose() result
 * @param events high/low tide events ({t, v (published), kind, type})
 * @param obs observed series
 */
export function highTideBreakdown(dec, events, obs, t0, t1) {
  const search = 2.5 * HOUR;
  const gapLimit = Math.max(30 * MINUTE, 2.5 * typicalStep(obs.t));
  const rows = [];
  for (const e of events) {
    if (e.kind !== 'H' || e.t < t0 || e.t > t1) continue;
    const row = { t: e.t, type: e.type, predicted: e.v + dec.offset };
    const x = extremum(obs, e.t - search, e.t + search, 'max');
    const edge = !x || x.t - (e.t - search) <= 15 * MINUTE || e.t + search - x.t <= 15 * MINUTE;
    if (x && !edge) {
      const before = x.i > 0 ? x.t - obs.t[x.i - 1] : Infinity;
      const after = x.i < obs.length - 1 ? obs.t[x.i + 1] - x.t : Infinity;
      if (before > gapLimit || after > gapLimit) row.gap = true;
      else {
        row.observed = x.v;
        row.obsT = x.t;
        row.anomaly = x.v - row.predicted;
      }
    } else if (obs.length && obs.t[0] <= e.t && obs.t[obs.length - 1] >= e.t) row.gap = true;
    // Mechanisms at the tide time (nearest decomposed sample within 30 min). Where one has
    // no data, the remainder would hide it, so the row lists it as missing instead.
    const i = nearest(dec.t, e.t, 30 * MINUTE);
    const keys = dec.keys || ['pressure', 'ocean', 'outflow'];
    for (const k of ['pressure', 'ocean', 'coastal', 'outflow']) row[k] = i >= 0 && dec[k] ? dec[k][i] : NaN;
    row.missing = keys.filter((k) => !Number.isFinite(row[k]));
    if (Number.isFinite(row.anomaly) && !row.missing.length) {
      const sum = keys.reduce((acc, k) => acc + row[k], 0);
      row.explained = sum;
      row.unexplained = row.anomaly - sum;
      row.reconstructed = row.predicted + sum;
    }
    rows.push(row);
  }
  return rows;
}

function nearest(t, x, maxDist) {
  if (!t.length) return -1;
  const i = lowerBound(t, x);
  let best = -1;
  for (const j of [i - 1, i]) if (j >= 0 && j < t.length && Math.abs(t[j] - x) <= maxDist && (best < 0 || Math.abs(t[j] - x) < Math.abs(t[best] - x))) best = j;
  return best;
}

const fmt = (v) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2);

/**
 * "ocean +0.71, pressure +0.06, outflow +0.00, unexplained +0.15 ft" for a high-tide row, the
 * values at a time, or a set of window means.
 * @param list mechanismList(cfg) (or a site configuration); mechanisms without a value are left out
 */
export function mechanismParts(row, list = MECHANISMS) {
  const ms = Array.isArray(list) ? list : mechanismList(list);
  const parts = [];
  for (const m of ms) if (Number.isFinite(row[m.key])) parts.push(`${m.word} ${fmt(row[m.key])}`);
  return parts.length ? parts.join(', ') + ' ft' : '';
}

/**
 * The split at the decomposed sample nearest t (within maxDist), or null: observed, predicted,
 * anomaly, each mechanism, and (when nothing is missing) explained and unexplained.
 */
export function valuesAt(dec, t, maxDist = 30 * MINUTE) {
  const i = nearest(dec.t, t, maxDist);
  if (i < 0) return null;
  const out = { t: dec.t[i], observed: dec.observed[i], predicted: dec.predicted[i], anomaly: dec.anomaly[i] };
  for (const k of dec.keys) out[k] = dec[k][i];
  out.missing = dec.keys.filter((k) => !Number.isFinite(out[k]));
  if (!out.missing.length) {
    out.explained = dec.explained[i];
    out.unexplained = dec.unexplained[i];
  }
  return out;
}

/**
 * Window means of the anomaly and each mechanism, over the samples where the split is complete
 * (NaN for a mechanism that does not apply at the site).
 */
export function windowMeans(dec) {
  const keys = ['anomaly', 'coastal', 'ocean', 'pressure', 'outflow', 'unexplained'];
  const sum = Object.fromEntries(keys.map((k) => [k, 0]));
  const count = Object.fromEntries(keys.map((k) => [k, 0]));
  let n = 0;
  for (let i = 0; i < dec.t.length; i++) {
    if (!Number.isFinite(dec.unexplained[i])) continue;
    n++;
    for (const k of keys) {
      if (dec[k] && Number.isFinite(dec[k][i])) {
        sum[k] += dec[k][i];
        count[k]++;
      }
    }
  }
  if (!n) return null;
  const out = Object.fromEntries(keys.map((k) => [k, count[k] ? sum[k] / count[k] : NaN]));
  let ss = 0;
  for (let i = 0; i < dec.t.length; i++) if (Number.isFinite(dec.unexplained[i])) ss += (dec.unexplained[i] - out.unexplained) ** 2;
  out.unexplainedSd = Math.sqrt(ss / n);
  out.n = n;
  return out;
}

/**
 * The mechanisms that contribute most to the anomaly in a split row (from valuesAt or
 * highTideBreakdown): each one's share of the summed sizes of all of them, unexplained
 * included, largest first. The first is always listed; later ones only with at least minShare.
 * Empty when the split is incomplete.
 * @returns {{key: string, name: string, value: number, share: number}[]}
 */
export function topContributions(row, list = MECHANISMS, { max = 2, minShare = 0.2 } = {}) {
  if (!row || !Number.isFinite(row.unexplained)) return [];
  const ms = Array.isArray(list) ? list : mechanismList(list);
  const parts = ms.filter((m) => Number.isFinite(row[m.key])).map((m) => ({ key: m.key, name: m.label.split(' (')[0], value: row[m.key] }));
  const total = parts.reduce((s, p) => s + Math.abs(p.value), 0);
  if (!(total > 0)) return [];
  for (const p of parts) p.share = Math.abs(p.value) / total;
  parts.sort((a, b) => b.share - a.share);
  return parts.filter((p, i) => i === 0 || (i < max && p.share >= minShare));
}
