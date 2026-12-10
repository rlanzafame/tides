// NOAA CO-OPS Data API (tide predictions, meteorology, water levels). CORS-enabled.
// All requests use time_zone=gmt; the app converts for display.

import { NOAA_API_URL, NOAA_APPLICATION } from '../config.js';
import { utcDayCompact, fmtShortDate, DAY } from '../time.js';
import { fetchText, FetchError } from './net.js';
import { startTask } from '../status.js';
import { DayCache } from './cache.js';

const LABEL_TZ = 'America/Los_Angeles';

export function noaaUrl(params) {
  const q = new URLSearchParams({ application: NOAA_APPLICATION, time_zone: 'gmt', units: 'english', format: 'json', ...params });
  return `${NOAA_API_URL}?${q.toString()}`;
}

/** "2026-12-08 00:06" (GMT) -> epoch ms */
export function parseNoaaTime(s) {
  return Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13), +s.slice(14, 16));
}

/**
 * @param {object} params API query parameters
 * @param {string} label status-box label
 * @param {object} [opt]
 * @param {string} [opt.expectNoData] when "no data" is an expected answer, finish the
 *   status entry quietly with this detail instead of a warning
 */
async function noaaRequest(params, label, opt = {}) {
  const task = startTask(label);
  try {
    const text = await fetchText(noaaUrl(params), { task, timeoutMs: 30000 });
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new FetchError('response was not JSON', { kind: 'format' });
    }
    if (json && json.error) {
      const msg = String(json.error.message || 'NOAA error').trim();
      throw new FetchError(msg, { kind: /no .*data was found/i.test(msg) ? 'nodata' : 'format' });
    }
    const n = (json.predictions || json.data || []).length;
    task.done(`${n} values`);
    return json;
  } catch (e) {
    if (e.kind === 'nodata' && opt.expectNoData) task.done(opt.expectNoData);
    else if (e.kind === 'nodata') task.warn('no data for this period');
    else task.fail(e.message);
    throw e;
  }
}

const span = (d0, d1) => `${fmtShortDate(d0 * DAY + 12 * 3600e3, LABEL_TZ)}–${fmtShortDate(d1 * DAY + 12 * 3600e3, LABEL_TZ)}`;
const num = (x) => (x === '' || x == null ? NaN : Number(x));

const caches = new Map();
function cache(key, opts) {
  let c = caches.get(key);
  if (!c) {
    c = new DayCache(opts);
    caches.set(key, c);
  }
  return c;
}

/** 6-minute tide predictions. */
export function predictionCache(station, datum) {
  return cache(`pred|${station}|${datum}`, {
    maxSpanDays: 31,
    fetchSpan: async (d0, d1) => {
      const json = await noaaRequest(
        { product: 'predictions', interval: '6', station, datum, begin_date: utcDayCompact(d0), end_date: utcDayCompact(d1) },
        `NOAA ${station} tide predictions · ${span(d0, d1)}`,
        // Subordinate stations publish only highs and lows; that is not a fault.
        { expectNoData: 'not published for this station; using highs and lows' },
      );
      return { rows: (json.predictions || []).map((p) => [parseNoaaTime(p.t), num(p.v)]) };
    },
  });
}

/** Predicted high and low waters: rows [t, v, 'H'|'L']. */
export function hiloCache(station, datum) {
  return cache(`hilo|${station}|${datum}`, {
    maxSpanDays: 90,
    fetchSpan: async (d0, d1) => {
      const json = await noaaRequest(
        { product: 'predictions', interval: 'hilo', station, datum, begin_date: utcDayCompact(d0), end_date: utcDayCompact(d1) },
        `NOAA ${station} high/low predictions · ${span(d0, d1)}`,
      );
      return { rows: (json.predictions || []).map((p) => [parseNoaaTime(p.t), num(p.v), p.type === 'H' ? 'H' : 'L']) };
    },
  });
}

/**
 * Observations: 'air_pressure' | 'air_temperature' | 'water_level' (with datum) | 'wind'.
 * Missing data = empty.
 */
export function observationCache(product, station, datum = null) {
  return cache(`obs|${product}|${station}|${datum}`, {
    maxSpanDays: 30,
    refreshMs: 6 * 60e3,
    fetchSpan: async (d0, d1) => {
      const params = { product, station, begin_date: utcDayCompact(d0), end_date: utcDayCompact(d1) };
      if (datum) params.datum = datum;
      const what = { air_pressure: 'pressure', air_temperature: 'air temperature', water_level: 'water level', wind: 'wind' }[product] || product;
      try {
        const json = await noaaRequest(params, `NOAA ${station} ${what} · ${span(d0, d1)}`);
        const data = json.data || [];
        if (product === 'wind') return { rows: data.map((x) => [parseNoaaTime(x.t), num(x.s), num(x.d), num(x.g)]) };
        return { rows: data.map((x) => [parseNoaaTime(x.t), num(x.v)]) };
      } catch (e) {
        if (e.kind === 'nodata') return { rows: [], complete: true };
        throw e;
      }
    },
  });
}

const hiloOnlyStations = new Set();

/**
 * Predictions for [t0, t1]: the 6-minute curve (or null for stations that publish
 * only highs and lows) and the high/low events.
 */
export async function getPredictions({ station, datum, hiloOnly = false }, t0, t1) {
  const key = station + '|' + datum;
  if (hiloOnly) hiloOnlyStations.add(key);
  const [hilo, curve] = await Promise.all([
    hiloCache(station, datum).rows(t0 - DAY, t1 + DAY),
    hiloOnlyStations.has(key) ? Promise.resolve(null) : predictionCache(station, datum).rows(t0, t1),
  ]);
  if (curve && !curve.rows.length && curve.error && curve.error.kind === 'nodata') hiloOnlyStations.add(key);
  return {
    eventRows: hilo.rows,
    curveRows: curve && curve.rows.length ? curve.rows : null,
    hiloOnly: hiloOnlyStations.has(key),
    error: hilo.error || (curve && !hiloOnlyStations.has(key) ? curve.error : null),
  };
}

export function invalidateRecentNoaa() {
  for (const [k, c] of caches) if (k.startsWith('obs|')) c.invalidateRecent();
}
