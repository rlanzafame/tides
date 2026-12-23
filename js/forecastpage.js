// Forecasting tab: loads the forecasts and renders the three sections (water level, weather,
// reservoirs and rivers). The calculations are in js/forecast.js; the method is described in
// the Documentation tab (#docs/forecast). State: the hash #forecast.

import { DAY, HOUR, MINUTE, fmtDateTime, fmtDate, wallString, localDateString, zonedToEpoch } from './time.js';
import { P_REF } from './mechanisms.js';
import { interp, makeSeries, mapSeries } from './tides.js';
import { loadPredicted } from './data/load.js';
import { cdecCache } from './data/cdec.js';
import { observationCache } from './data/noaa.js';
import { fetchJson } from './data/net.js';
import { cdecStationUrl } from './links.js';
import { themeColors } from './plot.js';
import { showQuality } from './fcqualitypage.js';
import { plotlyConfig, enableTapInspect } from './touch.js';
import {
  VAN_SICKLE,
  LEVELS,
  FLOOD_MARGIN_FT,
  RESERVOIRS,
  DELTA_OUTFLOW,
  STORAGE_SENSOR,
  TOC_SENSOR,
  dayNumber,
  dateOfDayNumber,
  dailyMeans,
  minPerDay,
  dailyAt,
  dailyOnOrBefore,
  routedRelease,
  splitOutflowEffect,
  outflowOutlook,
  OUTFLOW_THRESHOLD_CFS,
  firstSpanMean,
  storageLevel,
  releaseTrend,
  parseNwps,
  waterLevelOutlook,
  WEATHER_RULES,
  gridPoints,
  analyzeRun,
  dailyWorst,
  modelsAgree,
  gridFromOpenMeteo,
  pressureEffectAtSite,
  fmtLatLon,
  afdSummary,
} from './forecast.js';

export const FORECAST_HASH = '#forecast';
const NWPS = 'https://api.water.noaa.gov/nwps/v1/gauges/';
const OPEN_METEO = 'https://api.open-meteo.com/v1/forecast';
const NWS_API = 'https://api.weather.gov/';
export const MODELS = [
  { key: 'gfs_seamless', name: 'GFS', long: 'NOAA GFS' },
  { key: 'ecmwf_ifs025', name: 'ECMWF', long: 'ECMWF IFS (0.25°)' },
];
const SF_POINT = { lat: 37.8, lon: -122.4 };
export const TRAVIS_POINT = { lat: 38.26, lon: -121.93 }; // Travis Air Force Base (KSUU), Fairfield
const PORT_CHICAGO = '9415144';
const RIVER_POINTS = [
  { lid: 'FPOC1', name: 'Sacramento River at Freeport', what: 'flow' },
  { lid: 'VNSC1', name: 'San Joaquin River at Vernalis', what: 'flow' },
  { lid: 'LSBC1', name: 'Yolo Bypass at Lisbon', what: 'stage' },
];
const OM_CACHE_MS = 60 * MINUTE;
const RELOAD_MS = 30 * MINUTE;
const PT = 'America/Los_Angeles'; // CDEC dates are Pacific calendar dates

const $ = (id) => document.getElementById(id);
let host = null; // { ready, sites(), tz() }
let wired = false;
let busy = 0;
let loadedAt = 0;
let last = { level: null, weather: null, rivers: null };
const status = { level: null, weather: null, rivers: null };

export function isForecastHash(hash = location.hash) {
  return hash === FORECAST_HASH || hash.startsWith(FORECAST_HASH + '?');
}

/** Callbacks run whenever a part of the forecast loads or fails (used by the Home tab). */
const listeners = new Set();
export function onForecast(cb) {
  listeners.add(cb);
}
/** What has loaded so far: the three statuses and the water level and weather data. */
export function forecastSnapshot() {
  return { status: { ...status }, level: last.level, weather: last.weather, loadedAt };
}
/** Load the forecasts without showing the tab (the Home tab); reloads only stale data. */
export function loadForecastsFor(h) {
  host = h;
  wire();
  if (!loadedAt || Date.now() - loadedAt > RELOAD_MS) return refresh({ background: true });
  return Promise.resolve();
}

/** Show the tab (called by main.js whenever it becomes visible). */
export function showForecast(h) {
  host = h;
  wire();
  if (!loadedAt || Date.now() - loadedAt > RELOAD_MS) refresh();
  else redrawForecast();
}

/** Whether the tab is open and its data older than the reload interval. */
export function forecastStale() {
  return !!host && !$('page-forecast').hidden && Date.now() - loadedAt > RELOAD_MS;
}

function wire() {
  if (wired) return;
  wired = true;
  $('fc-refresh').addEventListener('click', () => refresh({ force: true }));
  wireFlood();
  wireFolds();
  for (const card of document.querySelectorAll('[data-fc-jump]')) {
    card.addEventListener('click', () => openForecastSection(card.dataset.fcJump, { smooth: true }));
  }
}

// ---------------------------------------------------------------------------
// Folding boxes (phones only, map-dashboard-ui pattern): Background and the three sections fold
// to their title. Phones start with only the water level open; the choice is kept in this browser.
// ---------------------------------------------------------------------------

const FOLD_KEY = 'tides.forecast.ui';
const phone = () => matchMedia('(max-width: 700px)').matches;
let foldUI = null;
const qualityOpen = () => !phone() || !$('fc-quality').classList.contains('folded');

function keepFolds() {
  try {
    localStorage.setItem(FOLD_KEY, JSON.stringify(foldUI));
  } catch {
    /* private mode */
  }
}

function setFold(card, folded) {
  card.classList.toggle('folded', folded);
  const b = card.querySelector('.fc-fold');
  b.textContent = folded ? '▸' : '▾';
  b.setAttribute('aria-expanded', String(!folded));
}

function wireFolds() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(FOLD_KEY) || '{}');
  } catch {
    saved = {};
  }
  foldUI = { fold: { bg: true, weather: true, rivers: true, quality: true, ...(saved.fold || {}) } };
  for (const card of document.querySelectorAll('#page-forecast .card[data-fold]')) {
    const k = card.dataset.fold;
    setFold(card, !!foldUI.fold[k]);
    const toggle = () => {
      if (!phone()) return;
      foldUI.fold[k] = !card.classList.contains('folded');
      setFold(card, foldUI.fold[k]);
      keepFolds();
      if (!foldUI.fold[k]) redrawForecast(); // plots drawn while hidden have no width
    };
    card.querySelector('.fc-fold').addEventListener('click', toggle);
    card.querySelector('.chead h2').addEventListener('click', toggle);
  }
}

