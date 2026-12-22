// Home tab: the start page. One plot, made for a phone first: the water level at Mallard Island
// (observed, tide only and the CNRFC forecast) above the air pressure at Travis Air Force Base
// (observed and forecast), 1 day before the time of interest and 2 days after it. A box that
// stays in view gives the values at the time of interest, with the mechanisms that contribute
// most to the anomaly; below it are the Forecasting tab's three status boxes and links to the
// other tabs. The calculations are in js/home.js. State: the hash #home[?t=…&view=anomaly].

import { DAY, HOUR, MINUTE, fmtDateTime, fmtDate, wallString, localDateString, parseWallString } from './time.js';
import { makeSeries, mapSeries, interp } from './tides.js';
import { latestObserved, loadObserved, loadPredicted } from './data/load.js';
import { fetchJson } from './data/net.js';
import { themeColors } from './plot.js';
import { plotlyConfig, enableTapInspect, isTouch } from './touch.js';
import { VAN_SICKLE, LEVELS } from './forecast.js';
import { valuesAt, topContributions, mechanismList } from './mechanisms.js';
import { splitAround, mechHash } from './mechpage.js';
import { loadForecastsFor, forecastSnapshot, onForecast, CHIP_TITLES, MODELS, TRAVIS_POINT } from './forecastpage.js';
import { HOME_BEFORE, HOME_AFTER, noonOf, meanPressure, nwsPressure, minusTide, readoutAt, midnights } from './home.js';

export const HOME_HASH = '#home';
const TRAVIS_STATION = 'KSUU'; // NWS observations at Travis Air Force Base
const NWS_OBS_DAYS = 7; // how far back the NWS keeps station observations
const LUNAR_DAY = 24 * HOUR + 50 * MINUTE;

const $ = (id) => document.getElementById(id);
let host = null; // { ready, sites(), tz(), openForecast(id), openMech(hash) }
let wired = false;
let busy = 0;
let D = null; // the loaded data
let focus = NaN; // the time of interest in the readout (moves with taps and clicks)
let hoverT = NaN; // desktop: the time under the mouse, shown in the readout meanwhile
let split = null; // { dec, cfg } from the Mechanisms tab's calculation
let resizeTimer = 0;

// ---------------------------------------------------------------------------
// State in the hash
// ---------------------------------------------------------------------------

export function isHomeHash(hash = location.hash) {
  return hash === HOME_HASH || hash.startsWith(HOME_HASH + '?');
}

function readState() {
  const q = new URLSearchParams(isHomeHash() ? location.hash.slice(HOME_HASH.length + 1) : '');
  const t = q.get('t') ? Date.parse(q.get('t')) : NaN;
  return { t: Number.isFinite(t) ? t : null, view: q.get('view') === 'anomaly' ? 'anomaly' : 'level' };
}

/** The hash for a state (omitting defaults). */
export function homeHash(s = readState()) {
  const q = new URLSearchParams();
  if (s.t != null) q.set('t', new Date(s.t).toISOString().slice(0, 16) + 'Z');
  if (s.view === 'anomaly') q.set('view', 'anomaly');
  const qs = q.toString().replace(/%3A/gi, ':');
  return HOME_HASH + (qs ? '?' + qs : '');
}

function writeState(s) {
  history.replaceState(null, '', location.pathname + location.search + homeHash(s));
}

// ---------------------------------------------------------------------------
// Showing the tab
// ---------------------------------------------------------------------------

/** Show the tab (called by main.js whenever it becomes visible). */
export function showHome(h) {
  host = h;
  wire();
  const s = readState();
  syncControls(s);
  if (!D || D.stateKey !== key(s) || (s.t == null && Date.now() - D.loadedAt > 10 * MINUTE)) refresh();
  else draw();
}

/** Redraw the plot (theme change) without reloading. */
export function redrawHome() {
  if (host && D && !$('page-home').hidden) draw();
}

/** Reload when following the latest reading (auto refresh). */
export function homeStale() {
  return !!host && !$('page-home').hidden && readState().t == null && D && Date.now() - D.loadedAt > 10 * MINUTE;
}

const key = (s) => String(s.t);

