// Calculations for the Home tab, kept free of the page so they can be tested: the window
// around the time of interest, the forecast pressure, the anomaly series and the values at a
// moment. The page itself is js/homepage.js.

import { DAY, HOUR, MINUTE, zonedToEpoch, localDateString, addDaysToDateString } from './time.js';
import { interp, makeSeries } from './tides.js';

/** The plot shows 1 day before the time of interest and 2 days after it. */
export const HOME_BEFORE = DAY;
export const HOME_AFTER = 2 * DAY;

/** Noon of a calendar date ("2026-12-20") in a time zone. */
export function noonOf(dateString, tz) {
  const [y, m, d] = dateString.split('-').map(Number);
  return zonedToEpoch(y, m, d, 12, 0, tz);
}

/**
 * The forecast pressure: the mean of the models at each hour where any has a value (Open-Meteo
 * point data { times, series: { model: [mb|null] } }), as a series. Null without data.
 */
export function meanPressure(point, models) {
  if (!point || point.error || !point.times) return null;
  const rows = [];
  point.times.forEach((t, i) => {
    let s = 0;
    let n = 0;
    for (const m of models) {
      const v = point.series[m] && point.series[m][i];
      if (typeof v === 'number' && Number.isFinite(v)) {
        s += v;
        n++;
      }
    }
    if (n) rows.push([t, s / n]);
  });
  return rows.length ? makeSeries(rows) : null;
}

/** NWS station observations (GeoJSON) as a sea-level pressure series in mb. */
export function nwsPressure(json) {
  const rows = [];
  for (const f of (json && json.features) || []) {
    const p = f.properties || {};
    const t = Date.parse(p.timestamp);
    const slp = p.seaLevelPressure && p.seaLevelPressure.value;
    if (Number.isFinite(t) && typeof slp === 'number' && slp > 80000) rows.push([t, slp / 100]);
  }
  rows.sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const r of rows) if (!out.length || r[0] > out[out.length - 1][0]) out.push(r);
  return makeSeries(out);
}

/** series minus the tide-only curve at each time (NaN where there is no tide-only level). */
export function minusTide(series, tide, maxGap = 30 * MINUTE) {
  if (!series || !series.length) return makeSeries([]);
  const rows = [];
  for (let i = 0; i < series.length; i++) {
    const p = interp(tide, series.t[i], maxGap);
    if (Number.isFinite(p)) rows.push([series.t[i], series.v[i] - p]);
  }
  return makeSeries(rows);
}

/**
 * The values shown in the readout at time t: the observed water level when there is a reading
 * within 20 minutes, otherwise the forecast; the tide only; the anomaly (observed or forecast
 * minus tide only); and the pressure, observed within 3 hours or else forecast.
 */
export function readoutAt(t, d) {
  // Between two samples: interpolated; just past the first or last one: that sample.
  const near = (s, gap) => {
    if (!s || !s.length) return NaN;
    const v = interp(s, t, gap);
    if (Number.isFinite(v)) return v;
    const n = s.length - 1;
    if (t >= s.t[n] && t - s.t[n] <= gap) return s.v[n];
    if (t <= s.t[0] && s.t[0] - t <= gap) return s.v[0];
    return NaN;
  };
  const obs = near(d.obs, 20 * MINUTE);
  const fc = Number.isFinite(obs) ? NaN : near(d.fc, 90 * MINUTE);
  const tide = near(d.tide, 30 * MINUTE);
  const level = Number.isFinite(obs) ? obs : fc;
  const pObs = near(d.pObs, 3 * HOUR); // hourly, with gaps where a report has no sea-level pressure
  const pFc = Number.isFinite(pObs) ? NaN : near(d.pFc, 3 * HOUR);
  return {
    t,
    level,
    levelKind: Number.isFinite(obs) ? 'observed' : Number.isFinite(fc) ? 'forecast' : null,
    tide,
    anomaly: level - tide,
    pressure: Number.isFinite(pObs) ? pObs : pFc,
    pressureKind: Number.isFinite(pObs) ? 'observed' : Number.isFinite(pFc) ? 'forecast' : null,
  };
}

/** Midnights (epoch ms) of the calendar days that overlap [t0, t1] in a time zone. */
export function midnights(t0, t1, tz) {
  const out = [];
  for (let ds = localDateString(t0, tz); out.length < 12; ds = addDaysToDateString(ds, 1)) {
    const [y, m, d] = ds.split('-').map(Number);
    const t = zonedToEpoch(y, m, d, 0, 0, tz);
    if (t > t1) break;
    out.push(t);
  }
  return out;
}