/** Open a section's box (if folded) and scroll to it: the status boxes and Home's links use this. */
export function openForecastSection(id, { smooth = false } = {}) {
  const card = $(id);
  if (!card) return;
  if (card.classList.contains('folded')) {
    if (foldUI) {
      foldUI.fold[card.dataset.fold] = false;
      keepFolds();
    }
    setFold(card, false);
    redrawForecast();
  }
  card.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' });
}

/** Reload everything and redraw, if the tab is visible. */
export async function refresh({ force = false, background = false } = {}) {
  if (!host || (!background && $('page-forecast').hidden)) return;
  const token = ++busy;
  loadedAt = Date.now();
  await host.ready;
  const tz = host.tz();
  const site = host.sites().find((s) => s.id === VAN_SICKLE.siteId);
  $('fc-sub').textContent = `${VAN_SICKLE.gauge} gauge (CDEC MAL, CNRFC ${VAN_SICKLE.nwps}) · loaded ${fmtDateTime(loadedAt, tz)}`;
  for (const k of Object.keys(status)) status[k] = null;
  renderChips();
  const part = async (key, loader, render) => {
    try {
      const data = await loader();
      if (token !== busy) return;
      last[key] = data;
      render(data, tz);
    } catch (e) {
      if (token !== busy) return;
      console.error(e);
      status[key] = { level: -1, text: `Could not load: ${e.message}` };
      $(`fc-${key}-summary`).replaceChildren(el('p', 'error', `Could not load this part: ${e.message}`));
    }
    renderChips();
  };
  await Promise.all([
    part('level', () => loadLevel(site), renderLevel),
    part('weather', () => loadWeather(force), renderWeather),
    part('rivers', () => loadRivers(), renderRivers),
  ]);
  if (!background && qualityOpen()) showQuality(host);
}

/** Redraw the charts (theme change, resize) without reloading. */
export function redrawForecast() {
  if (!host || $('page-forecast').hidden) return;
  const tz = host.tz();
  if (last.level) drawLevel(last.level, tz);
  if (last.weather) drawPressure(last.weather, tz);
  if (qualityOpen()) showQuality(host); // loads the bulletins once, then redraws
}

// ---------------------------------------------------------------------------
// Flooding level: 7.84 ft (2017 and 2019) unless the user enters another, kept in this browser
// ---------------------------------------------------------------------------

const FLOOD_KEY = 'tides.forecast.floodFt';
const DEFAULT_FLOOD_FT = Math.round(VAN_SICKLE.floodFt * 100) / 100;