function wire() {
  if (wired) return;
  wired = true;
  for (const b of document.querySelectorAll('[data-home-view]')) {
    b.addEventListener('click', () => {
      const s = { ...readState(), view: b.dataset.homeView };
      writeState(s);
      syncControls(s);
      draw();
    });
  }
  $('home-date').addEventListener('change', () => {
    const v = $('home-date').value;
    if (!v) return;
    const t = noonOf(v, host.tz());
    // Today or later: back to the latest reading, which has the forecast.
    const s = { ...readState(), t: t > Date.now() ? null : t };
    writeState(s);
    syncControls(s);
    refresh();
  });
  $('home-latest').addEventListener('click', () => {
    const s = { ...readState(), t: null };
    writeState(s);
    syncControls(s);
    refresh();
  });
  $('home-readout').addEventListener('click', (e) => {
    const a = e.target.closest('[data-mech-at]');
    if (!a) return;
    e.preventDefault();
    host.openMech(mechHash({ t: Number(a.dataset.mechAt), days: 14, coef: 'report', flood: null }));
  });
  onForecast(() => {
    if ($('page-home').hidden) return;
    renderBoxes();
    if (D && D.live) {
      applyForecast();
      draw();
    }
  });
  window.addEventListener('resize', () => {
    if ($('page-home').hidden || !D) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(draw, 150);
  });
}

function syncControls(s) {
  for (const b of document.querySelectorAll('[data-home-view]')) b.setAttribute('aria-pressed', String(b.dataset.homeView === s.view));
  $('home-latest').hidden = s.t == null;
  if (host) {
    $('home-date').max = localDateString(Date.now(), host.tz());
    $('home-date').value = s.t != null ? localDateString(s.t, host.tz()) : '';
  }
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

/** Observed sea-level pressure at Travis: NWS observations for the past week, else the model analysis. */
async function loadPressure(t0, t1) {
  const now = Date.now();
  if (t1 > now - NWS_OBS_DAYS * DAY && t0 > now - NWS_OBS_DAYS * DAY - 2 * DAY) {
    const url = `https://api.weather.gov/stations/${TRAVIS_STATION}/observations?start=${new Date(t0).toISOString().slice(0, 19)}Z&end=${new Date(Math.min(t1, now)).toISOString().slice(0, 19)}Z`;
    const s = nwsPressure(await fetchJson(url, { label: `NWS observations, Travis Air Force Base (${TRAVIS_STATION})`, timeoutMs: 20000 }));
    if (s.length) return { series: s, label: 'Observed, Travis AFB' };
  }
  const day = (t) => new Date(t).toISOString().slice(0, 10);
  const url =
    `https://historical-forecast-api.open-meteo.com/v1/forecast?latitude=${TRAVIS_POINT.lat}&longitude=${TRAVIS_POINT.lon}` +
    `&hourly=pressure_msl&start_date=${day(t0)}&end_date=${day(Math.min(t1, now))}&timezone=GMT`;
  const j = await fetchJson(url, { label: 'Open-Meteo pressure, Travis Air Force Base' });
  const rows = j.hourly.time.map((s, i) => [Date.parse(s + 'Z'), j.hourly.pressure_msl[i]]).filter((r) => typeof r[1] === 'number' && r[0] <= now);
  return { series: makeSeries(rows), label: 'Travis AFB, model analysis', model: true };
}

export async function refresh() {
  if (!host) return;
  const token = ++busy;
  const s = readState();
  $('home-plot').classList.add('is-loading');
  await host.ready;
  const tz = host.tz();
  const site = host.sites().find((x) => x.id === VAN_SICKLE.siteId);
  let T = s.t;
  let latest = NaN;
  if (T == null) {
    const r = await latestObserved(site);
    latest = r.t;
    T = Number.isFinite(r.t) ? r.t : Date.now();
  }
  const live = s.t == null;
  const t0 = T - HOME_BEFORE;
  const t1 = T + HOME_AFTER;
  const offset = site.datumOffset ? site.datumOffset.value : 0;
  const [obs, pred, press] = await Promise.all([
    loadObserved(site, t0 - HOUR, t1).catch((e) => ({ series: makeSeries([]), error: e })),
    loadPredicted(site, t0 - HOUR, t1 + HOUR).catch((e) => ({ curve: makeSeries([]), events: [], error: e })),
    loadPressure(t0 - HOUR, t1).catch((e) => ({ series: null, error: e })),
  ]);
  if (token !== busy) return;
  const lastObs = obs.series.length ? obs.series.t[obs.series.length - 1] : NaN;
  D = {
    stateKey: key(s),
    loadedAt: Date.now(),
    live,
    T,
    t0,
    t1,
    lastObs,
    obs: obs.series,
    tide: mapSeries(pred.curve, (_t, v) => v + offset),
    events: pred.events.map((e) => ({ ...e, v: e.v + offset })),
    pObs: press.series,
    pLabel: press.label || 'Observed, Travis AFB',
    pModel: !!press.model,
    fc: null,
    pFc: null,
    errors: { obs: obs.error, pred: pred.error, press: press.error },
  };
  focus = live && Number.isFinite(lastObs) ? lastObs : T;
  hoverT = NaN;
  split = null;
  $('home-sub').textContent =
    `${VAN_SICKLE.gauge} gauge (CDEC MAL) · air pressure at Travis AFB · ` + (live ? `latest reading ${fmtDateTime(Number.isFinite(latest) ? latest : lastObs, tz)}` : `${fmtDate(T, tz)}, noon`);
  $('home-plot').classList.remove('is-loading');
  if (live) applyForecast();
  draw();
  renderBoxes();
  renderMore();
  if (live) loadForecastsFor(host);
  // The split takes a few more downloads (San Francisco, Monterey, Delta outflow).
  splitAround(site, focus)
    .then((r) => {
      if (token !== busy) return;
      split = r;
      renderReadout();
      renderMore();
    })
    .catch((e) => {
      console.error(e);
      if (token === busy) split = { error: e.message };
      renderReadout();
    });
}

/** Take the CNRFC forecast and the forecast pressure from the Forecasting tab's data. */
function applyForecast() {
  const f = forecastSnapshot();
  if (f.level && f.level.fc) D.fc = makeSeries(f.level.fc);
  if (f.weather && f.weather.travis) D.pFc = meanPressure(f.weather.travis, MODELS.map((m) => m.key));
  if (D.pFc && D.pObs && D.pObs.length) {
    // The forecast line starts where the observations end.
    const end = D.pObs.t[D.pObs.length - 1];
    const rows = [];
    for (let i = 0; i < D.pFc.length; i++) if (D.pFc.t[i] >= end - HOUR) rows.push([D.pFc.t[i], D.pFc.v[i]]);
    D.pFc = makeSeries(rows);
  }
  if (D.fc && Number.isFinite(D.lastObs)) {
    const rows = [];
    for (let i = 0; i < D.fc.length; i++) if (D.fc.t[i] >= D.lastObs - HOUR) rows.push([D.fc.t[i], D.fc.v[i]]);
    D.fc = makeSeries(rows);
  }
}

// ---------------------------------------------------------------------------
// Readout box
// ---------------------------------------------------------------------------

const f2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '—');
const sf2 = (v) => (Number.isFinite(v) ? `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}` : '—');
const f0 = (v) => (Number.isFinite(v) ? v.toFixed(0) : '—');

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function stat(label, value, unit, sub, cls = '') {
  const d = el('div', `home-stat ${cls}`.trim());
  const v = el('div', 'home-stat-value');
  v.append(value, el('span', 'home-stat-unit', unit));
  d.append(el('div', 'home-stat-label', label), v, el('div', 'home-stat-sub', sub));
  return d;
}

