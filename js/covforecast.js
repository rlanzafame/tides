// Forecasts for the Home tab's covariates other than the barometer (page-free):
//  - wind: Open-Meteo hourly 10 m wind speed at a point, in the units of the observations;
//  - Delta outflow: the Forecasting tab's outlook (latest DTO + change in CNRFC's forecast
//    flows at Freeport and Vernalis, see outflowOutlook in forecast.js).
// The loaders here repeat the minimal fetch of forecastpage.js so the Home tab does not depend
// on that page's internals.

import { HOUR, zonedToEpoch } from './time.js';
import { makeSeries } from './tides.js';
import { fetchJson } from './data/net.js';
import { dailyMeans, firstSpanMean, outflowOutlook, parseNwps, dateOfDayNumber } from './forecast.js';

const OPEN_METEO = 'https://api.open-meteo.com/v1/forecast';
const NWPS = 'https://api.water.noaa.gov/nwps/v1/gauges/';
const PT = 'America/Los_Angeles'; // CDEC dates are Pacific calendar dates
/** The CNRFC inflow points the outlook uses (as on the Forecasting tab). */
export const INFLOW_POINTS = [
  { lid: 'FPOC1', name: 'Sacramento River at Freeport' },
  { lid: 'VNSC1', name: 'San Joaquin River at Vernalis' },
];
const OM_UNITS = { mph: 'mph', kn: 'kn', 'km/h': 'kmh', 'm/s': 'ms' };

/** Open-Meteo forecast URL for hourly wind speed at a point, in `units` (mph, kn, km/h, m/s). */
export function windForecastUrl(lat, lon, units = 'mph') {
  return `${OPEN_METEO}?latitude=${lat}&longitude=${lon}&hourly=wind_speed_10m&wind_speed_unit=${OM_UNITS[units] || 'mph'}&past_days=1&forecast_days=7&timezone=GMT`;
}

/** Open-Meteo hourly wind speed → series. */
export function parseWindForecast(j) {
  const h = (j && j.hourly) || {};
  const rows = [];
  (h.time || []).forEach((s, i) => {
    const v = h.wind_speed_10m && h.wind_speed_10m[i];
    if (typeof v === 'number') rows.push([Date.parse(s + 'Z'), v]);
  });
  return makeSeries(rows);
}

/**
 * The forecast from the latest observation on: rows of `fc` after obs's last time, starting
 * with the last observed point so the two lines join. Empty when either is empty.
 */
export function joinAtLastObs(obs, fc) {
  if (!obs || !obs.length || !fc || !fc.length) return makeSeries([]);
  const t0 = obs.t[obs.length - 1];
  const rows = [[t0, obs.v[obs.length - 1]]];
  for (let i = 0; i < fc.length; i++) if (fc.t[i] > t0 && Number.isFinite(fc.v[i])) rows.push([fc.t[i], fc.v[i]]);
  return makeSeries(rows.length > 1 ? rows : []);
}

/** One CNRFC point's forecast flow as an outlook inflow: {daily, base}. */
export function inflowFromNwps(json) {
  const fc = parseNwps(json).forecast.flow;
  return { daily: dailyMeans(makeSeries(fc), PT, 6), base: firstSpanMean(fc) };
}

/**
 * Delta outflow forecast as a step series (one value per Pacific day, at local midnight, plus a
 * point at the end of the last day). `obs`: the observed daily DTO series (values at the start
 * of each day, as loaded by the Home tab); `inflows`: the two outlook inflows; `days`: days
 * ahead of the latest DTO. Starts with the latest DTO point so it joins the observations.
 */
export function outflowForecastSeries(obs, inflows, days = 7) {
  if (!obs || !obs.length || !inflows || inflows.length !== 2) return makeSeries([]);
  const dto = dailyMeans(obs, PT);
  const ref = dto.dn[dto.dn.length - 1];
  const dns = [];
  for (let d = ref + 1; d <= ref + days; d++) dns.push(d);
  const midnight = (dn) => {
    const [y, m, d] = dateOfDayNumber(dn).split('-').map(Number);
    return zonedToEpoch(y, m, d, 0, 0, PT);
  };
  const rows = [[obs.t[obs.length - 1], obs.v[obs.length - 1]]];
  let lastDn = NaN;
  for (const o of outflowOutlook(dto, inflows, dns)) {
    if (!Number.isFinite(o.q)) break;
    rows.push([midnight(o.dn), o.q]);
    lastDn = o.dn;
  }
  if (!Number.isFinite(lastDn)) return makeSeries([]);
  rows.push([midnight(lastDn + 1) - HOUR / 60, rows[rows.length - 1][1]]);
  return makeSeries(rows);
}

/** Load the wind forecast at a point; the observations' units. */
export async function loadWindForecast(lat, lon, units) {
  const j = await fetchJson(windForecastUrl(lat, lon, units), { label: 'Open-Meteo wind forecast' });
  return parseWindForecast(j);
}

/** Load the two CNRFC inflow forecasts for the outflow outlook. */
export async function loadOutflowInflows() {
  return Promise.all(INFLOW_POINTS.map((p) => fetchJson(`${NWPS}${p.lid}/stageflow`, { label: `CNRFC forecast ${p.lid} ${p.name}` }).then(inflowFromNwps)));
}
