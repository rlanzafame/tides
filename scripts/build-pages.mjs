#!/usr/bin/env node
// Build the static site for GitHub Pages into _site/, with a snapshot of recent CDEC data.
//
// CDEC sends no CORS headers, so a page on GitHub Pages cannot read it from the browser.
// This script (run by .github/workflows/pages.yml for pull requests and pushes to main,
// every 30 minutes, and on every re-run) downloads the last SNAPSHOT_DAYS days of every CDEC
// series the preset sites use and publishes them with the site under data/. Nothing is
// cached between runs, so every run has new data. NOAA data is fetched live by the browser.
//
// usage: node scripts/build-pages.mjs [--out _site] [--days 45] [--no-data]
// No dependencies; Node 18 or newer.

import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SITES, SNAPSHOT_DAYS, CDEC_BASE_URL, cdecSeriesForSite, cdecSeriesKey } from '../js/config.js';
import { DAY, localDateString, addDaysToDateString, zonedToEpoch } from '../js/time.js';
import { forecastCdecSeries } from '../js/forecast.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const outDir = resolve(root, opt('--out', '_site'));
const days = Number(opt('--days', SNAPSHOT_DAYS));
const withData = !args.includes('--no-data');

const STATIC_FILES = ['index.html', 'css', 'js'];
const TZ = 'America/Los_Angeles'; // CDEC dates for these stations are Pacific clock dates
const USER_AGENT = 'tide-cycle-explorer/1.0 (static site snapshot)';
const inActions = !!process.env.GITHUB_ACTIONS;

const log = (...a) => console.log(...a);
const warn = (msg) => console.log(inActions ? `::warning::${msg}` : `warning: ${msg}`);

if (!outDir.startsWith(root + sep) || outDir === root) {
  console.error(`refusing to write outside the project: ${outDir}`);
  process.exit(1);
}
if (!Number.isFinite(days) || days < 1 || days > 400) {
  console.error(`--days must be between 1 and 400 (got ${opt('--days')})`);
  process.exit(1);
}

async function fetchCdecCsv(url, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((r) => setTimeout(r, 5000 * i));
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (!/^\s*STATION_ID,/.test(text)) throw new Error('response was not CDEC CSV');
      return text;
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

/** Every distinct CDEC series used by the preset sites and the Forecasting tab. */
function allSeries() {
  const byKey = new Map();
  for (const site of SITES) for (const s of cdecSeriesForSite(site)) byKey.set(cdecSeriesKey(s), s);
  for (const s of forecastCdecSeries()) byKey.set(cdecSeriesKey(s), s);
  return byKey;
}

async function snapshot() {
  const now = Date.now();
  const startDate = localDateString(now - days * DAY, TZ);
  const endDate = addDaysToDateString(localDateString(now, TZ), 1); // CDEC End is inclusive at 00:00
  const [y, m, d] = startDate.split('-').map(Number);
  const start = new Date(zonedToEpoch(y, m, d, 0, 0, TZ)).toISOString();
  const manifest = { generated: new Date(now).toISOString(), days, items: {} };
  await mkdir(join(outDir, 'data', 'cdec'), { recursive: true });
  for (const [key, s] of allSeries()) {
    const url = `${CDEC_BASE_URL}CSVDataServlet?Stations=${s.station}&SensorNums=${s.sensor}&dur_code=${s.dur}&Start=${startDate}&End=${endDate}`;
    try {
      const text = await fetchCdecCsv(url);
      const file = `cdec/${key}.csv`;
      await writeFile(join(outDir, 'data', file), text);
      const rows = text.split('\n').filter((l) => l.trim()).length - 1;
      manifest.items[key] = { file, start, rows };
      log(`  ${key}: ${rows} rows`);
    } catch (e) {
      // Leave the series out; the app then reports it as unavailable on the static site.
      warn(`CDEC ${key} not included in the snapshot: ${e.message}`);
    }
  }
  await writeFile(join(outDir, 'data', 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
  return manifest;
}

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });
for (const f of STATIC_FILES) await cp(join(root, f), join(outDir, f), { recursive: true });
await writeFile(join(outDir, '.nojekyll'), '');
log(`copied ${STATIC_FILES.join(', ')} to ${outDir}`);

if (withData) {
  log(`snapshotting ${days} days of CDEC data…`);
  const manifest = await snapshot();
  const n = Object.keys(manifest.items).length;
  log(`wrote data/manifest.json (${n} series, generated ${manifest.generated})`);
  if (!n) warn('no CDEC series could be downloaded; the site will show NOAA data only');
}