function renderReadout() {
  const box = $('home-readout');
  if (!D) return;
  const tz = host.tz();
  const t = Number.isFinite(hoverT) ? hoverT : focus;
  const r = readoutAt(t, D);
  const which =
    Math.abs(t - D.lastObs) < 10 * MINUTE ? 'latest reading' : r.levelKind === 'forecast' ? 'forecast' : r.levelKind === 'observed' ? 'observed' : t > D.lastObs ? 'tide only' : 'no reading';
  const head = el('div', 'home-readout-time');
  head.append(el('b', '', fmtDateTime(t, tz)), ` · ${which}`);
  const stats = el('div', 'home-stats');
  stats.append(
    stat('Water level', f2(r.level), ' ft', `tide only ${f2(r.tide)} ft`, 'is-level'),
    stat('Anomaly', sf2(r.anomaly), ' ft', r.levelKind === 'forecast' ? 'forecast − tide' : 'observed − tide', 'is-anomaly'),
    stat('Barometer', f0(r.pressure), ' mb', `Travis AFB${r.pressureKind === 'forecast' ? ', forecast' : r.pressureKind && D.pModel ? ', model' : ''}`, 'is-pressure'),
  );
  box.replaceChildren(head, stats, contributionsLine(t, r));
}

/** "Contributions to anomaly: Delta outflow (62%), Air pressure (25%) ›" */
function contributionsLine(t, r) {
  const p = el('p', 'home-contrib');
  if (r.levelKind !== 'observed') {
    p.textContent = 'Contributions to anomaly: worked out for observed readings only.';
    return p;
  }
  if (!split) {
    p.textContent = 'Contributions to anomaly: working out…';
    return p;
  }
  if (split.error || !split.dec) {
    p.textContent = 'Contributions to anomaly: could not be worked out.';
    return p;
  }
  const row = valuesAt(split.dec, t);
  const top = topContributions(row, mechanismList(split.cfg));
  const a = el('a', 'home-contrib-link');
  a.href = '#mech';
  a.dataset.mechAt = String(row ? row.t : t);
  a.title = 'Open the Mechanisms tab at this time';
  if (!top.length) {
    a.textContent = `Contributions to anomaly: not split at this time (missing ${row && row.missing ? row.missing.join(', ') : 'data'}) ›`;
  } else {
    a.append('Contributions to anomaly: ', el('b', '', top.map((c) => `${c.name} (${Math.round(c.share * 100)}%)`).join(', ')), ' ›');
  }
  p.append(a);
  return p;
}

