// Links to the agencies' own pages and raw data, so the values the app shows can be checked.
// Dates are Pacific clock time (America/Los_Angeles), as on the CDEC and NOAA pages.

import { CDEC_BASE_URL, NOAA_API_URL, NOAA_APPLICATION } from './config.js';
import { wallString, addDaysToDateString, HOUR } from './time.js';

const LA = 'America/Los_Angeles';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-12-08 12:00" in Pacific clock time. */
const pacific = (t) => wallString(t, LA).slice(0, 16);
/** "20261208" (Pacific date). */
const ymd = (t) => pacific(t).slice(0, 10).replace(/-/g, '');

/** CDEC's `d=` value: "08-Dec-2026+12:00" (Pacific clock time; `+` is a space). */
export function cdecDateParam(t) {
  const w = pacific(t);
  return `${w.slice(8, 10)}-${MONTHS[Number(w.slice(5, 7)) - 1]}-${w.slice(0, 4)}+${w.slice(11, 16)}`;
}

/** CDEC station page with every sensor as a table, for the period [t0, t1]. */
export function cdecQueryUrl(station, t0, t1) {
  const s = encodeURIComponent(station);
  if (!Number.isFinite(t0) || !Number.isFinite(t1)) return `https://cdec.water.ca.gov/dynamicapp/QueryF?s=${s}`;
  const hours = Math.max(1, Math.ceil((t1 - t0) / HOUR));
  return `https://cdec.water.ca.gov/dynamicapp/QueryF?s=${s}&d=${cdecDateParam(t1)}&span=${hours}hours`;
}

/** CDEC station information (location, sensors, operator). */
export function cdecStationUrl(station) {
  return `https://cdec.water.ca.gov/dynamicapp/staMeta?station_id=${encodeURIComponent(station)}`;
}

/** The CSV request the app itself makes (Pacific dates; End is inclusive at 00:00). */
export function cdecCsvUrl({ station, sensor, dur }, t0, t1) {
  const start = pacific(t0).slice(0, 10);
  const end = addDaysToDateString(pacific(t1).slice(0, 10), 1);
  const q = new URLSearchParams({ Stations: station, SensorNums: String(sensor), dur_code: dur, Start: start, End: end });
  return `${CDEC_BASE_URL}CSVDataServlet?${q}`;
}

export function noaaStationUrl(id) {
  return `https://tidesandcurrents.noaa.gov/stationhome.html?id=${encodeURIComponent(id)}`;
}

export function noaaDatumsUrl(id) {
  return `https://tidesandcurrents.noaa.gov/datums.html?id=${encodeURIComponent(id)}`;
}

/** NOAA's tide-prediction page (daily high/low table and chart) for the dates of [t0, t1]. */
export function noaaPredictionsPageUrl(id, datum, t0, t1) {
  const q = new URLSearchParams({ id, units: 'standard' });
  if (Number.isFinite(t0) && Number.isFinite(t1)) {
    q.set('bdate', ymd(t0));
    q.set('edate', ymd(t1));
  }
  q.set('timezone', 'LST/LDT');
  q.set('clock', '12hour');
  q.set('datum', datum);
  q.set('interval', 'hilo');
  q.set('action', 'dailychart');
  return `https://tidesandcurrents.noaa.gov/noaatidepredictions.html?${q.toString().replace(/%2F/g, '/')}`;
}

/** NOAA's observed water-level page (6-minute data with predictions) for the dates of [t0, t1]. */
export function noaaWaterLevelsPageUrl(id, datum, t0, t1) {
  const q = new URLSearchParams({ id, units: 'standard' });
  if (Number.isFinite(t0) && Number.isFinite(t1)) {
    q.set('bdate', ymd(t0));
    q.set('edate', ymd(t1));
  }
  q.set('timezone', 'LST/LDT');
  q.set('datum', datum);
  q.set('interval', '6');
  q.set('action', '');
  return `https://tidesandcurrents.noaa.gov/waterlevels.html?${q.toString().replace(/%2F/g, '/')}`;
}

/**
 * The NOAA API request for [t0, t1] as CSV in Pacific local time: the same values the app
 * uses (it asks for UTC and converts).
 * @param {string} product predictions | water_level | air_pressure | air_temperature | wind
 * @param {object} [extra] e.g. { datum: 'MLLW', interval: '6' }
 */
export function noaaApiCsvUrl(product, station, t0, t1, extra = {}) {
  const q = new URLSearchParams({
    product,
    application: NOAA_APPLICATION,
    station,
    begin_date: `${ymd(t0)} ${pacific(t0).slice(11)}`,
    end_date: `${ymd(t1)} ${pacific(t1).slice(11)}`,
    time_zone: 'lst_ldt',
    units: 'english',
    format: 'csv',
    ...extra,
  });
  return `${NOAA_API_URL}?${q}`;
}