function savedFlood() {
  try {
    const v = Number(localStorage.getItem(FLOOD_KEY));
    return localStorage.getItem(FLOOD_KEY) != null && Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

/** The flooding level in use, ft NAVD88. */
function floodFt() {
  return savedFlood() ?? DEFAULT_FLOOD_FT;
}

const customFlood = () => savedFlood() != null && Math.abs(savedFlood() - DEFAULT_FLOOD_FT) > 0.001;

function wireFlood() {
  const input = $('fc-flood');
  const reset = $('fc-flood-reset');
  const show = () => {
    input.value = floodFt().toFixed(2);
    reset.hidden = !customFlood();
  };
  const apply = (v) => {
    try {
      if (v == null || Math.abs(v - DEFAULT_FLOOD_FT) < 0.001) localStorage.removeItem(FLOOD_KEY);
      else localStorage.setItem(FLOOD_KEY, String(v));
    } catch {
      /* private mode: the level still applies until the page is reloaded */
    }
    show();
    if (last.level && host) renderLevel(last.level, host.tz());
    renderChips();
  };
  input.addEventListener('change', () => {
    const v = Number(input.value);
    if (input.value.trim() === '' || !Number.isFinite(v) || !input.checkValidity()) show();
    else apply(Math.round(v * 100) / 100);
  });
  reset.addEventListener('click', () => apply(null));
  show();
}

/** How the flooding level is described in sentences. */
const floodWords = (v) => (customFlood() ? `your flooding level (${ft(v)})` : `the level at which Van Sickle Island flooded in 2017 and 2019 (${ft(v)})`);

// ---------------------------------------------------------------------------
// Small DOM helpers
// ---------------------------------------------------------------------------

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function link(href, text) {
  const a = el('a', '', text);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}

/** A coloured level label. */
function chip(level, text) {
  const k = level >= 0 ? LEVELS[level] : null;
  const c = el('span', `lvl lvl-${k ? k.key : 'none'}`, text || (k ? k.word : 'No data'));
  return c;
}

/** A table: columns [{label, num, title}], rows: arrays of cells (string | Node), or {cells, cls}. */
function table(columns, rows, { cls = '', empty = 'No data' } = {}) {
  const wrap = el('div', 'table-wrap');
  const t = el('table', `data-table ${cls}`.trim());
  const hr = el('tr');
  for (const c of columns) {
    const th = el('th', c.num ? 'num' : '', c.label);
    th.scope = 'col';
    if (c.title) th.title = c.title;
    hr.append(th);
  }
  const thead = el('thead');
  thead.append(hr);
  const tbody = el('tbody');
  if (!rows.length) {
    const tr = el('tr');
    const td = el('td', 'empty', empty);
    td.colSpan = columns.length;
    tr.append(td);
    tbody.append(tr);
  }
  for (const r of rows) {
    const cells = Array.isArray(r) ? r : r.cells;
    const tr = el('tr', Array.isArray(r) ? '' : r.cls || '');
    cells.forEach((c, i) => {
      const cell = el(i === 0 ? 'th' : 'td', columns[i] && columns[i].num ? 'num' : '');
      if (i === 0) cell.scope = 'row';
      else if (columns[i]) cell.dataset.label = columns[i].label; // phone card layout (css)
      if (c instanceof Node) cell.append(c);
      else if (Array.isArray(c)) cell.append(...c);
      else cell.textContent = c == null ? '—' : String(c);
      tr.append(cell);
    });
    tbody.append(tr);
  }
  t.append(thead, tbody);
  wrap.append(t);
  return wrap;
}

/** Main text with a smaller second line. */
function two(main, sub) {
  const f = document.createDocumentFragment();
  f.append(document.createTextNode(main));
  if (sub) f.append(el('span', 'sub', sub));
  return f;
}

const ft = (v, d = 2) => (Number.isFinite(v) ? `${v.toFixed(d)} ft` : '—');
const sft = (v, d = 2) => (Number.isFinite(v) ? `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d)} ft` : '—');
const cfs = (v) => (Number.isFinite(v) ? `${Math.round(v).toLocaleString('en-US')} cfs` : '—');
const scfs = (v) => (Number.isFinite(v) ? `${v >= 0 ? '+' : '−'}${Math.round(Math.abs(v)).toLocaleString('en-US')}` : '—');
const pct = (v) => (Number.isFinite(v) ? `${Math.round(v * 100)}%` : '—');
const mb = (v) => (Number.isFinite(v) ? `${Math.round(v)} mb` : '—');
const km = (v) => (Number.isFinite(v) ? `${(Math.round(v / 100) * 100).toLocaleString('en-US')} km` : '—');
/** Noon of a day number in tz, for date labels. */
const dayTime = (dn, tz) => {
  const [y, m, d] = dateOfDayNumber(dn).split('-').map(Number);
  return zonedToEpoch(y, m, d, 12, 0, tz);
};
const dayLabel = (dn, tz) => fmtDate(dayTime(dn, tz), tz);

// ---------------------------------------------------------------------------
// Status cards at the top
// ---------------------------------------------------------------------------

export const CHIP_TITLES = { level: 'Water level', weather: 'Pacific lows', rivers: 'Reservoirs and rivers' };

function renderChips() {
  for (const key of Object.keys(CHIP_TITLES)) {
    const card = $(`fc-card-${key}`);
    const s = status[key];
    const lvl = s ? s.level : -1;
    card.className = `fc-status lvl-edge-${lvl >= 0 ? LEVELS[lvl].key : 'none'}`;
    const head = el('div', 'fc-status-head');
    head.append(el('span', 'fc-status-title', CHIP_TITLES[key]), s ? chip(lvl) : el('span', 'muted', 'loading…'));
    card.replaceChildren(head, el('p', 'fc-status-text', s ? s.text : ''));
  }
  for (const cb of listeners) cb();
}

// ---------------------------------------------------------------------------
// 1. Water level (CNRFC forecast)
// ---------------------------------------------------------------------------

async function loadLevel(site) {
  const now = Date.now();
  const json = await fetchJson(`${NWPS}${VAN_SICKLE.nwps}/stageflow`, { label: `CNRFC forecast ${VAN_SICKLE.nwps} ${VAN_SICKLE.gauge}` });
  const nw = parseNwps(json);
  const fc = nw.forecast.stage;
  if (!fc.length) throw new Error('CNRFC has no current forecast for this gauge');
  const t0 = now - 3 * DAY;
  const t1 = Math.max(fc[fc.length - 1][0], now) + 6 * HOUR;
  const offset = site && site.datumOffset ? site.datumOffset.value : 0;
  const p = await loadPredicted(site, t0, t1);
  const pred = mapSeries(p.curve, (_t, v) => v + offset);
  const highs = p.events.filter((e) => e.kind === 'H').map((e) => ({ t: e.t, v: e.v + offset, kind: e.type || 'HW' }));
  const obs = makeSeries(nw.observed.stage.filter((r) => r[0] >= t0));
  const ip = (s, t) => interp(s, t, 30 * MINUTE);
  // Non-tidal level over the past 25 hours, non-tidal (observed − tide), for comparison.
  let sum = 0;
  let n = 0;
  for (let i = 0; i < obs.length; i++) {
    if (obs.t[i] < now - 25 * HOUR) continue;
    const d = obs.v[i] - ip(pred, obs.t[i]);
    if (Number.isFinite(d)) {
      sum += d;
      n++;
    }
  }
  return { now, fc, obs, pred, highs, issued: nw.forecast.issued, recentNonTidal: n ? sum / n : NaN, offsetNote: site && site.datumOffset ? site.datumOffset.label : '' };
}

function renderLevel(L, tz) {
  // Worked out here, not when loading, so a new flooding level needs no download.
  const o = (L.outlook = waterLevelOutlook({ fc: L.fc, pred: L.pred, highs: L.highs, flood: floodFt(), interpPred: (s, t) => interp(s, t, 30 * MINUTE) }));
  const peak = o.peak;
  const margin = o.flood - peak.v;
  const when = `${fmtDateTime(peak.t, tz)}`;
  status.level = {
    level: o.level,
    text:
      margin > 0
        ? `Forecast peak ${ft(peak.v)} NAVD88 (${when}), ${ft(margin)} below the flooding level of ${ft(o.flood)}.`
        : `Forecast peak ${ft(peak.v)} NAVD88 (${when}), ${ft(-margin)} above the flooding level of ${ft(o.flood)}.`,
  };
  const s = $('fc-level-summary');
  const p1 = el('p');
  p1.append(
    chip(o.level),
    ` CNRFC’s forecast for the ${VAN_SICKLE.gauge} gauge, issued ${fmtDateTime(L.issued, tz)}, runs to ${fmtDateTime(o.t1, tz)}. ` +
      `Its highest water level is ${ft(peak.v)} NAVD88 at ${when}: ${margin > 0 ? `${ft(margin)} below` : `${ft(-margin)} above`} ${floodWords(o.flood)}.`
  );
  const p2 = el(
    'p',
    '',
    `The non-tidal part of the forecast (forecast − tide only) averages ${sft(o.nonTidalMean)}; over the past 25 hours the observed water level was ${sft(L.recentNonTidal)} from the tide only. ` +
      `The difference between the two is what CNRFC expects the weather and the rivers to add or take away.`
  );
  s.replaceChildren(p1, p2);
  $('fc-level-table').replaceChildren(
    table(
      [
        { label: 'High water (tide only)' },
        { label: 'Tide' },
        { label: 'Tide only (ft NAVD88)', num: true },
        { label: 'CNRFC forecast (ft NAVD88)', num: true },
        { label: 'Non-tidal', num: true, title: 'CNRFC forecast − tide only' },
        { label: 'Below the flooding level', num: true },
        { label: 'Status' },
      ],
      o.highs.map((h) => [fmtDateTime(h.t, tz), h.kind, h.pred.toFixed(2), h.fc.toFixed(2), sft(h.nonTidal), h.margin >= 0 ? ft(h.margin) : `${ft(-h.margin)} above`, chip(h.level)]),
      { cls: 'compact', empty: 'No high water in the forecast period' }
    ),
    el('p', 'table-note', `Tide only: NOAA 9415112, ${L.offsetNote}. “Elevated” within ${FLOOD_MARGIN_FT} ft of the flooding level, “high” at or above it.`)
  );
  drawLevel(L, tz);
}

function baseLayout(c, height) {
  return {
    height,
    margin: { l: 56, r: 14, t: 10, b: 40 },
    paper_bgcolor: c.surface,
    plot_bgcolor: c.surface,
    font: { family: c.font, color: c.text2, size: 12 },
    hovermode: 'x unified',
    hoverlabel: { bgcolor: c.surface, bordercolor: c.axis, font: { color: c.text, size: 12 } },
    showlegend: true,
    legend: { orientation: 'h', x: 0, y: 1.02, yanchor: 'bottom', font: { size: 11, color: c.text2 } },
    xaxis: { type: 'date', gridcolor: c.grid, linecolor: c.axis, tickfont: { size: 11, color: c.text2 } },
    yaxis: { gridcolor: c.grid, linecolor: c.axis, zeroline: false, tickfont: { size: 11, color: c.text2 }, title: { font: { size: 11, color: c.text2 } }, automargin: true },
    shapes: [],
    annotations: [],
  };
}

function plot(id, traces, layout) {
  const node = $(id);
  if (!window.Plotly || !node) return;
  window.Plotly.react(node, traces, layout, plotlyConfig({ responsive: true, displaylogo: false, modeBarButtonsToRemove: ['select2d', 'lasso2d'] }));
  enableTapInspect(node);
}

function nowShape(c, tz, t) {
  return { type: 'line', xref: 'x', yref: 'paper', x0: wallString(t, tz), x1: wallString(t, tz), y0: 0, y1: 1, line: { color: c.axis, width: 1, dash: 'dot' } };
}

function drawLevel(L, tz) {
  const c = themeColors();
  const x = (rows) => rows.map((r) => wallString(r[0], tz));
  const t0 = L.now - 2 * DAY;
  const pr = [];
  for (let i = 0; i < L.pred.length; i++) if (L.pred.t[i] >= t0 && L.pred.t[i] <= L.outlook.t1) pr.push([L.pred.t[i], L.pred.v[i]]);
  const obs = [];
  for (let i = 0; i < L.obs.length; i++) if (L.obs.t[i] >= t0) obs.push([L.obs.t[i], L.obs.v[i]]);
  const traces = [
    { name: 'Tide only', x: x(pr), y: pr.map((r) => r[1]), mode: 'lines', line: { color: c.pred, width: 1.5 }, hovertemplate: '%{y:.2f} ft' },
    { name: 'Observed', x: x(obs), y: obs.map((r) => r[1]), mode: 'lines', line: { color: c.obs, width: 2 }, hovertemplate: '%{y:.2f} ft' },
    { name: 'CNRFC forecast', x: x(L.fc), y: L.fc.map((r) => r[1]), mode: 'lines', line: { color: c.obs, width: 2, dash: 'dash' }, hovertemplate: '%{y:.2f} ft' },
  ];
  const layout = baseLayout(c, 300);
  layout.yaxis.title.text = 'ft NAVD88';
  const flood = L.outlook.flood;
  layout.shapes.push(nowShape(c, tz, L.now), {
    type: 'line',
    xref: 'paper',
    x0: 0,
    x1: 1,
    y0: flood,
    y1: flood,
    line: { color: getComputedStyle(document.documentElement).getPropertyValue('--critical').trim(), width: 1.5, dash: 'dash' },
  });
  layout.annotations.push({ xref: 'paper', x: 0, y: flood, yanchor: 'bottom', xanchor: 'left', text: `Flooding level ${flood.toFixed(2)} ft`, showarrow: false, font: { size: 11, color: c.text2 } });
  const ys = [...obs.map((r) => r[1]), ...L.fc.map((r) => r[1]), ...pr.map((r) => r[1]), flood];
  layout.yaxis.range = [Math.min(...ys) - 0.3, Math.max(...ys) + 0.4];
  plot('fc-level-plot', traces, layout);
}

// ---------------------------------------------------------------------------
// 2. Weather
// ---------------------------------------------------------------------------

function cacheGet(key) {
  try {
    const j = JSON.parse(localStorage.getItem(key) || 'null');
    return j && Date.now() - j.fetched < OM_CACHE_MS ? j : null;
  } catch {
    return null;
  }
}

function cacheSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify({ ...value, fetched: Date.now() }));
  } catch {
    /* storage full or blocked: no cache */
  }
}