// ---------------------------------------------------------------------------
// Plot
// ---------------------------------------------------------------------------

function xyOf(series, tz, t0, t1, fn = (v) => v, maxGap = 2 * HOUR) {
  const x = [];
  const y = [];
  if (!series) return { x, y };
  let prev = NaN;
  for (let i = 0; i < series.length; i++) {
    const t = series.t[i];
    if (t < t0 || t > t1) continue;
    if (t - prev > maxGap) {
      x.push(wallString(prev + 1, tz));
      y.push(null);
    }
    x.push(wallString(t, tz));
    y.push(fn(series.v[i], t));
    prev = t;
  }
  return { x, y };
}

function draw() {
  if (!D || !host || !window.Plotly) return;
  const tz = host.tz();
  const c = themeColors();
  const anom = readState().view === 'anomaly';
  const phone = window.innerWidth <= 700;
  const node = $('home-plot');
  const { t0, t1 } = D;
  const tr = [];
  const line = (name, xy, color, o = {}) => ({ type: 'scatter', mode: 'lines', name, x: xy.x, y: xy.y, line: { color, width: o.width || 2, dash: o.dash || 'solid' }, xaxis: 'x', yaxis: o.yaxis || 'y', hoverinfo: 'none', showlegend: o.legend !== false, connectgaps: false });
  if (anom) {
    tr.push(line('Anomaly, observed', xyOf(minusTide(D.obs, D.tide), tz, t0, t1), c.anomaly, { width: 2.4 }));
    if (D.fc) tr.push(line('Anomaly, forecast', xyOf(minusTide(D.fc, D.tide, 90 * MINUTE), tz, t0, t1), c.anomaly, { dash: 'dash' }));
  } else {
    tr.push(line('Tide only', xyOf(D.tide, tz, t0, t1), c.pred, { width: 1.5 }));
    tr.push(line('Observed', xyOf(D.obs, tz, t0, t1), c.obs, { width: 2.6 }));
    if (D.fc) tr.push(line('Forecast (CNRFC)', xyOf(D.fc, tz, t0, t1), c.obs, { dash: 'dash' }));
  }
  tr.push(line(D.pModel ? 'Barometer (model)' : 'Barometer', xyOf(D.pObs, tz, t0, t1), c.pressure, { yaxis: 'y2', width: 2 }));
  if (D.pFc) tr.push(line('Barometer forecast', xyOf(D.pFc, tz, t0, t1), c.pressure, { yaxis: 'y2', dash: 'dash' }));

  // The bullseye: rings at the time of interest on both panels.
  const r = readoutAt(focus, D);
  const fx = wallString(focus, tz);
  const yTop = anom ? r.anomaly : r.level;
  const ring = (y, yaxis, color) => [
    { type: 'scatter', mode: 'markers', x: [fx], y: [y], xaxis: 'x', yaxis, marker: { size: 22, color: 'rgba(0,0,0,0)', line: { color, width: 2 } }, hoverinfo: 'none', showlegend: false },
    { type: 'scatter', mode: 'markers', x: [fx], y: [y], xaxis: 'x', yaxis, marker: { size: 7, color }, hoverinfo: 'none', showlegend: false },
  ];
  if (Number.isFinite(yTop)) tr.push(...ring(yTop, 'y', anom ? c.anomaly : c.obs));
  if (Number.isFinite(r.pressure)) tr.push(...ring(r.pressure, 'y2', c.pressure));

  const shapes = [];
  const annotations = [];
  // Day lines and labels, so the day is easy to read at a glance.
  const days = midnights(t0, t1, tz);
  days.forEach((m, i) => {
    const a = Math.max(m, t0);
    const b = Math.min(i + 1 < days.length ? days[i + 1] : t1, t1);
    if (m > t0) shapes.push({ type: 'line', xref: 'x', yref: 'paper', x0: wallString(m, tz), x1: wallString(m, tz), y0: 0, y1: 1, line: { color: c.axis, width: 1 }, layer: 'below' });
    if (b - a > 4 * HOUR) {
      annotations.push({ xref: 'x', yref: 'paper', x: wallString((a + b) / 2, tz), y: 1, yanchor: 'bottom', text: `<b>${fmtDate((a + b) / 2, tz)}</b>`, showarrow: false, font: { size: phone ? 12 : 13, color: c.text } });
    }
  });
  // After the last reading: shaded as the future.
  if (Number.isFinite(D.lastObs) && D.lastObs < t1) {
    shapes.push({ type: 'rect', xref: 'x', yref: 'paper', x0: wallString(Math.max(D.lastObs, t0), tz), x1: wallString(t1, tz), y0: 0, y1: 1, fillcolor: c.future, line: { width: 0 }, layer: 'below' });
  }
  // The time of interest: a dashed line through both panels.
  shapes.push({ type: 'line', xref: 'x', yref: 'paper', x0: fx, x1: fx, y0: 0, y1: 1, line: { color: c.text, width: 1.5, dash: 'dash' } });
  if (anom) shapes.push({ type: 'line', xref: 'paper', yref: 'y', x0: 0, x1: 1, y0: 0, y1: 0, line: { color: c.axis, width: 1 } });

  const height = phone ? Math.max(380, Math.min(520, Math.round(window.innerHeight * 0.56))) : 560;
  const layout = {
    height,
    margin: { l: phone ? 40 : 56, r: phone ? 8 : 16, t: 26, b: phone ? 64 : 56 },
    paper_bgcolor: c.surface,
    plot_bgcolor: c.surface,
    font: { family: c.font, color: c.text2, size: phone ? 12 : 13 },
    showlegend: true,
    legend: { orientation: 'h', x: 0, y: -0.1, yanchor: 'top', font: { size: phone ? 11 : 12, color: c.text2 }, itemclick: 'toggle', itemdoubleclick: false },
    hovermode: isTouch() ? false : 'x',
    dragmode: isTouch() ? false : 'pan',
    xaxis: {
      type: 'date',
      range: [wallString(t0, tz), wallString(t1, tz)],
      ...hourTicks(t0, t1, tz, phone),
      tickfont: { size: phone ? 11 : 12, color: c.text2 },
      gridcolor: c.grid,
      linecolor: c.axis,
      showspikes: !isTouch(),
      spikemode: 'across',
      spikethickness: 1,
      spikecolor: c.text2,
      spikedash: 'dot',
      anchor: 'y2',
    },
    yaxis: {
      domain: [0.36, 1],
      title: { text: anom ? 'Anomaly (ft)' : 'ft NAVD88', font: { size: 11, color: c.text2 } },
      gridcolor: c.grid,
      zeroline: false,
      fixedrange: true,
      tickformat: '.1f',
      tickfont: { size: phone ? 11 : 12, color: c.obs },
    },
    yaxis2: {
      domain: [0, 0.28],
      title: { text: 'mb', font: { size: 11, color: c.text2 } },
      gridcolor: c.grid,
      zeroline: false,
      fixedrange: true,
      nticks: 4,
      tickfont: { size: phone ? 11 : 12, color: c.pressure },
    },
    shapes,
    annotations,
  };
  window.Plotly.react(node, tr, layout, plotlyConfig({ responsive: true, displaylogo: false, scrollZoom: true, modeBarButtonsToRemove: ['select2d', 'lasso2d', 'autoScale2d'] }));
  enableTapInspect(node, { onTap: (x) => setFocusFromAxis(x) });
  if (!node.dataset.homeWired) {
    node.dataset.homeWired = '1';
    // Desktop: the readout follows the mouse, and a click moves the time of interest.
    node.on('plotly_hover', (e) => {
      const p = e.points && e.points[0];
      if (!p) return;
      hoverT = parseWallString(String(p.x), host.tz());
      renderReadout();
    });
    node.on('plotly_unhover', () => {
      hoverT = NaN;
      renderReadout();
    });
    node.on('plotly_click', (e) => {
      const p = e.points && e.points[0];
      if (p) setFocus(parseWallString(String(p.x), host.tz()));
    });
  }
  renderReadout();
}

