// California Data Exchange Center (CDEC) observations.
//
// CDEC sends no CORS headers, so the browser can only read it through:
//   1. the local server (node server.mjs / python serve.py) at api/cdec/…,
//   2. a CORS proxy (Settings, or CDEC_PROXY_TEMPLATE in config.js),
//   3. snapshot files published with the site by the GitHub Action (data/…),
//   4. free public proxies (opt-in; unreliable).

import { CDEC_BASE_URL, CDEC_PROXY_TEMPLATE, PUBLIC_CORS_PROXIES, cdecSeriesKey } from '../config.js';
import { DAY, HOUR, localDateString, addDaysToDateString, zonedToEpoch, fmtShortDate } from '../time.js';
import { fetchText, FetchError } from './net.js';
import { startTask } from '../status.js';
import { DayCache } from './cache.js';

export const cdecEnv = {
  localProxy: false,
  directBlocked: false,
  proxyTemplate: CDEC_PROXY_TEMPLATE,
  usePublicProxies: false,
  deadProxies: new Set(),
  manifest: null,
};

/** Detect the local proxy server and snapshot manifest. */
export async function detectEnvironment() {
  if (location.protocol === 'http:' || location.protocol === 'https:') {
    try {
      const r = await fetch('api/health', { cache: 'no-store' });
      if (r.ok) {
        const j = await r.json();
        cdecEnv.localProxy = !!(j && j.cdecProxy);
      }
    } catch {
      /* not served by the local server */
    }
    if (!cdecEnv.localProxy) {
      try {
        const r = await fetch('data/manifest.json', { cache: 'no-store' });
        if (r.ok) cdecEnv.manifest = await r.json();
      } catch {
        /* no snapshot */
      }
    }
  }
  return cdecEnv;
}

export function cdecUrl({ stations, sensors, dur, start, end }) {
  return `${CDEC_BASE_URL}CSVDataServlet?Stations=${encodeURIComponent(stations)}&SensorNums=${encodeURIComponent(sensors)}&dur_code=${encodeURIComponent(dur)}&Start=${start}&End=${end}`;
}

function applyTemplate(tpl, target) {
  if (tpl.includes('{url}')) return tpl.replace('{url}', encodeURIComponent(target));
  if (tpl.includes('{rawurl}')) return tpl.replace('{rawurl}', target);
  return tpl + encodeURIComponent(target);
}

const looksLikeCdecCsv = (text) => /^\s*STATION_ID,/.test(text);

/** Whether there is any live route to CDEC in this environment. */
export function cdecLiveRoute() {
  if (cdecEnv.localProxy) return 'local';
  if (cdecEnv.proxyTemplate) return 'proxy';
  if (!cdecEnv.directBlocked) return 'direct';
  if (cdecEnv.usePublicProxies && PUBLIC_CORS_PROXIES.some((p) => !cdecEnv.deadProxies.has(p))) return 'public';
  return null;
}

/** Fetch a CDEC CSV query, trying each available route in turn. */
export async function fetchCdecCsv(query, label) {
  const target = cdecUrl(query);
  const qs = target.slice(target.indexOf('?') + 1);
  const attempts = [];
  if (cdecEnv.localProxy) attempts.push({ via: 'local server', url: 'api/cdec/CSVDataServlet?' + qs, timeoutMs: 60000 });
  else {
    if (cdecEnv.proxyTemplate) attempts.push({ via: 'proxy', url: applyTemplate(cdecEnv.proxyTemplate, target), timeoutMs: 45000 });
    if (!cdecEnv.directBlocked) attempts.push({ via: 'direct', url: target, direct: true, timeoutMs: 20000 });
    if (cdecEnv.usePublicProxies) {
      for (const p of PUBLIC_CORS_PROXIES) {
        if (!cdecEnv.deadProxies.has(p)) attempts.push({ via: 'public proxy', url: applyTemplate(p, target), proxy: p, timeoutMs: 12000 });
      }
    }
  }
  if (!attempts.length) throw new FetchError('no route to CDEC from this page', { kind: 'noroute' });
  // On a static host with a published snapshot, the browser blocking CDEC (no CORS) is the
  // expected outcome: probe the direct route once without a status entry, and let the
  // caller fall back to the snapshot quietly.
  if (cdecEnv.manifest && attempts.length === 1 && attempts[0].direct) {
    try {
      const text = await fetchText(attempts[0].url, { quiet: true, timeoutMs: attempts[0].timeoutMs });
      if (looksLikeCdecCsv(text)) return text;
    } catch (e) {
      if (e.kind === 'network') cdecEnv.directBlocked = true;
    }
    throw new FetchError('no route to CDEC from this page', { kind: 'noroute' });
  }
  const task = startTask(label);
  const reasons = [];
  for (const a of attempts) {
    task.update(`via ${a.via}…`);
    try {
      const text = await fetchText(a.url, { task, timeoutMs: a.timeoutMs });
      if (!looksLikeCdecCsv(text)) throw new FetchError('unexpected response', { kind: 'format' });
      task.done(`via ${a.via}`);
      return text;
    } catch (e) {
      reasons.push(`${a.via}: ${e.message}`);
      if (a.direct && e.kind === 'network') cdecEnv.directBlocked = true;
      if (a.proxy) cdecEnv.deadProxies.add(a.proxy);
    }
  }
  const direct = attempts.length === 1 && attempts[0].direct;
  task.fail(direct ? 'blocked by the browser (CDEC has no CORS); see Settings' : 'not reachable');
  throw new FetchError(reasons.join('; '), { kind: 'network' });
}