const toNull = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : null);
const toNaN = (v) => (typeof v === 'number' ? v : NaN);

async function loadGrid(model, force) {
  const key = `tides.fc.grid.${model.key}`;
  const hit = !force && cacheGet(key);
  if (hit) return { times: hit.times, p: hit.p.map((f) => f.map((r) => r.map(toNaN))), fetched: hit.fetched };
  const pts = gridPoints();
  const url =
    `${OPEN_METEO}?latitude=${pts.map((p) => p.lat).join(',')}&longitude=${pts.map((p) => p.lon).join(',')}` +
    `&hourly=pressure_msl&forecast_days=7&timezone=GMT&models=${model.key}`;
  const run = gridFromOpenMeteo(await fetchJson(url, { label: `Open-Meteo sea-level pressure, North Pacific (${model.name})`, timeoutMs: 45000 }));
  cacheSet(key, { times: run.times, p: run.p.map((f) => f.map((r) => r.map(toNull))) });
  return { ...run, fetched: Date.now() };
}

async function loadPointPressure(force, point, key, name) {
  const hit = !force && cacheGet(key);
  if (hit) return hit;
  const url = `${OPEN_METEO}?latitude=${point.lat}&longitude=${point.lon}&hourly=pressure_msl&models=${MODELS.map((m) => m.key).join(',')}&past_days=1&forecast_days=7&timezone=GMT`;
  const j = await fetchJson(url, { label: `Open-Meteo sea-level pressure, ${name}` });
  const times = j.hourly.time.map((s) => Date.parse(s + 'Z'));
  const out = { times, series: {} };
  for (const m of MODELS) out.series[m.key] = (j.hourly[`pressure_msl_${m.key}`] || []).map(toNull);
  cacheSet(key, out);
  return { ...out, fetched: Date.now() };
}

async function loadNws() {
  const opts = (label) => ({ label, timeoutMs: 20000 });
  const alerts = fetchJson(`${NWS_API}alerts/active?point=${VAN_SICKLE.lat},${VAN_SICKLE.lon}`, opts('NWS alerts for Van Sickle Island'))
    .then((j) => (j.features || []).map((f) => f.properties))
    .catch((e) => ({ error: e.message }));
  const afd = (office) =>
    fetchJson(`${NWS_API}products/types/AFD/locations/${office}`, opts(`NWS ${office} forecast discussion`))
      .then((j) => (j['@graph'] || [])[0])
      .then((p) => (p ? fetchJson(`${NWS_API}products/${p.id}`, { label: `NWS ${office} forecast discussion text`, timeoutMs: 20000 }) : null))
      .then((p) => (p ? { office, issued: Date.parse(p.issuanceTime), summary: afdSummary(p.productText) } : { office, error: 'none issued' }))
      .catch((e) => ({ office, error: e.message }));
  const [a, sto, mtr] = await Promise.all([alerts, afd('STO'), afd('MTR')]);
  return { alerts: a, afd: [sto, mtr] };
}