/** Hour ticks: every 6 h as "6a", "12p" on a phone, every 3 h as "3 AM" on larger screens. */
function hourTicks(t0, t1, tz, phone) {
  const step = phone ? 6 : 3;
  const vals = [];
  const text = [];
  for (const m of midnights(t0 - DAY, t1, tz)) {
    for (let h = 0; h < 24; h += step) {
      const t = m + h * HOUR; // ignores the daylight-saving shift, which falls at 2 AM
      if (t < t0 || t > t1) continue;
      vals.push(wallString(t, tz));
      const h12 = h % 12 === 0 ? 12 : h % 12;
      text.push(phone ? (h === 0 ? '' : `${h12}${h < 12 ? 'a' : 'p'}`) : `${h12} ${h < 12 ? 'AM' : 'PM'}`);
    }
  }
  return { tickmode: 'array', tickvals: vals, ticktext: text };
}

/** A tap: x is the axis value (wall-clock ms, as Plotly reads the wall strings). */
function setFocusFromAxis(x) {
  const wall = new Date(x).toISOString().slice(0, 19).replace('T', ' ');
  setFocus(parseWallString(wall, host.tz()));
}

function setFocus(t) {
  if (!Number.isFinite(t) || !D) return;
  focus = Math.min(Math.max(t, D.t0), D.t1);
  hoverT = NaN;
  draw();
}