/**
 * Parse CDEC CSV ("STATION_ID,DURATION,SENSOR_NUMBER,SENSOR_TYPE,DATE TIME,OBS DATE,VALUE,DATA_FLAG,UNITS").
 * Missing values ("---", -9999) are skipped. Times are wall-clock in zone tz.
 * @returns {Array<[number, number, number]>} rows of [epoch ms, value, sensor number]
 */
export function parseCdecCsv(text, tz) {
  const lines = text.split(/\r?\n/);
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const p = line.split(',');
    if (p.length < 7) continue;
    const m = /^(\d{4})(\d{2})(\d{2}) (\d{2})(\d{2})$/.exec(p[4].trim());
    if (!m) continue;
    const s = p[6].trim();
    if (!s || s === '---') continue;
    const v = Number(s);
    if (!Number.isFinite(v) || v <= -9998) continue;
    rows.push([zonedToEpoch(+m[1], +m[2], +m[3], +m[4], +m[5], tz), v, +p[2]]);
  }
  return rows;
}

const snapshots = new Map();

/** Snapshot rows published with the site (GitHub Action), or null. */
function loadSnapshot(key, tz) {
  const m = cdecEnv.manifest;
  const item = m && m.items && m.items[key];
  if (!item) return Promise.resolve(null);
  if (!snapshots.has(key)) {
    // A series CDEC did not deliver at the last build is kept from an earlier one, with its own time.
    const generated = Date.parse(item.generated || m.generated);
    const p = fetchText(`data/${item.file}?v=${encodeURIComponent(item.generated || m.generated)}`, { label: `CDEC snapshot ${key.replace(/_/g, ' ')}` })
      .then((text) => {
        if (!looksLikeCdecCsv(text)) return null;
        return {
          rows: parseCdecCsv(text, tz),
          start: Date.parse(item.start),
          completeUntil: generated - 2 * HOUR,
          generated,
        };
      })
      .catch(() => null);
    snapshots.set(key, p);
  }
  return snapshots.get(key);
}

/**
 * The published snapshot, or null: when it was made, how many series are older because CDEC
 * could not be reached then (kept from an earlier build) and the oldest of those; with `series`,
 * also when that series was downloaded (`seriesGenerated`, absent if it is not in the snapshot).
 */
export function snapshotInfo(series) {
  const m = cdecEnv.manifest;
  if (!m) return null;
  const generated = Date.parse(m.generated);
  const older = Object.values(m.items || {})
    .map((i) => Date.parse(i.generated || m.generated))
    .filter((t) => t < generated);
  const info = { generated, older: older.length, oldest: older.length ? Math.min(...older) : generated };
  const item = series && m.items && m.items[cdecSeriesKey(series)];
  if (item) info.seriesGenerated = Date.parse(item.generated || m.generated);
  return info;
}

const caches = new Map();

/**
 * Day cache for one CDEC series.
 * @param {{station:string, sensor:number, dur:string, timeZone?:string, label?:string}} series
 */
export function cdecCache(series) {
  const key = cdecSeriesKey(series);
  let c = caches.get(key);
  if (c) return c;
  const tz = series.timeZone || 'America/Los_Angeles';
  c = new DayCache({
    refreshMs: 5 * 60e3,
    maxSpanDays: series.dur === 'D' ? 370 : 62,
    fetchSpan: async (d0, d1) => {
      const t0 = d0 * DAY;
      const t1 = (d1 + 1) * DAY;
      const query = {
        stations: series.station,
        sensors: series.sensor,
        dur: series.dur,
        start: localDateString(t0, tz),
        end: addDaysToDateString(localDateString(t1, tz), 1),
      };
      const label = `CDEC ${series.station} ${series.label || 'sensor ' + series.sensor} · ${fmtShortDate(t0, tz)}–${fmtShortDate(t1 - 1, tz)}`;
      const live = cdecEnv.localProxy || cdecEnv.proxyTemplate;
      if (!live && cdecEnv.manifest) {
        const snap = await loadSnapshot(key, tz);
        if (snap) {
          const inRange = snap.rows.filter((r) => r[0] >= t0 && r[0] < t1);
          if (t0 >= snap.start && t1 <= snap.completeUntil) return { rows: inRange, complete: true };
          try {
            return { rows: parseCdecCsv(await fetchCdecCsv(query, label), tz), complete: true };
          } catch (e) {
            if (t1 > snap.start && t0 < snap.generated) return { rows: inRange, complete: false, fromSnapshot: true };
            throw e;
          }
        }
      }
      return { rows: parseCdecCsv(await fetchCdecCsv(query, label), tz), complete: true };
    },
  });
  caches.set(key, c);
  return c;
}

export function invalidateRecentCdec() {
  for (const c of caches.values()) c.invalidateRecent();
}

export function clearCdecCaches() {
  caches.clear();
  snapshots.clear();
}