async function loadWeather(force) {
  const now = Date.now();
  const [sf, travis, nws, obs, ...grids] = await Promise.all([
    loadPointPressure(force, SF_POINT, 'tides.fc.sf', 'San Francisco').catch((e) => ({ error: e.message })),
    loadPointPressure(force, TRAVIS_POINT, 'tides.fc.travis', 'Travis Air Force Base').catch((e) => ({ error: e.message })),
    loadNws(),
    observationCache('air_pressure', PORT_CHICAGO)
      .rows(now - 2 * DAY, now)
      .then((r) => makeSeries(r.rows))
      .catch(() => null),
    ...MODELS.map((m) => loadGrid(m, force).catch((e) => ({ error: e.message }))),
  ]);
  const runs = {};
  MODELS.forEach((m, i) => {
    const g = grids[i];
    if (g.error) {
      runs[m.key] = { error: g.error };
      return;
    }
    const sfSeries = sf && !sf.error ? makeSeries(sf.times.map((t, k) => [t, toNaN(sf.series[m.key][k])])) : null;
    const homeP = (t) => (sfSeries ? interp(sfSeries, t, 3 * HOUR) : NaN);
    const steps = analyzeRun(g, VAN_SICKLE, { homeP }).filter((s) => s.t >= now - 3 * HOUR);
    runs[m.key] = { steps, fetched: g.fetched };
  });
  if (MODELS.every((m) => runs[m.key].error)) throw new Error(runs[MODELS[0].key].error);
  return { now, runs, sf, travis, nws, obs };
}

function lowText(s) {
  if (!s || !s.low) return '—';
  return `${mb(s.low.p)}${s.low.edge ? '*' : ''} at ${fmtLatLon(s.low.lat, s.low.lon)}`;
}

function renderWeather(W, tz) {
  const days = {};
  for (const m of MODELS) {
    const r = W.runs[m.key];
    if (r.error) continue;
    for (const d of dailyWorst(r.steps, tz)) (days[d.date] = days[d.date] || {})[m.key] = d;
  }
  const dates = Object.keys(days).sort().slice(0, 7);
  let worst = null;
  const rows = dates.map((date) => {
    const g = days[date][MODELS[0].key];
    const e = days[date][MODELS[1].key];
    const lvl = Math.max(g ? g.level : -1, e ? e.level : -1);
    const agree = modelsAgree(g, e);
    const pick = [g, e].filter(Boolean).sort((a, b) => b.level - a.level || a.low.p - b.low.p)[0];
    if (pick && (!worst || lvl > worst.lvl || (lvl === worst.lvl && pick.low && worst.pick.low && pick.low.p < worst.pick.low.p))) worst = { lvl, pick, date, agree };
    const between = (s) => (s && s.ridge && Number.isFinite(s.ridge.p) ? `${mb(s.ridge.p)} ${s.ridge.nearSite ? 'near the coast' : 'at ' + fmtLatLon(s.ridge.lat, s.ridge.lon)}` : '—');
    const [y, mo, d] = date.split('-').map(Number);
    return [
      fmtDate(zonedToEpoch(y, mo, d, 12, 0, tz), tz),
      two(lowText(g), g && g.low ? `${km(g.distKm)} away` : ''),
      two(lowText(e), e && e.low ? `${km(e.distKm)} away` : ''),
      two(between(g), e ? `ECMWF ${between(e)}` : ''),
      agree == null ? '—' : agree ? 'yes' : 'no',
      chip(lvl),
    ];
  });
  const s = $('fc-weather-summary');
  if (worst && worst.pick && worst.pick.low) {
    const p = worst.pick;
    const [y, mo, d] = worst.date.split('-').map(Number);
    const day = fmtDate(zonedToEpoch(y, mo, d, 12, 0, tz), tz);
    const ridge = p.ridge && p.ridge.p >= WEATHER_RULES.ridge ? `High pressure of ${mb(p.ridge.p)} lies between it and California${p.ridge.nearSite ? ' (near the coast)' : ''}.` : `No high pressure of ${WEATHER_RULES.ridge} mb or more lies between it and California.`;
    const agreeTxt = worst.agree == null ? 'Only one model is available.' : worst.agree ? 'GFS and ECMWF agree on it.' : 'GFS and ECMWF differ on it: treat it as uncertain.';
    status.weather = { level: worst.lvl, text: `Most significant low: ${mb(p.low.p)} at ${fmtLatLon(p.low.lat, p.low.lon)} on ${day}, ${km(p.distKm)} from Van Sickle Island.` };
    const para = el('p');
    para.append(chip(worst.lvl), ` The most significant low in the next 7 days is ${mb(p.low.p)} at ${fmtLatLon(p.low.lat, p.low.lon)} on ${day}, ${km(p.distKm)} from Van Sickle Island. ${ridge} ${agreeTxt}`);
    s.replaceChildren(para);
  } else {
    status.weather = { level: 0, text: 'No low over the North-East Pacific in the next 7 days.' };
    s.replaceChildren(el('p', '', 'No low over the North-East Pacific in the next 7 days.'));
  }
  const errs = MODELS.filter((m) => W.runs[m.key].error).map((m) => `${m.name}: ${W.runs[m.key].error}`);
  if (errs.length) s.append(el('p', 'error', `Not loaded: ${errs.join('; ')}`));
  $('fc-weather-table').replaceChildren(
    table(
      [
        { label: 'Day' },
        { label: 'GFS: most significant low' },
        { label: 'ECMWF: most significant low' },
        { label: 'Highest pressure between it and California', title: 'Along the line from Van Sickle Island two thirds of the way to the low (GFS; ECMWF below)' },
        { label: 'Models agree', title: `Within ${WEATHER_RULES.agreeMb} mb and ${WEATHER_RULES.agreeKm} km` },
        { label: 'Status' },
      ],
      rows,
      { cls: 'compact' }
    ),
    el('p', 'table-note', `Per day, the low with the highest status, then the deepest. * on the edge of the grid (30–60° N, 175–120° W): the low may lie outside it and be deeper. Lows are read from a 5° grid and refined between grid points, so a compact low can be several mb deeper than shown: check the OPC charts below.`)
  );
  renderPressureSummary(W, tz);
  drawPressure(W, tz);
  renderNws(W.nws, tz);
}

