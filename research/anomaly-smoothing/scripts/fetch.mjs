#!/usr/bin/env node
// Fetch the last ~32 days for the default Explorer site (MAL, Mallard Island):
//   observed: CDEC MAL sensor 1 (river stage, NAVD88, event data, Pacific clock time)
//   tide only: NOAA 9415112 predictions, MLLW, 6 min, +1.34 ft to NAVD88 (app's datum conversion)
//   hilo:     NOAA 9415112 high/low predictions (for tide-phase labels)
// Node has no CORS limits, so CDEC is fetched directly (the app needs a proxy or snapshot).
// Writes research/anomaly-smoothing/img/data/mal.json (git-ignored with the images).
//
//   node research/anomaly-smoothing/scripts/fetch.mjs [startYYYYMMDD] [endYYYYMMDD]

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(HERE, '..', 'img', 'data');
const [start = '20261119', end = '20261223'] = process.argv.slice(2);
const DATUM_OFFSET = 1.34;
const NOAA = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter';

const iso = (s) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;

async function cdec() {
  const url = `https://cdec.water.ca.gov/dynamicapp/req/CSVDataServlet?Stations=MAL&SensorNums=1&dur_code=E&Start=${iso(start)}&End=${iso(end)}`;
  const txt = await (await fetch(url)).text();
  const t = [], v = [];
  for (const line of txt.split(/\r?\n/).slice(1)) {
    const c = line.split(',');
    if (c.length < 7) continue;
    const val = Number(c[6]);
    if (!c[6] || !Number.isFinite(val) || c[6] === '---') continue;
    const d = c[4]; // "20261208 0015", Pacific clock time; PST (UTC-8) for the whole window
    const ms = Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +d.slice(9, 11) + 8, +d.slice(11, 13));
    t.push(ms); v.push(val);
  }
  return { t, v, url };
}

async function noaa(params) {
  const q = new URLSearchParams({ application: 'tides_research', time_zone: 'gmt', units: 'english', format: 'json', station: '9415112', datum: 'MLLW', product: 'predictions', begin_date: start, end_date: end, ...params });
  const j = await (await fetch(`${NOAA}?${q}`)).json();
  if (!j.predictions) throw new Error(JSON.stringify(j));
  const p = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13), +s.slice(14, 16));
  return j.predictions.map((r) => ({ t: p(r.t), v: Number(r.v) + DATUM_OFFSET, type: r.type }));
}

const obs = await cdec();
const pred = await noaa({ interval: '6' });
const hilo = await noaa({ interval: 'hilo' });
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'mal.json'), JSON.stringify({
  fetched: new Date().toISOString(), datumOffset: DATUM_OFFSET,
  obs: { t: obs.t, v: obs.v },
  pred: { t: pred.map((r) => r.t), v: pred.map((r) => r.v) },
  hilo: hilo.map((r) => ({ t: r.t, v: r.v, type: r.type })),
}));
console.log(`obs ${obs.t.length} (${new Date(obs.t[0]).toISOString()} .. ${new Date(obs.t.at(-1)).toISOString()}), pred ${pred.length}, hilo ${hilo.length}`);