// ---------------------------------------------------------------------------
// Below the plot: the three forecast boxes and a line from each other tab
// ---------------------------------------------------------------------------

function renderBoxes() {
  const grid = $('home-fc');
  const live = !D || D.live;
  $('home-fc-note').hidden = live;
  const f = forecastSnapshot();
  const boxes = Object.keys(CHIP_TITLES).map((k) => {
    const s = f.status[k];
    const lvl = s ? s.level : -1;
    const b = el('button', `fc-status lvl-edge-${lvl >= 0 ? LEVELS[lvl].key : 'none'}`);
    b.type = 'button';
    const head = el('div', 'fc-status-head');
    const chip = el('span', `lvl lvl-${lvl >= 0 ? LEVELS[lvl].key : 'none'}`, lvl >= 0 ? LEVELS[lvl].word : s ? 'No data' : '');
    head.append(el('span', 'fc-status-title', CHIP_TITLES[k]), s ? chip : el('span', 'muted', 'loading…'));
    b.append(head, el('p', 'fc-status-text', s ? s.text : ''));
    b.addEventListener('click', () => host.openForecast(`fc-${k}`));
    return b;
  });
  grid.replaceChildren(...boxes);
}

/** The Explorer and Mechanisms lines: the change over one tidal cycle, the split's top part. */
function renderMore() {
  if (!D) return;
  const ip = (s, t) => interp(s, t, 20 * MINUTE);
  const T = Number.isFinite(D.lastObs) && D.live ? D.lastObs : focus;
  const dObs = ip(D.obs, T) - ip(D.obs, T - LUNAR_DAY);
  const dTide = interp(D.tide, T, 30 * MINUTE) - interp(D.tide, T - LUNAR_DAY, 30 * MINUTE);
  $('home-more-explorer').textContent = Number.isFinite(dObs)
    ? `Since one tidal cycle earlier (24 h 50 min), the water level changed ${sf2(dObs)} ft; the tide alone ${sf2(dTide)} ft.`
    : 'Compare the water level with one tidal cycle earlier, cycle by cycle.';
  const row = split && split.dec ? valuesAt(split.dec, T) : null;
  const top = row ? topContributions(row, mechanismList(split.cfg), { max: 1 }) : [];
  $('home-more-mech').textContent = top.length
    ? `The anomaly of ${sf2(row.anomaly)} ft is mostly ${top[0].name.toLowerCase()} (${sf2(top[0].value)} ft).`
    : 'What raises or lowers the water level: air pressure, the ocean, Delta outflow.';
}