function pointSeries(P, m) {
  if (!P || P.error) return null;
  return makeSeries(P.times.map((t, k) => [t, toNaN(P.series[m.key][k])]));
}
const sfSeriesOf = (W, m) => pointSeries(W.sf, m);

function renderPressureSummary(W, tz) {
  const box = $('fc-pressure-summary');
  const lines = [];
  for (const m of MODELS) {
    const s = sfSeriesOf(W, m);
    if (!s || !s.length) continue;
    let lo = null;
    for (let i = 0; i < s.length; i++) if (s.t[i] >= W.now && Number.isFinite(s.v[i]) && (!lo || s.v[i] < lo.v)) lo = { t: s.t[i], v: s.v[i] };
    if (lo) lines.push(`${m.name}: lowest ${lo.v.toFixed(1)} mb on ${fmtDateTime(lo.t, tz)}, about ${sft(pressureEffectAtSite(lo.v))} at Van Sickle Island`);
  }
  box.replaceChildren(el('p', '', lines.length ? `San Francisco pressure. ${lines.join('; ')} (air pressure effect as in the Mechanisms tab: 0 at ${P_REF.toFixed(1)} mb, about 0.027 ft more per mb lower).` : 'San Francisco pressure forecast not available.'));
  const tl = [];
  for (const m of MODELS) {
    const s = pointSeries(W.travis, m);
    if (!s || !s.length) continue;
    let lo = null;
    for (let i = 0; i < s.length; i++) if (s.t[i] >= W.now && Number.isFinite(s.v[i]) && (!lo || s.v[i] < lo.v)) lo = { t: s.t[i], v: s.v[i] };
    if (lo) tl.push(`${m.name}: lowest ${lo.v.toFixed(1)} mb on ${fmtDateTime(lo.t, tz)}`);
  }
  box.append(el('p', '', tl.length ? `Travis Air Force Base pressure. ${tl.join('; ')}.` : 'Travis Air Force Base pressure forecast not available.'));
}

function drawPressure(W, tz) {
  const c = themeColors();
  const traces = [];
  if (W.obs && W.obs.length) traces.push({ name: 'Observed, Port Chicago', x: Array.from(W.obs.t, (t) => wallString(t, tz)), y: Array.from(W.obs.v), mode: 'lines', line: { color: c.pressure, width: 2 }, hovertemplate: '%{y:.1f} mb' });
  const dashes = ['dash', 'dot'];
  MODELS.forEach((m, i) => {
    const s = sfSeriesOf(W, m);
    if (!s || !s.length) return;
    traces.push({ name: `${m.name}, San Francisco`, x: Array.from(s.t, (t) => wallString(t, tz)), y: Array.from(s.v), mode: 'lines', line: { color: i ? c.text2 : c.pressure, width: 1.6, dash: dashes[i] }, hovertemplate: '%{y:.1f} mb' });
  });
  MODELS.forEach((m, i) => {
    const s = pointSeries(W.travis, m);
    if (!s || !s.length) return;
    traces.push({ name: `${m.name}, Travis AFB`, x: Array.from(s.t, (t) => wallString(t, tz)), y: Array.from(s.v), mode: 'lines', line: { color: c.wind, width: 1.4, dash: dashes[i] }, hovertemplate: '%{y:.1f} mb' });
  });
  const layout = baseLayout(c, 230);
  layout.yaxis.title.text = 'mb';
  layout.shapes.push(nowShape(c, tz, W.now));
  plot('fc-pressure-plot', traces, layout);
}

function renderNws(nws, tz) {
  const box = $('fc-nws');
  const parts = [];
  const h = el('h3', '', 'National Weather Service');
  parts.push(h);
  if (nws.alerts && nws.alerts.error) parts.push(el('p', 'muted', `Alerts not available: ${nws.alerts.error}`));
  else if (!nws.alerts.length) parts.push(el('p', '', 'No active NWS watches, warnings or advisories for Van Sickle Island.'));
  else {
    const ul = el('ul', 'fc-alerts');
    for (const a of nws.alerts) {
      const sev = /extreme|severe/i.test(a.severity) ? 2 : 1;
      const li = el('li');
      li.append(chip(sev, a.event), ' ', a.headline || '', a.ends || a.expires ? ` (until ${fmtDateTime(Date.parse(a.ends || a.expires), tz)})` : '');
      ul.append(li);
    }
    parts.push(ul);
  }
  for (const d of nws.afd) {
    const det = el('details', 'fc-afd');
    const name = d.office === 'STO' ? 'Sacramento' : 'San Francisco Bay Area';
    const sum = el('summary', '', `${name} forecast discussion: key messages${d.issued ? ` (${fmtDateTime(d.issued, tz)})` : ''}`);
    det.append(sum);
    if (d.error || !d.summary) det.append(el('p', 'muted', d.error ? `Not available: ${d.error}` : 'No key messages or synopsis in the latest discussion.'));
    else {
      const ul = el('ul');
      for (const line of d.summary.split('\n')) ul.append(el('li', '', line.replace(/^-\s*/, '')));
      det.append(ul);
    }
    const more = el('p', 'muted');
    more.append(link(`https://forecast.weather.gov/product.php?site=${d.office}&issuedby=${d.office}&product=AFD`, 'Full discussion'));
    det.append(more);
    if (d.office === 'STO') det.open = true;
    parts.push(det);
  }
  box.replaceChildren(...parts);
}

// ---------------------------------------------------------------------------
// 3. Reservoirs and rivers
// ---------------------------------------------------------------------------

async function cdecDaily(series, t0, t1) {
  const r = await cdecCache({ station: series.station, sensor: series.sensor, dur: series.dur, label: series.label || series.name }).rows(t0, t1);
  if (r.error && !r.rows.length) throw r.error;
  return dailyMeans(makeSeries(r.rows), PT, minPerDay(series.dur));
}

async function nwpsDaily(point) {
  const json = await fetchJson(`${NWPS}${point.lid}/stageflow`, { label: `CNRFC forecast ${point.lid} ${point.name}` });
  const nw = parseNwps(json);
  const key = point.what;
  const obs = nw.observed[key];
  const fc = nw.forecast[key];
  // Observed flow at these tidal gauges swings with the tide; the forecast is tidally averaged.
  // The outlook therefore uses only the forecast's own change (see outflowOutlook).
  return {
    point,
    obs,
    fc,
    issued: nw.forecast.issued,
    obsDaily: dailyMeans(makeSeries(obs), PT, 48),
    inflow: { daily: dailyMeans(makeSeries(fc), PT, 6), base: firstSpanMean(fc) },
  };
}

