// Maps site / covariate definitions onto the CDEC and NOAA caches and returns series.

import { cdecCache } from './cdec.js';
import { getPredictions, observationCache, predictionCache } from './noaa.js';
import { makeSeries, classifyEvents, curveFromEvents, eventsFromSeries, mapSeries, interp, emptySeries } from '../tides.js';
import { DAY, HOUR, MINUTE } from '../time.js';

/**
 * Observed series for [t0, t1] from the site's observed source: a CDEC sensor, NOAA water
 * level, or nothing (sites with predictions only).
 */
export async function loadObserved(site, t0, t1) {
  const o = site.obs;
  if (!o) return { series: emptySeries(), error: null, complete: true };
  if (o.source === 'noaa') {
    const r = await observationCache('water_level', o.station, o.datum).rows(t0, t1);
    return { series: makeSeries(r.rows), error: r.error, complete: r.complete };
  }
  const r = await cdecCache({ station: o.station, sensor: o.sensor, dur: o.dur, timeZone: o.timeZone, label: o.label }).rows(t0, t1);
  return { series: makeSeries(r.rows), error: r.error, complete: r.complete };
}

/** Latest available observation (looks back up to two weeks); NaN without a source. */
export async function latestObserved(site, now = Date.now()) {
  if (!site.obs) return { t: NaN, v: NaN, error: null };
  for (const back of [3 * DAY, 14 * DAY]) {
    const r = await loadObserved(site, now - back, now + 2 * HOUR);
    if (r.series.length) {
      const i = r.series.length - 1;
      return { t: r.series.t[i], v: r.series.v[i], error: r.error };
    }
    if (r.error && r.error.kind === 'noroute') return { t: NaN, v: NaN, error: r.error };
  }
  return { t: NaN, v: NaN, error: null };
}

/** Predicted curve and classified high/low events for [t0, t1]. */
export async function loadPredicted(site, t0, t1) {
  const p = await getPredictions(site.noaa, t0, t1);
  let events = p.eventRows.map((r) => ({ t: r[0], v: r[1], kind: r[2] }));
  const curve = p.curveRows ? makeSeries(p.curveRows) : curveFromEvents(events, t0, t1);
  if (!events.length && curve.length) events = eventsFromSeries(curve);
  return { curve, events: classifyEvents(events), hiloOnly: !p.curveRows && events.length > 0, error: p.error };
}

async function loadOne(def, t0, t1) {
  const pad = def.step ? 3 * DAY : 0;
  switch (def.kind) {
    case 'noaa-met': {
      const r = await observationCache(def.product, def.station).rows(t0, t1);
      return { series: makeSeries(r.rows), error: r.error };
    }
    case 'noaa-wind': {
      const r = await observationCache('wind', def.station).rows(t0, t1);
      return { series: makeSeries(r.rows, 1), dir: makeSeries(r.rows, 2), error: r.error };
    }
    case 'noaa-surge': {
      const [obs, pred] = await Promise.all([
        observationCache('water_level', def.station, def.datum).rows(t0, t1),
        predictionCache(def.station, def.datum).rows(t0 - HOUR, t1 + HOUR),
      ]);
      const o = makeSeries(obs.rows);
      const p = makeSeries(pred.rows);
      return { series: mapSeries(o, (t, v) => v - interp(p, t, 30 * MINUTE)), error: obs.error || pred.error };
    }
    case 'gauge-anomaly':
      // Derived in analysis.js from the observed and predicted series already loaded.
      return { series: emptySeries(), error: null };
    case 'cdec': {
      const r = await cdecCache({ station: def.station, sensor: def.sensor, dur: def.dur, label: def.label }).rows(t0 - pad, t1);
      return { series: makeSeries(r.rows), error: r.error };
    }
    case 'cdec-wind': {
      const [sp, dr] = await Promise.all([
        cdecCache({ station: def.station, sensor: def.speedSensor, dur: def.dur, label: 'wind speed' }).rows(t0, t1),
        cdecCache({ station: def.station, sensor: def.dirSensor, dur: def.dur, label: 'wind direction' }).rows(t0, t1),
      ]);
      return { series: makeSeries(sp.rows), dir: makeSeries(dr.rows), error: sp.error || dr.error };
    }
    default:
      return { series: emptySeries(), error: new Error('unknown covariate kind ' + def.kind) };
  }
}

/**
 * Covariate series for [t0, t1]. When the source has no data for the period (or cannot
 * be reached, e.g. CDEC from a static page) and the definition names a fallback, the
 * fallback is used and returned as `def` (with `fallbackNote` saying why), so labels name
 * the source actually shown.
 * @returns {{series, dir?, error, def?}}
 */
export async function loadCovariate(def, t0, t1) {
  const r = await loadOne(def, t0, t1);
  if (!def.fallback || (r.series && r.series.length)) return r;
  const f = await loadOne(def.fallback, t0, t1);
  if (!f.series || !f.series.length) return r;
  return { ...f, def: { ...def.fallback, fallbackNote: `${def.source} has no data for this period` } };
}