async function loadRivers() {
  const now = Date.now();
  const t0 = now - 40 * DAY;
  const t1 = now + HOUR;
  const safe = (p) => p.catch((e) => ({ error: e && e.message ? e.message : String(e) }));
  const dto = safe(cdecDaily({ ...DELTA_OUTFLOW, dur: 'D' }, t0, t1));
  const res = RESERVOIRS.map((r) =>
    Promise.all([
      safe(cdecDaily({ station: r.key, sensor: STORAGE_SENSOR, dur: 'D', name: 'storage' }, now - 10 * DAY, t1)),
      safe(cdecDaily({ station: r.key, sensor: TOC_SENSOR, dur: 'D', name: 'flood-control storage limit' }, now - 10 * DAY, t1)),
      safe(cdecDaily({ ...r.release, label: r.release.name }, t0, t1)),
    ]).then(([storage, toc, release]) => ({ r, storage, toc, release }))
  );
  const rivers = RIVER_POINTS.map((p) => safe(nwpsDaily(p)));
  const [D, R, P] = await Promise.all([dto, Promise.all(res), Promise.all(rivers)]);
  if (D.error && R.every((x) => x.release.error)) throw new Error(`CDEC not reachable (${D.error})`);
  return { now, dto: D, res: R, rivers: P };
}

function renderRivers(V, tz) {
  const today = dayNumber(localDateString(V.now, PT));
  const dto = V.dto.error ? { dn: [], v: [] } : V.dto;
  const ref = dto.dn.length ? dto.dn[dto.dn.length - 1] : NaN;
  const parts = {};
  for (const x of V.res) if (!x.release.error) parts[x.r.key] = routedRelease(x.r, x.release, ref).v;
  const split = Number.isFinite(ref) ? splitOutflowEffect(dto.v[dto.v.length - 1], parts) : null;
  let storageWorst = -1;
  const rows = V.res.map((x) => {
    const r = x.r;
    const st = x.storage.error ? { v: NaN } : dailyOnOrBefore(x.storage, today, 5);
    const toc = x.toc.error ? { v: NaN } : dailyOnOrBefore(x.toc, today, 5);
    const sl = storageLevel(st.v, toc.v);
    storageWorst = Math.max(storageWorst, sl.level);
    const rel = x.release.error ? { dn: NaN, v: NaN } : dailyOnOrBefore(x.release, today, 3);
    const before = x.release.error ? NaN : dailyAt(x.release, rel.dn - 3).v;
    const tr = releaseTrend(rel.v, before);
    const routed = x.release.error ? { v: NaN, assumed: false } : routedRelease(r, x.release, ref);
    const relCell = el('span');
    relCell.append(cfs(rel.v));
    if (Number.isFinite(tr.change)) relCell.append(el('span', `sub${tr.level > 0 ? ' fc-up' : ''}`, `${scfs(tr.change)} in 3 days${Number.isFinite(rel.dn) && rel.dn < today ? ` · ${dayLabel(rel.dn, tz)}` : ''}`));
    const name = el('span');
    name.append(`${r.name} `, el('span', 'sub', `${r.river} · `));
    name.lastChild.append(link(cdecStationUrl(r.release.station), `CDEC ${r.release.station}`), ` ${r.release.name}`);
    if (r.note) name.lastChild.append(`. ${r.note}`);
    const stCell = el('span');
    stCell.append(Number.isFinite(st.v) ? `${Math.round(st.v / 1000).toLocaleString('en-US')} TAF` : '—', el('span', 'sub', `${pct(st.v / r.capacityAf)} of capacity`));
    const tocCell = el('span');
    tocCell.append(chip(sl.level, pct(sl.frac)));
    if (Number.isFinite(toc.v)) tocCell.append(el('span', 'sub', `limit ${Math.round(toc.v / 1000).toLocaleString('en-US')} TAF`));
    return [
      name,
      stCell,
      tocCell,
      relCell,
      `${r.lagDays} d to ${r.enters}`,
      two(cfs(routed.v), routed.assumed ? 'release held (not yet reported)' : ''),
      split ? pct(split.shares[r.key]) : '—',
      split ? sft(split.effects[r.key]) : '—',
    ];
  });
  if (split) {
    rows.push({ cls: 'total', cells: ['These reservoirs', '', '', '', '', cfs(split.sum), pct(split.sum / split.q), sft(split.total - split.effects.unexplained)] });
    rows.push({
      cls: 'total',
      cells: [two('Not from these reservoirs (unexplained)', 'uncontrolled rivers and creeks, bypasses, rain runoff, minus exports and diversions'), '', '', '', '', cfs(split.unexplained), pct(split.shares.unexplained), sft(split.effects.unexplained)],
    });
    rows.push({ cls: 'total', cells: [two('Net Delta outflow', `CDEC DTO, ${dayLabel(ref, tz)}`), '', '', '', '', cfs(split.q), '100%', sft(split.total)] });
  }
  // Outlook: from two days before the latest DTO to five days ahead.
  const inflows = V.rivers.filter((p) => !p.error && p.point.what === 'flow').map((p) => p.inflow);
  const dns = [];
  if (Number.isFinite(ref)) for (let d = ref - 2; d <= today + 5; d++) dns.push(d);
  const outlook = outflowOutlook(dto, inflows.length === 2 ? inflows : [], dns);
  let effectWorst = 0;
  const orows = outlook.map((o) => {
    let sum = 0;
    let assumed = false;
    let ok = true;
    for (const x of V.res) {
      if (x.release.error) continue;
      const v = routedRelease(x.r, x.release, o.dn);
      if (!Number.isFinite(v.v)) ok = false;
      else sum += v.v;
      assumed = assumed || v.assumed;
    }
    const sp = Number.isFinite(o.q) ? splitOutflowEffect(o.q, { all: ok ? sum : NaN }) : null;
    if (sp && o.dn >= today) effectWorst = Math.max(effectWorst, sp.total >= 0.5 ? 2 : sp.total >= 0.2 ? 1 : 0);
    return {
      cls: o.dn === today ? 'is-toi' : '',
      cells: [
        two(dayLabel(o.dn, tz), o.dn === today ? 'today' : ''),
        two(ok ? cfs(sum) : '—', assumed ? 'some releases held at their last value' : ''),
        two(cfs(o.q), Number.isFinite(o.q) ? (o.fromDto ? 'CDEC DTO' : 'estimated from CNRFC') : ''),
        sp && ok ? cfs(sp.unexplained) : '—',
        sp ? sft(sp.total) : '—',
        sp && ok ? sft(sp.effects.all) : '—',
      ],
    };
  });
  // A reservoir at or above its flood-control limit (it must release more) makes the section at least "elevated".
  const level = Math.max(effectWorst, storageWorst >= 2 ? 1 : 0);
  const full = V.res.filter((x) => !x.storage.error && !x.toc.error && storageLevel(dailyOnOrBefore(x.storage, today, 5).v, dailyOnOrBefore(x.toc, today, 5).v).level >= 2).map((x) => x.r.name);
  let text = 'Delta outflow not available.';
  if (split) {
    const day = dayLabel(ref, tz);
    if (split.total <= 0) {
      text = `Delta outflow ${cfs(split.q)} (${day}) is below the ${cfs(OUTFLOW_THRESHOLD_CFS)} at which it starts to raise the water level at Van Sickle Island.`;
      if (split.unexplained < 0) text += ` The listed reservoirs release more (${cfs(split.sum)}): the export pumps and diversions take the difference.`;
    } else {
      text = `Delta outflow ${cfs(split.q)} (${day}) adds ${sft(split.total)} at Van Sickle Island. The listed reservoirs supply ${pct(split.sum / split.q)} of it; the rest comes from elsewhere (rain runoff, uncontrolled rivers).`;
    }
    if (full.length) text += ` At or above the flood-control limit: ${full.join(', ')}.`;
  }
  status.rivers = { level, text };
  const s = $('fc-rivers-summary');
  const p = el('p');
  p.append(chip(level), ' ', status.rivers.text);
  const peakOut = outlook.filter((o) => o.dn > ref && Number.isFinite(o.q)).sort((a, b) => b.q - a.q)[0];
  const p2 = el(
    'p',
    '',
    peakOut
      ? `From CNRFC’s forecasts for Freeport and Vernalis, Delta outflow peaks at about ${cfs(peakOut.q)} on ${dayLabel(peakOut.dn, tz)} (${sft(splitOutflowEffect(peakOut.q, {}).total)} at Van Sickle Island). Water reaches Van Sickle Island about half a day after it enters the Delta.`
      : 'No outflow estimate ahead: CNRFC’s Freeport and Vernalis forecasts or CDEC’s Delta outflow are missing.'
  );
  s.replaceChildren(p, p2);
  const errs = [V.dto.error ? `Delta outflow: ${V.dto.error}` : '', ...V.res.filter((x) => x.release.error).map((x) => `${x.r.name}: ${x.release.error}`)].filter(Boolean);
  if (errs.length) s.append(el('p', 'muted', `Missing: ${errs.join('; ')}`));
  $('fc-res-table').replaceChildren(
    table(
      [
        { label: 'Reservoir (release gauge)' },
        { label: 'Storage', num: true },
        { label: 'Flood-control space used', title: 'Storage ÷ the storage allowed under the flood-control rules (CDEC top of conservation)' },
        { label: 'Release now', num: true },
        { label: 'Travel time' },
        { label: Number.isFinite(ref) ? `Reaching the Delta ${dayLabel(ref, tz)}` : 'Reaching the Delta', num: true, title: 'The release one travel time earlier' },
        { label: 'Share of Delta outflow', num: true },
        { label: 'Water level at Van Sickle', num: true, title: 'The Delta outflow effect, split in proportion to the share of the outflow' },
      ],
      rows,
      { cls: 'fc-res' }
    ),
    el('p', 'table-note', `Daily means, Pacific calendar days. Storage in thousand acre-feet (TAF). The flood-control space is the share of the storage allowed by the flood-control rules now in use: “elevated” from 95%, “high” at or above the limit, when the operator must release more.`)
  );
  $('fc-outlook-table').replaceChildren(
    table(
      [
        { label: 'Day' },
        { label: 'Reservoir releases reaching the Delta', num: true },
        { label: 'Net Delta outflow', num: true },
        { label: 'Not from the reservoirs', num: true },
        { label: 'Outflow effect at Van Sickle', num: true },
        { label: 'of which reservoirs', num: true },
      ],
      orows,
      { cls: 'compact', empty: 'Delta outflow (CDEC DTO) is not available' }
    ),
    el('p', 'table-note', `Ahead of the latest CDEC DTO day, the Delta outflow is that day’s value plus the change in CNRFC’s daily flows at Freeport and Vernalis. Releases are moved forward by their travel time; past the latest reported day each is held at its last value. “Elevated” from +0.2 ft of outflow effect, “high” from +0.5 ft.`)
  );
  renderRiverPoints(V, tz);
}

function renderRiverPoints(V, tz) {
  const rows = V.rivers.map((p, i) => {
    const pt = RIVER_POINTS[i];
    const name = el('span');
    name.append(`${pt.name} `, el('span', 'sub'));
    name.lastChild.append(link(`https://www.cnrfc.noaa.gov/graphicalRVF.php?id=${pt.lid}`, `CNRFC ${pt.lid}`));
    if (p.error) return [name, 'not available', '', ''];
    const fmt = (v) => (pt.what === 'flow' ? cfs(v) : ft(v));
    // Flow: the latest complete daily mean (the instantaneous flow swings with the tide).
    let nowCell = '—';
    if (pt.what === 'flow' && p.obsDaily.dn.length) {
      const k = p.obsDaily.dn.length - 1;
      nowCell = two(fmt(p.obsDaily.v[k]), `daily mean, ${dayLabel(p.obsDaily.dn[k], tz)}`);
    } else if (p.obs.length) {
      const r = p.obs[p.obs.length - 1];
      nowCell = two(fmt(r[1]), fmtDateTime(r[0], tz));
    }
    let peak = null;
    for (const r of p.fc) if (r[0] >= V.now - HOUR && (!peak || r[1] > peak[1])) peak = r;
    return [
      name,
      nowCell,
      peak ? two(fmt(peak[1]), fmtDateTime(peak[0], tz)) : '—',
      p.fc.length ? two(fmt(p.fc[p.fc.length - 1][1]), `${fmtDateTime(p.fc[p.fc.length - 1][0], tz)} · issued ${fmtDateTime(p.issued, tz)}`) : '—',
    ];
  });
  $('fc-river-table').replaceChildren(
    table([{ label: 'Forecast point' }, { label: 'Observed', num: true }, { label: 'Forecast peak from now', num: true }, { label: 'End of forecast', num: true }], rows, { cls: 'compact' }),
    el('p', 'table-note', 'CNRFC forecasts are tidally averaged; at these tidal gauges the observed flow swings with the tide, so the daily mean is shown.')
  );
}

