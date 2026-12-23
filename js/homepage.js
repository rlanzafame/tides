// Home tab: the start page, made for a phone first.
//  - A header box (title, gauge and latest reading; tap for details).
//  - A sticky box with the controls (Level / Anomaly, Covariate, calendar, "I'm Old") and the
//    readout: the values at the bullseye.
//  - The plot: water level at Mallard Island (observed, tide only, CNRFC forecast) above a
//    covariate (barometer at Travis AFB by default). The bullseye and the dashed line stay fixed
//    in the middle; dragging slides the data behind it (js/slideplot.js). Several days are
//    loaded on each side, and more as the window nears the loaded start.
//  - Below it, the Mechanisms tab's split at each high tide, sliding with the main plot.
//  - The Forecasting tab's three status boxes and a line from each other tab.
// The calculations are in js/home.js and js/slidewindow.js. State: #home[?t=…&view=…&cov=…].

import { DAY, HOUR, MINUTE, fmtDate, wallString, localDateString, zonedParts } from './time.js';
import { makeSeries, mapSeries, interp } from './tides.js';
import { latestObserved, loadObserved, loadPredicted, loadCovariate } from './data/load.js';
import { fetchJson } from './data/net.js';
import { themeColors, moonIcon } from './plot.js';
import { moonPhases } from './moon.js';
import { mechColors } from './mechplot.js';
import { plotlyConfig, isTouch } from './touch.js';
import { VAN_SICKLE, LEVELS } from './forecast.js';
import { valuesAt, topContributions, mechanismList, highTideBreakdown } from './mechanisms.js';
import { splitAround, mechHash } from './mechpage.js';
import { loadForecastsFor, forecastSnapshot, onForecast, CHIP_TITLES, MODELS, TRAVIS_POINT } from './forecastpage.js';
import { noonOf, meanPressure, nwsPressure, minusTide, readoutAt } from './home.js';
import { forwardLimits, mergeSeries, mergeRows } from './slidewindow.js';
import { createSlidePlot } from './slideplot.js';
import { classifyEvents, phaseAt } from './tides.js';
import { compareMapper, clampCycles, cyclesForLag, MAX_CYCLES, shiftedSeries, ddhhmm, RD_VIEWS, nextView, readoutDiff } from './cyclecompare.js';
import { loadWindForecast, loadOutflowInflows, joinAtLastObs, outflowForecastSeries } from './covforecast.js';
import { anomalyAt, anomalySeries, getAveraging, setAveraging, onAveragingChange, averagingPicker, avgInfo, DEFAULT_AVG } from './smoothing.js';

export const HOME_HASH = '#home';
const TRAVIS_STATION = 'KSUU'; // NWS observations at Travis Air Force Base
const NWS_OBS_DAYS = 7; // how far back the NWS keeps station observations
const LUNAR_DAY = 24 * HOUR + 50 * MINUTE;
const CHUNK = 3 * DAY; // data loaded at a time on the past side
const TIDE_AHEAD = 10 * DAY; // tide only, loaded ahead of the latest reading

/** The covariates the lower panel can show. */
export const HOME_COVARIATES = [
  { key: 'pressure', name: 'Barometer', unit: 'mb', axis: 'mb', sub: 'Travis AFB', color: 'pressure', decimals: 0 },
  { key: 'outflow', name: 'Delta outflow', unit: 'cfs', axis: 'kcfs', sub: 'CDEC DTO, daily', color: 'outflow', decimals: 0, scale: 1e-3 },
  { key: 'wind', name: 'Wind', unit: 'mph', axis: 'mph', sub: 'Mallard Island', color: 'wind', decimals: 0 },
  { key: 'coastal', name: 'Coastal anomaly', unit: 'ft', axis: 'ft', sub: 'Monterey, 25 h mean', color: 'coastal', decimals: 2 },
];
const COV = Object.fromEntries(HOME_COVARIATES.map((c) => [c.key, c]));

/** Short cause names for the one-line "Anomaly: …" readout. */
const SHORT = { coastal: 'Coast', ocean: 'Ocean', pressure: 'Barometer', outflow: 'Outflow', unexplained: 'Unexplained' };

const $ = (id) => document.getElementById(id);
let host = null; // { ready, sites(), tz(), openForecast(id), openMech(hash) }
let wired = false;
let busy = 0;
let D = null; // the loaded data
let mainSp = null; // the sliding main plot
let splitSp = null; // the sliding split plot
let lastWidth = 0;

// ---------------------------------------------------------------------------
// State in the hash
// ---------------------------------------------------------------------------

export function isHomeHash(hash = location.hash) {
  return hash === HOME_HASH || hash.startsWith(HOME_HASH + '?') || isFocusHash(hash);
}

/** #focus (from the short …/focus address) opens Home in Focused View (js/oldmode.js). */
export function isFocusHash(hash = location.hash) {
  return hash === '#focus' || hash.startsWith('#focus?');
}

/**
 * readoutAt with the anomaly ΔH averaged by the shared setting (js/smoothing.js): the same filter
 * at t and at t−Δt, so ΔH Δt is the difference of two averaged values. anomalyRaw keeps the
 * unaveraged value.
 */
function readAt(t, d) {
  const r = readoutAt(t, d);
  const mode = getAveraging();
  if (mode === 'raw' || !r.levelKind) return { ...r, anomalyRaw: r.anomaly };
  const a = r.levelKind === 'observed' ? anomalyAt(d.obs, d.tide, t, mode) : anomalyAt(d.fc, d.tide, t, mode, 90 * MINUTE);
  return { ...r, anomaly: a, anomalyRaw: r.anomaly };
}

function readState() {
  const q = new URLSearchParams(isHomeHash() ? location.hash.slice(HOME_HASH.length + 1) : '');
  const t = q.get('t') ? Date.parse(q.get('t')) : NaN;
  const cov = COV[q.get('cov')] ? q.get('cov') : 'pressure';
  // Compare Cycles (tide-phase matching): dt=phase (1 tidal day back) or dt=phase<n> (n tidal
  // days back); absent: off. Old links with dt=<minutes> (a fixed Δt) open at the nearest n.
  const dtq = q.get('dt') || '';
  const pm = /^phase(\d*)$/.exec(dtq);
  const dtMin = Number(dtq);
  const dt = pm
    ? { kind: 'phase', n: clampCycles(pm[1] || 1) }
    : dtq && Number.isFinite(dtMin) && dtMin >= 60
      ? { kind: 'phase', n: cyclesForLag(dtMin * MINUTE) }
      : null;
  return { t: Number.isFinite(t) ? t : null, view: q.get('view') === 'anomaly' ? 'anomaly' : 'level', cov, dt };
}

/** The hash for a state (omitting defaults). */
export function homeHash(s = readState()) {
  const q = new URLSearchParams();
  if (s.t != null) q.set('t', new Date(s.t).toISOString().slice(0, 16) + 'Z');
  if (s.view === 'anomaly') q.set('view', 'anomaly');
  if (s.cov && s.cov !== 'pressure') q.set('cov', s.cov);
  if (s.dt) q.set('dt', s.dt.n > 1 ? `phase${s.dt.n}` : 'phase');
  if (getAveraging() !== DEFAULT_AVG) q.set('avg', getAveraging());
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
  // A link's averaging (avg=raw|ema1|ema3|mean25) becomes the shared setting.
  const avgQ = isHomeHash() ? new URLSearchParams(location.hash.slice(HOME_HASH.length + 1)).get('avg') : null;
  if (avgQ) setAveraging(avgQ);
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
  // Averaging of ΔH: a compact picker next to the H/ΔH button; shared with the Explorer,
  // Focused View and Settings. A change redraws and updates the link.
  $('home-dh').after(averagingPicker({ id: 'home-avg', className: 'home-btn home-avg' }));
  onAveragingChange(() => {
    if ($('page-home').hidden) return;
    writeState(readState());
    if (D) draw();
  });
  // H ↔ ΔH: one button toggles the upper panel between the water level and the anomaly.
  $('home-dh').addEventListener('click', () => {
    const cur = readState();
    const s = { ...cur, view: cur.view === 'anomaly' ? 'level' : 'anomaly' };
    writeState(s);
    syncControls(s);
    draw();
  });
  wireCompare();
  // Calendar: the icon opens the date picker straight away (the browser's own calendar), with
  // a small box under the icon holding the date field and "Reset to most recent".
  const pop = $('home-cal-pop');
  const openPicker = () => {
    const inp = $('home-date');
    try {
      if (typeof inp.showPicker === 'function') inp.showPicker();
      else inp.focus({ preventScroll: true });
    } catch {
      inp.focus({ preventScroll: true });
    }
  };
  $('home-cal').addEventListener('click', (e) => {
    e.stopPropagation();
    const opening = pop.hidden;
    pop.hidden = !opening;
    $('home-cal').setAttribute('aria-expanded', String(opening));
    if (opening) openPicker(); // in the same tap, so the browser allows it
  });
  // Close on a tap elsewhere; a tap anywhere in the calendar box or on the icon (or its
  // picture) keeps it open. Closing a phone's own calendar can send a stray click to the
  // page itself (html/body), which must not shut the box straight after it opened.
  document.addEventListener('click', (e) => {
    const inCal = e.target instanceof Element && e.target.closest('.home-cal-wrap');
    if (!pop.hidden && !inCal && e.target !== document.documentElement && e.target !== document.body) {
      pop.hidden = true;
      $('home-cal').setAttribute('aria-expanded', 'false');
    }
  });
  $('home-date').addEventListener('change', () => {
    const v = $('home-date').value;
    if (!v) return;
    const t = noonOf(v, host.tz());
    // Today or later: back to the latest reading, which has the forecast.
    const s = { ...readState(), t: t > Date.now() ? null : t };
    writeState(s);
    syncControls(s);
    pop.hidden = true;
    refresh();
  });
  $('home-latest').addEventListener('click', () => {
    const s = { ...readState(), t: null };
    writeState(s);
    syncControls(s);
    pop.hidden = true;
    refresh();
  });
  $('home-readout').addEventListener('click', (e) => {
    const a = e.target.closest('[data-mech-at]');
    if (!a) return;
    e.preventDefault();
    host.openMech(mechHash({ t: Number(a.dataset.mechAt), days: 14, coef: 'report', flood: null }));
  });
  // Header box: tap for the details.
  $('home-header').addEventListener('click', () => {
    renderDetails();
    $('home-details').showModal();
  });
  $('home-details-close').addEventListener('click', () => $('home-details').close());
  // Covariate picker.
  $('home-cov').addEventListener('click', () => {
    renderPicker();
    $('home-cov-dialog').showModal();
    const sel = $('home-cov-list').querySelector('[aria-checked="true"]');
    if (sel) sel.scrollIntoView({ block: 'center' });
  });
  $('home-cov-close').addEventListener('click', () => $('home-cov-dialog').close());
  for (const dlg of [$('home-cov-dialog'), $('home-details')]) {
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close(); // a tap outside the box
    });
  }
  // "I'm Old": a larger, simpler mode (built separately); this only asks for it.
  $('home-old').addEventListener('click', () => {
    if (typeof window.openOldMode === 'function') window.openOldMode();
    window.dispatchEvent(new CustomEvent('oldmode:open'));
  });
  onForecast(() => {
    if ($('page-home').hidden) return;
    renderBoxes();
    if (D && D.live) {
      applyForecast();
      draw();
    }
  });
  // Only a change of width redraws: on a phone the height changes whenever the address bar
  // shows or hides while scrolling, and the plot must not jump then.
  lastWidth = window.innerWidth;
  let timer = 0;
  window.addEventListener('resize', () => {
    if ($('page-home').hidden || !D) return;
    if (window.innerWidth === lastWidth) return;
    lastWidth = window.innerWidth;
    clearTimeout(timer);
    timer = setTimeout(draw, 150);
  });
}

function syncControls(s) {
  const anom = s.view === 'anomaly';
  $('home-dh').setAttribute('aria-pressed', String(anom));
  $('home-dh-sym').textContent = anom ? 'ΔH' : 'H';
  $('home-dh-word').textContent = anom ? 'Anomaly' : 'Water level';
  $('home-dt').setAttribute('aria-pressed', String(!!s.dt));
  $('home-latest').disabled = s.t == null;
  $('home-cal').classList.toggle('is-set', s.t != null);
  $('home-cov-name').textContent = COV[s.cov].name;
  if (host) {
    $('home-date').max = localDateString(Date.now(), host.tz());
    $('home-date').value = s.t != null ? localDateString(s.t, host.tz()) : '';
  }
}

// ---------------------------------------------------------------------------
// Time formats (24 h, short)
// ---------------------------------------------------------------------------

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n) => String(n).padStart(2, '0');
/** "13:40 Tue" */
function hmDay(t, tz) {
  if (!Number.isFinite(t)) return '—';
  const z = zonedParts(t, tz);
  return `${p2(z.hour)}:${p2(z.minute)} ${WD[z.weekday]}`;
}
/** "13:40 Tue 22 Dec" */
function hmDate(t, tz) {
  if (!Number.isFinite(t)) return '—';
  const z = zonedParts(t, tz);
  return `${p2(z.hour)}:${p2(z.minute)} ${WD[z.weekday]} ${z.day} ${MO[z.month - 1]}`;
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

const empty = () => makeSeries([]);

/**
 * Load one chunk: observed [a, b], tide only [a, tideTo], pressure, outflow and wind [a, b].
 * The split (several more downloads) follows separately.
 */
async function loadChunk(site, a, b, tideTo = b) {
  const cv = site.covariates || {};
  const [obs, pred, press, outflow, wind] = await Promise.all([
    loadObserved(site, a - HOUR, b).catch((e) => ({ series: empty(), error: e })),
    loadPredicted(site, a - HOUR, tideTo + HOUR).catch((e) => ({ curve: empty(), events: [], error: e })),
    loadPressure(a - HOUR, b).catch((e) => ({ series: null, error: e })),
    cv.outflow ? loadCovariate(cv.outflow, a - DAY, b).catch((e) => ({ series: null, error: e })) : { series: null, error: new Error('no outflow source') },
    cv.wind ? loadCovariate(cv.wind, a - HOUR, b).catch((e) => ({ series: null, error: e })) : { series: null, error: new Error('no wind source') },
  ]);
  return { obs, pred, press, outflow, wind };
}

/** Covariate status after loading: { ok, reason }. */
function covStatus(r, what) {
  if (!r) return { ok: false, reason: 'loading…' };
  if (r.series && r.series.length) return { ok: true };
  return { ok: false, reason: r.error ? `${what} could not be loaded (${shortErr(r.error)})` : `${what} has no data for these days` };
}
const shortErr = (e) => String((e && e.message) || e).slice(0, 80);

export async function refresh() {
  if (!host) return;
  const token = ++busy;
  const s = readState();
  $('home-plot').classList.add('is-loading');
  await host.ready;
  const site = host.sites().find((x) => x.id === VAN_SICKLE.siteId);
  let T = s.t;
  let latest = NaN;
  if (T == null) {
    const r = await latestObserved(site);
    latest = r.t;
    T = Number.isFinite(r.t) ? r.t : Date.now();
  }
  const live = s.t == null;
  const now = Date.now();
  const a = T - CHUNK;
  const b = live ? T : Math.min(T + CHUNK, now);
  const c = await loadChunk(site, a, b, live ? T + TIDE_AHEAD : b);
  if (token !== busy) return;
  const offset = site.datumOffset ? site.datumOffset.value : 0;
  const lastObs = c.obs.series.length ? c.obs.series.t[c.obs.series.length - 1] : NaN;
  D = {
    token,
    site,
    offset,
    stateKey: key(s),
    loadedAt: Date.now(),
    live,
    T,
    t0: a,
    t1: live ? T + TIDE_AHEAD : b,
    obsEnd: b,
    latest,
    lastObs,
    obs: c.obs.series,
    tide: mapSeries(c.pred.curve, (_t, v) => v + offset),
    rawEvents: c.pred.events,
    pObs: c.press.series,
    pLabel: c.press.label || 'Observed, Travis AFB',
    pModel: !!c.press.model,
    outflow: c.outflow.series,
    outflowDef: c.outflow.def || (site.covariates && site.covariates.outflow),
    wind: c.wind.series,
    windDef: c.wind.def || (site.covariates && site.covariates.wind),
    covErr: { outflow: c.outflow.error, wind: c.wind.error },
    fc: null,
    pFc: null,
    wFc: null,
    oFc: null,
    decs: [],
    rows: [],
    coastal: null,
    cfg: null,
    splitState: 'loading',
    errors: { obs: c.obs.error, pred: c.pred.error, press: c.press.error },
  };
  const start = live && Number.isFinite(lastObs) ? lastObs : T;
  $('home-plot').classList.remove('is-loading');
  if (live) applyForecast();
  if (mainSp) mainSp.center = start;
  draw(start);
  renderHeader();
  renderBoxes();
  renderMore();
  if (live) loadForecastsFor(host);
  if (live) addCovForecasts(token);
  addSplit(token, live ? T : b, a, b);
}

/** Wind (Open-Meteo) and Delta outflow (CNRFC outlook) forecasts, joined at the latest observation. */
function addCovForecasts(token) {
  const done = (k, s) => {
    if (!D || token !== D.token) return;
    D[k] = s && s.length ? s : null;
    renderMore();
    renderPicker();
    const cov = readState().cov;
    if ((k === 'wFc' && cov === 'wind') || (k === 'oFc' && cov === 'outflow')) draw();
    else notifyOld('data');
  };
  const fail = (what) => (e) => console.warn(`${what} forecast not loaded:`, e);
  const units = (D.windDef && D.windDef.units) || 'mph';
  loadWindForecast(VAN_SICKLE.lat, VAN_SICKLE.lon, units)
    .then((s) => done('wFc', joinAtLastObs(D.wind, s)))
    .catch(fail('Wind'));
  loadOutflowInflows()
    .then((inflows) => done('oFc', outflowForecastSeries(D.outflow, inflows)))
    .catch(fail('Delta outflow'));
}

/** The split (Mechanisms tab, report coefficients) for [a, b], merged into D. */
function addSplit(token, at, a, b) {
  return splitAround(D.site, at)
    .then((r) => {
      if (!D || token !== D.token) return;
      D.decs.push(r);
      D.cfg = r.cfg;
      D.rows = mergeRows(D.rows, highTideBreakdown(r.dec, D.rawEvents, D.obs, a, b));
      if (r.cfg.coastal != null && r.dec.coastal) {
        const rows = [];
        for (let i = 0; i < r.dec.t.length; i++) if (Number.isFinite(r.dec.coastal[i])) rows.push([r.dec.t[i], r.dec.coastal[i]]);
        D.coastal = mergeSeries(D.coastal, makeSeries(rows));
      }
      D.splitState = 'ok';
      renderReadout();
      renderMore();
      drawSplit();
      if (readState().cov === 'coastal') draw();
      else notifyOld('data');
    })
    .catch((e) => {
      console.error(e);
      if (D && token === D.token && !D.decs.length) D.splitState = 'error: ' + shortErr(e);
      renderReadout();
      drawSplit();
    });
}

/** Load the chunk before (dir 'earlier') or after ('later', past days only) the loaded data. */
function loadMore(dir) {
  if (!D || D.loadingMore) return null;
  const token = D.token;
  let a;
  let b;
  if (dir === 'earlier') {
    b = D.t0;
    a = b - CHUNK;
  } else {
    if (D.live || D.obsEnd >= Date.now() - HOUR) return null;
    a = D.obsEnd;
    b = Math.min(a + CHUNK, Date.now());
  }
  const p = loadChunk(D.site, a, b).then((c) => {
    if (!D || token !== D.token) return;
    const m = (x, y) => (y && y.length ? mergeSeries(x, y) : x);
    D.obs = m(D.obs, c.obs.series);
    D.tide = m(D.tide, mapSeries(c.pred.curve, (_t, v) => v + D.offset));
    const seen = new Set(D.rawEvents.map((e) => e.t));
    D.rawEvents = [...D.rawEvents, ...c.pred.events.filter((e) => !seen.has(e.t))].sort((x, y) => x.t - y.t);
    D.pObs = m(D.pObs, c.press.series);
    D.pModel = D.pModel || !!c.press.model;
    D.outflow = m(D.outflow, c.outflow.series);
    D.wind = m(D.wind, c.wind.series);
    if (dir === 'earlier') D.t0 = a;
    else {
      D.obsEnd = b;
      D.t1 = Math.max(D.t1, b);
    }
    draw();
    addSplit(token, b, a, b);
  });
  D.loadingMore = p;
  p.finally(() => {
    if (D) D.loadingMore = null;
  });
  return p;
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

const lastT = (s) => (s && s.length ? s.t[s.length - 1] : NaN);

/** Centre limits: the loaded start, the pauses at each forecast's end, and the end of all data. */
function limits() {
  if (!D) return { min: NaN, max: NaN, stops: [] };
  if (!D.live) return { min: D.t0, max: Math.max(D.obsEnd, D.T), stops: [] };
  const cov = readState().cov;
  const ends = [
    { t: D.lastObs, label: 'Limit of observed data' },
    { t: lastT(D.fc), label: 'Limit of water level forecast (CNRFC)' },
  ];
  if (cov === 'pressure') ends.push({ t: lastT(D.pFc), label: 'Limit of barometer forecast (GFS/ECMWF)' });
  if (cov === 'wind') ends.push({ t: lastT(D.wFc), label: 'Limit of wind forecast (Open-Meteo)' });
  if (cov === 'outflow') ends.push({ t: lastT(D.oFc), label: 'Limit of Delta outflow forecast (CNRFC outlook)' });
  const f = forwardLimits(ends, 2 * HOUR);
  // The latest reading is where the view starts, not a pause.
  return { min: D.t0, max: Number.isFinite(f.max) ? f.max : D.T, stops: f.stops.filter((s) => s.t > D.lastObs + MINUTE) };
}

// ---------------------------------------------------------------------------
// Header box and details
// ---------------------------------------------------------------------------

function renderHeader() {
  if (!D) return;
  const tz = host.tz();
  const obsT = Number.isFinite(D.latest) ? D.latest : D.lastObs;
  $('home-sub').textContent = D.live ? `Mallard gauge · obs ${hmDay(obsT, tz)}` : `Mallard gauge · ${fmtDate(D.T, tz)}, 12:00`;
}

function renderDetails() {
  const tz = host.tz();
  const list = $('home-details-list');
  const li = (b, text) => {
    const e = el('li');
    e.append(el('b', '', b + ': '), text);
    return e;
  };
  const items = [
    li('Water level', `${VAN_SICKLE.gauge} gauge (CDEC MAL), ft NAVD88 (tide only from NOAA 9415112, converted with +${D ? D.offset.toFixed(2) : '1.34'} ft).`),
  ];
  if (D) {
    items.push(li('Latest reading', D.live ? hmDate(Number.isFinite(D.latest) ? D.latest : D.lastObs, tz) : `none shown (past day: ${fmtDate(D.T, tz)})`));
    items.push(li('Barometer', `${D.pModel ? 'Open-Meteo model analysis' : 'NWS observations at KSUU'}, Travis AFB; forecast: mean of GFS and ECMWF.`));
    if (Number.isFinite(lastT(D.fc))) items.push(li('Water level forecast', `CNRFC, until ${hmDate(lastT(D.fc), tz)}.`));
    if (Number.isFinite(lastT(D.pFc))) items.push(li('Barometer forecast', `until ${hmDate(lastT(D.pFc), tz)}.`));
    if (Number.isFinite(lastT(D.wFc))) items.push(li('Wind forecast', `Open-Meteo (best model mix, 10 m) at Van Sickle Island, until ${hmDate(lastT(D.wFc), tz)}.`));
    if (Number.isFinite(lastT(D.oFc))) items.push(li('Delta outflow forecast', `latest DTO + change in CNRFC flows at Freeport and Vernalis (as on the Forecasting tab), until ${hmDate(lastT(D.oFc), tz)}.`));
    items.push(li('Loaded', `${hmDate(D.t0, tz)} to ${hmDate(D.live ? Math.max(D.lastObs, lastT(D.fc), lastT(D.pFc)) || D.T : D.obsEnd, tz)}; drag back for earlier days.`));
  }
  items.push(li('Abbreviations', 'obs = observed, AFB = Air Force Base, mb = millibar, CNRFC = California Nevada River Forecast Center, cfs = cubic feet per second.'));
  items.push(li('Times', `24 h clock, ${tz === 'UTC' ? 'UTC' : 'Pacific time'} (Settings).`));
  list.replaceChildren(...items);
}

// ---------------------------------------------------------------------------
// Covariate picker
// ---------------------------------------------------------------------------

function covAvailability(k) {
  if (!D) return { ok: k === 'pressure', reason: 'loading…' };
  if (k === 'pressure') return covStatus({ series: D.pObs, error: D.errors.press }, 'Barometer');
  if (k === 'outflow') return covStatus({ series: D.outflow, error: D.covErr.outflow }, 'Delta outflow');
  if (k === 'wind') return covStatus({ series: D.wind, error: D.covErr.wind }, 'Wind');
  if (k === 'coastal') {
    if (D.splitState === 'loading') return { ok: false, reason: 'still being worked out…' };
    if (D.coastal && D.coastal.length) return { ok: true };
    return { ok: false, reason: D.splitState.startsWith('error') ? 'the split could not be worked out' : 'Monterey has no sea level data for these days' };
  }
  return { ok: false, reason: '' };
}

function renderPicker() {
  const cur = readState().cov;
  const list = $('home-cov-list');
  list.replaceChildren(
    ...HOME_COVARIATES.map((c) => {
      const av = covAvailability(c.key);
      const b = el('button', 'home-cov-item');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(c.key === cur));
      b.disabled = !av.ok;
      b.append(el('b', '', c.name), el('span', '', av.ok ? `${c.sub}${{ pressure: ' · GFS/ECMWF forecast', wind: ' · Open-Meteo forecast', outflow: ' · CNRFC outlook' }[c.key] || ''}` : av.reason));
      b.addEventListener('click', () => {
        const s = { ...readState(), cov: c.key };
        writeState(s);
        syncControls(s);
        $('home-cov-dialog').close();
        draw();
      });
      return b;
    }),
  );
}

/** The selected covariate's series: { obs, fc, label, model }. */
function covSeries(k) {
  if (k === 'pressure') return { obs: D.pObs, fc: D.live ? D.pFc : null };
  if (k === 'outflow') return { obs: D.outflow, fc: D.live ? D.oFc : null, step: true };
  if (k === 'wind') return { obs: D.wind, fc: D.live ? D.wFc : null };
  if (k === 'coastal') return { obs: D.coastal, fc: null };
  return { obs: null, fc: null };
}

function covAt(k, t) {
  const s = covSeries(k);
  const gap = k === 'outflow' ? 2 * DAY : k === 'coastal' ? HOUR : 3 * HOUR;
  const o = s.obs && s.obs.length ? interp(s.obs, t, gap) : NaN;
  if (Number.isFinite(o)) return { v: o, kind: 'observed' };
  if (k === 'outflow' && s.obs && s.obs.length) {
    // Daily values: hold the last one for a day.
    const n = s.obs.length - 1;
    if (t >= s.obs.t[n] && t - s.obs.t[n] <= DAY && !(s.fc && s.fc.length > 1 && t >= s.fc.t[1])) return { v: s.obs.v[n], kind: 'observed' };
  }
  if (s.step && s.fc && s.fc.length && t >= s.fc.t[0] && t <= s.fc.t[s.fc.length - 1]) {
    // Daily steps: the value of the day the time falls in.
    let i = 0;
    while (i < s.fc.length - 1 && s.fc.t[i + 1] <= t) i++;
    return { v: s.fc.v[i], kind: 'forecast' };
  }
  const f = s.fc && s.fc.length ? interp(s.fc, t, gap) : NaN;
  if (Number.isFinite(f)) return { v: f, kind: 'forecast' };
  return { v: NaN, kind: null };
}

// ---------------------------------------------------------------------------
// Readout box
// ---------------------------------------------------------------------------

const f2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '—');
const sf2 = (v) => (Number.isFinite(v) ? `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}` : '—');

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

const centre = () => (mainSp && Number.isFinite(mainSp.center) ? mainSp.center : D ? D.T : NaN);

/** ", 1 h avg" etc. after an anomaly label, nothing when raw. */
const avgTag = () => (getAveraging() === 'raw' ? '' : `, ${avgInfo(getAveraging()).short} ${getAveraging() === 'mean25' ? 'mean' : 'avg'}`);
const anomSub = (r) => (r.levelKind === 'forecast' ? 'forecast − tide' : 'obs − tide') + avgTag();

function renderReadout(t = centre()) {
  const box = $('home-readout');
  if (!D || !Number.isFinite(t)) return;
  const tz = host.tz();
  const r = readAt(t, { ...D, fc: D.live ? D.fc : null });
  const which =
    Math.abs(t - D.lastObs) < 10 * MINUTE ? 'latest reading' : r.levelKind === 'forecast' ? 'forecast' : r.levelKind === 'observed' ? 'observed' : t > D.lastObs ? 'tide only' : 'no reading';
  const s = readState();
  const k = s.cov;
  const cv = COV[k];
  const ca = covAt(k, t);
  const unit = ` ${k === 'wind' && D.windDef && D.windDef.units ? D.windDef.units : cv.unit}`;
  const cvFmt = (v, signed = false) => (Number.isFinite(v) ? `${signed && v >= 0 ? '+' : ''}${signed && v < 0 ? '−' : ''}${(signed ? Math.abs(v) : v).toFixed(cv.decimals)}` : '—');
  const c = s.dt ? cmpAt(t, s) : null;
  const view = c ? rdView : 't';
  const head = el('div', 'home-readout-time');
  const stats = el('div', 'home-stats');
  if (view === 'c') {
    const rc = c.r;
    head.append(el('b', '', hmDate(c.tc, tz)), ` · t−Δt, Δt ${ddhhmm(t - c.tc)}`);
    stats.append(
      stat('H @ t−Δt', f2(rc.level), ' ft', `tide only ${f2(rc.tide)}`, 'is-level'),
      stat('ΔH @ t−Δt', sf2(rc.anomaly), ' ft', anomSub(rc), 'is-anomaly'),
      stat(cv.name, cvFmt(c.cov.v), unit, `${cv.sub} @ t−Δt`, `is-cov is-${cv.color}`),
    );
  } else if (view === 'd') {
    const d = readoutDiff({ ...r, cov: ca.v }, { ...c.r, cov: c.cov.v });
    head.append(el('b', '', `Δt ${ddhhmm(t - c.tc)}`), ' · change, t minus t−Δt');
    stats.append(
      stat('Change in H', sf2(d.level), ' ft', `tide only ${sf2(d.tide)}`, 'is-level'),
      stat('ΔH Δt', sf2(d.anomaly), ' ft', `ΔH @ t − ΔH @ t−Δt${avgTag()}`, 'is-anomaly'),
      stat(`Change, ${cv.name.toLowerCase()}`, cvFmt(d.cov, true), unit, cv.sub, `is-cov is-${cv.color}`),
    );
  } else {
    head.append(el('b', '', hmDate(t, tz)), which ? ` · ${which}` : '');
    stats.append(
      stat(c ? 'H @ t' : 'Water level H', f2(r.level), ' ft', `tide only ${f2(r.tide)}`, 'is-level'),
      stat(c ? 'ΔH @ t' : 'Anomaly ΔH', sf2(r.anomaly), ' ft', anomSub(r), 'is-anomaly'),
      stat(cv.name, cvFmt(ca.v), unit, `${cv.sub}${ca.kind === 'forecast' ? ', fc' : k === 'pressure' && ca.kind && D.pModel ? ', model' : ''}`, `is-cov is-${cv.color}`),
    );
  }
  box.classList.toggle('is-compare', !!c);
  box.dataset.view = view;
  const parts = c ? [rdToggle(), head, stats] : [head, stats];
  box.replaceChildren(...parts, contributionsLine(t, r, c));
}

/** The split row (and its configuration) at t, or null. */
function splitRowAt(t) {
  for (const d of D.decs) {
    const row = valuesAt(d.dec, t);
    if (row) return { row, cfg: d.cfg };
  }
  return null;
}

/** "Anomaly: Coast 62%, Barometer 25% ›" (short names so it fits on one phone line). */
function contributionsLine(t, r, cmp = null) {
  const p = el('p', 'home-contrib');
  if (r.levelKind !== 'observed') {
    p.textContent = 'Anomaly: split for observed readings only';
    return p;
  }
  if (!D.decs.length) {
    p.textContent = D.splitState === 'loading' ? 'Anomaly: working out…' : 'Anomaly: could not be split';
    return p;
  }
  let row = null;
  let cfg = D.cfg;
  for (const d of D.decs) {
    row = valuesAt(d.dec, t);
    if (row) {
      cfg = d.cfg;
      break;
    }
  }
  if (!row) {
    p.textContent = 'Anomaly: not split at this time';
    return p;
  }
  const top = topContributions(row, mechanismList(cfg));
  const a = el('a', 'home-contrib-link');
  a.href = '#mech';
  a.dataset.mechAt = String(row.t);
  a.title = 'Open the Mechanisms tab at this time';
  if (!top.length) a.textContent = `Anomaly: not split (missing ${row.missing ? row.missing.join(', ') : 'data'}) ›`;
  else {
    // With Compare Cycles on, each part's share at t−Δt follows in grey.
    let ref = null;
    if (cmp) {
      const rc = splitRowAt(cmp.tc);
      if (rc) ref = topContributions(rc.row, mechanismList(rc.cfg), { max: 99, minShare: 0 });
    }
    a.append('ΔH @ t: ');
    top.forEach((c, i) => {
      if (i) a.append(', ');
      a.append(el('b', '', `${SHORT[c.key] || c.short || c.name} ${Math.round(c.share * 100)}%`));
      if (ref) {
        const m = ref.find((x) => x.key === c.key);
        a.append(el('span', 'home-ref', ` (${m ? Math.round(m.share * 100) : '—'}%)`));
      }
    });
    if (ref) a.append(el('span', 'home-ref', ' at t−Δt'));
    a.append(' ›');
  }
  p.append(a);
  return p;
}

// ---------------------------------------------------------------------------
// Plot
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Compare Cycles (Δt): the comparison point t−Δt for the bullseye, lines at t−Δt on the
// plot, and the popup to choose it. Calculations in js/compare.js.
// ---------------------------------------------------------------------------

const CMP_KEY = 'tides.home.compare';
let rdView = 't'; // readout box view: 't', 'c' (t−Δt) or 'd' (Δt, the change)
let extraEvents = []; // tide events loaded for a day picked in the popup (raw datum)
let mapperMemo = { key: '', m: null, events: [] };

function cmpOpts() {
  let o = {};
  try {
    o = JSON.parse(localStorage.getItem(CMP_KEY) || '{}') || {};
  } catch {
    /* ignore */
  }
  return { obs: o.obs !== false, tide: o.tide !== false, ahead: o.ahead !== false };
}
function setCmpOpts(o) {
  try {
    localStorage.setItem(CMP_KEY, JSON.stringify(o));
  } catch {
    /* ignore */
  }
}

/** Classified tide-only events (raw datum), loaded days and days picked in the popup. */
function tideEvents() {
  if (!D) return [];
  const seen = new Set();
  const all = [...D.rawEvents, ...extraEvents].filter((e) => !seen.has(e.t) && seen.add(e.t));
  return classifyEvents(all);
}

/** The comparison mapper for the current state (back(t) = t−Δt), or null when off. */
function cmpMapper(s = readState()) {
  if (!D || !s.dt) return null;
  const k = `${D.token}|${D.rawEvents.length}|${extraEvents.length}|${JSON.stringify(s.dt)}`;
  if (mapperMemo.key !== k) {
    const events = tideEvents();
    mapperMemo = { key: k, m: compareMapper(events, s.dt), events };
  }
  return mapperMemo.m;
}

/** Values at the comparison point for time t: { tc, r, cov } or null. */
function cmpAt(t, s = readState()) {
  const m = cmpMapper(s);
  if (!m || !Number.isFinite(t)) return null;
  const tc = m.back(t);
  return { tc, r: readAt(tc, { ...D, fc: D.live ? D.fc : null }), cov: covAt(s.cov, tc) };
}

function wireCompare() {
  const dlg = $('home-dt-dialog');
  const set = (patch) => {
    const s = { ...readState(), ...patch };
    writeState(s);
    syncControls(s);
    draw();
    renderCompareDialog();
  };
  $('home-dt').addEventListener('click', () => {
    if (!readState().dt) set({ dt: { kind: 'phase', n: 1 } });
    renderCompareDialog();
    dlg.showModal();
  });
  for (const id of ['obs', 'tide', 'ahead']) {
    $(`home-dt-${id}`).addEventListener('change', (e) => {
      setCmpOpts({ ...cmpOpts(), [id]: e.target.checked });
      draw();
    });
  }
  // Older data (tide book and observations) loads from draw() when n reaches past it.
  const step = (dir) => {
    const s = readState();
    const cur = (s.dt && s.dt.n) || 1;
    const n = clampCycles(cur + dir);
    if (D && n !== cur) set({ dt: { kind: 'phase', n } });
  };
  $('home-dt-prev').addEventListener('click', () => step(1));
  $('home-dt-next').addEventListener('click', () => step(-1));
  $('home-dt-off').addEventListener('click', () => {
    rdView = 't';
    set({ dt: null });
    dlg.close();
  });
  $('home-dt-done').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) dlg.close();
  });
}

function renderCompareDialog() {
  if (!D || !host) return;
  const s = readState();
  const o = cmpOpts();
  $('home-dt-obs').checked = o.obs;
  $('home-dt-tide').checked = o.tide;
  $('home-dt-ahead').checked = o.ahead;
  const n = (s.dt && s.dt.n) || 1;
  $('home-dt-n').textContent = String(n);
  $('home-dt-prev').disabled = n >= MAX_CYCLES;
  $('home-dt-next').disabled = n <= 1;
  const tz = host.tz();
  const t = centre();
  const c = cmpAt(t, s);
  const dl = $('home-dt-times');
  // Label and value on one line, or the value on the next line, right-aligned.
  const row = (k, v) => {
    const d = el('div');
    d.append(el('dt', '', k), el('dd', '', v));
    return d;
  };
  dl.replaceChildren(
    row('Time of interest, t', hmDate(t, tz)),
    row('Comparison point, t−Δt', c ? hmDate(c.tc, tz) : '—'),
    row('Δt', c ? ddhhmm(t - c.tc) : '—'),
  );
}

/** Readout view toggle (t → t−Δt → Δt), shown only while Compare Cycles is on. */
function rdToggle() {
  const v = RD_VIEWS.find((x) => x.key === rdView) || RD_VIEWS[0];
  const b = el('button', 'home-rd-toggle');
  b.type = 'button';
  b.title = `${v.title}. Tap for the next view.`;
  b.setAttribute('aria-label', `${v.title}. Show the next view`);
  b.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13 6.5A5.2 5.2 0 0 0 3.6 4.6M3 9.5a5.2 5.2 0 0 0 9.4 1.9"/><path d="M3.2 1.8v3h3M12.8 14.2v-3h-3"/></svg>';
  b.append(el('b', '', v.label));
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    rdView = nextView(rdView);
    renderReadout();
  });
  return b;
}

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

const isPhone = () => window.innerWidth <= 700;
/** A phone held sideways: little height, so a short plot and a one-line control box. */
const isLandscapePhone = () => window.matchMedia('(orientation: landscape) and (max-height: 500px)').matches;

/**
 * Plot height in px. Not from window.innerHeight: on a phone that changes as the address bar
 * shows and hides while the page scrolls, and the plot would change size with it.
 */
function plotHeight() {
  if (isLandscapePhone()) {
    const short = Math.min(screen.width, screen.height); // the screen's short side, fixed
    return Math.max(200, Math.min(300, Math.round(short * 0.56)));
  }
  return isPhone() ? 420 : 540;
}

/** The visible span: 2 days on a phone, 3 on larger screens. */
const viewWidth = () => (isPhone() ? 2 * DAY : 3 * DAY);

/** Hour ticks with the day at midnight ("Tue 22"), 24 h clock. */
function hourTicks(t0, t1, tz, step) {
  const vals = [];
  const text = [];
  const first = t0 - (t0 % HOUR);
  for (let t = first; t <= t1; t += HOUR) {
    const z = zonedParts(t, tz);
    if (z.minute !== 0 || z.hour % step) continue;
    vals.push(wallString(t, tz));
    text.push(z.hour === 0 ? `<b>${WD[z.weekday]} ${z.day}</b>` : p2(z.hour));
  }
  return { tickmode: 'array', tickvals: vals, ticktext: text };
}

/** Wall-clock axis value (Plotly's linear ms) → epoch ms. */
function fromAxis(ms) {
  const tz = host.tz();
  const guess = ms;
  // Plotly reads the wall strings as UTC; undo the zone offset (two passes for DST edges).
  let t = guess - (Date.parse(wallString(guess, tz).replace(' ', 'T') + 'Z') - guess);
  t = guess - (Date.parse(wallString(t, tz).replace(' ', 'T') + 'Z') - t);
  return t;
}

function ensureSlidePlots() {
  if (mainSp) return;
  const common = {
    width: viewWidth,
    toX: (t) => wallString(t, host.tz()),
    fromAxis,
    limits,
    loaded: () => (D ? [D.t0, D.live ? D.t1 : D.obsEnd] : [NaN, NaN]),
    onNeed: loadMore,
    stopText: (s) => `${s.label} · ${hmDay(s.t, host.tz())}`,
    endText: () => (D && D.live ? `Limit of forecast data · ${hmDay(limits().max, host.tz())}` : 'Limit of data'),
  };
  mainSp = createSlidePlot($('home-plot'), {
    ...common,
    xaxes: ['xaxis'],
    markers: mainMarkers,
    snaps: () => tideEvents().map((e) => e.t),
    onMove: (t) => {
      renderReadout(t);
      notifyOld();
      if (splitSp && D && D.rows.length) {
        splitSp.setCenter(t);
        renderSplitReadout(t);
      }
    },
  });
  splitSp = createSlidePlot($('home-split'), {
    ...common,
    xaxes: ['xaxis'],
    markers: () => [],
    onMove: (t) => {
      renderSplitReadout(t);
      mainSp.setCenter(t);
      renderReadout(t);
      notifyOld();
    },
  });
}

function mainMarkers(t) {
  if (!D) return [];
  const c = themeColors();
  const anom = readState().view === 'anomaly';
  const r = readAt(t, { ...D, fc: D.live ? D.fc : null });
  const k = readState().cov;
  const ca = covAt(k, t);
  const v = ca.v * (COV[k].scale || 1);
  return [
    { yaxis: 'y', v: anom ? r.anomaly : r.level, color: anom ? c.anomaly : c.obs },
    { yaxis: 'y2', v, color: covColor(k) },
  ];
}

/** A colour (#rgb, #rrggbb or rgb()) with opacity a. */
function alpha(col, a) {
  const s = String(col || '').trim();
  let r, g, b;
  if (/^#[0-9a-f]{6}$/i.test(s)) [r, g, b] = [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  else if (/^#[0-9a-f]{3}$/i.test(s)) [r, g, b] = [1, 2, 3].map((i) => parseInt(s[i] + s[i], 16));
  else {
    const m = s.match(/rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/i);
    if (!m) return `rgba(128,128,128,${a})`;
    [r, g, b] = [m[1], m[2], m[3]].map(Number);
  }
  return `rgba(${r},${g},${b},${a})`;
}

/**
 * The tide-only shading: the tide curve on the given y axis, filled down to a flat line far
 * below the axis range (clipped at the bottom). Two traces, or null with no tide.
 */
function tideShade(xy, yaxis, fillcolor, xaxis = 'x') {
  if (!xy.y.some(Number.isFinite)) return null;
  const floor = -1000;
  return [
    { type: 'scatter', mode: 'lines', x: [xy.x[0], xy.x[xy.x.length - 1]], y: [floor, floor], xaxis, yaxis, line: { width: 0 }, hoverinfo: 'none', showlegend: false },
    { type: 'scatter', mode: 'lines', x: xy.x, y: xy.y, xaxis, yaxis, fill: 'tonexty', fillcolor, line: { width: 0 }, hoverinfo: 'none', showlegend: false, connectgaps: true },
  ];
}

/** Range for a hidden shading axis: the lowest tide a little above the bottom, the highest at the top. */
function tideAxisRange() {
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of D.tide.v) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
  return Number.isFinite(lo) ? [lo - 0.25 * (hi - lo), hi] : undefined;
}

/** Small moon-quarter icons along the top of a plot (paper y = yTop). */
function moonShapes(t0, t1, tz, c, yTop) {
  const out = [];
  for (const q of moonPhases(t0, t1)) out.push(...moonIcon(q.phase, wallString(q.t, tz), yTop, 'x', 'paper', c, 4));
  return out;
}

function covColor(k) {
  const c = mechColors();
  return c[COV[k].color] || c.pressure;
}

function draw(start) {
  if (!D || !host || !window.Plotly) return;
  ensureSlidePlots();
  const tz = host.tz();
  const c = themeColors();
  const s = readState();
  const anom = s.view === 'anomaly';
  const phone = isPhone();
  const land = isLandscapePhone();
  const node = $('home-plot');
  const { t0 } = D;
  const t1 = D.live ? Math.max(D.t1, lastT(D.fc) || 0, lastT(D.pFc) || 0) : D.t1;
  if (Number.isFinite(start)) mainSp.center = start;
  if (!Number.isFinite(mainSp.center)) mainSp.center = D.T;
  const lim = limits();
  mainSp.center = Math.min(Math.max(mainSp.center, lim.min), Number.isFinite(lim.max) ? lim.max : Infinity);
  const tr = [];
  const line = (name, xy, color, o = {}) => ({ type: 'scatter', mode: 'lines', name, x: xy.x, y: xy.y, line: { color, width: o.width || 2, dash: o.dash || 'solid', shape: o.shape || 'linear' }, xaxis: 'x', yaxis: o.yaxis || 'y', hoverinfo: 'none', showlegend: false, connectgaps: false });
  const fcEnd = D.live ? lastT(D.fc) : NaN;
  // Tide only up to the end of the data shown (the forecast), not 10 days ahead.
  const tideTo = D.live ? Math.max(D.lastObs, fcEnd || 0, lastT(covSeries(s.cov).fc) || 0, D.T + DAY) : t1;
  if (anom) {
    // Averaged ΔH over a faint raw line (the raw line only when averaging is on).
    const mode = getAveraging();
    if (mode !== 'raw') tr.push({ ...line('Anomaly, raw', xyOf(minusTide(D.obs, D.tide), tz, t0, t1), c.anomaly, { width: 1 }), opacity: 0.3 });
    tr.push(line(`Anomaly, observed (${avgInfo(mode).label})`, xyOf(anomalySeries(D.obs, D.tide, mode), tz, t0, t1), c.anomaly, { width: 2.4 }));
    if (D.live && D.fc) tr.push(line('Anomaly, forecast', xyOf(anomalySeries(D.fc, D.tide, mode, 90 * MINUTE), tz, t0, t1), c.anomaly, { dash: 'dash' }));
  } else {
    tr.push(line('Tide only', xyOf(D.tide, tz, t0, tideTo), c.pred, { width: 1.5 }));
    tr.push(line('Observed', xyOf(D.obs, tz, t0, t1), c.obs, { width: 2.6 }));
    if (D.live && D.fc) tr.push(line('Forecast (CNRFC)', xyOf(D.fc, tz, t0, t1), c.obs, { dash: 'dash' }));
  }
  // Compare Cycles: the lines at t−Δt drawn at t (dotted observed, dash-dot tide only; the
  // forecast stays dashed). Up to the latest reading, or on to the end with "ahead".
  const m = cmpMapper(s);
  if (m) {
    // The lines at t−Δt need data n tidal days before the part on screen: load earlier
    // chunks (one at a time; each load redraws and checks again).
    const need = mainSp.center - (s.dt.n || 1) * LUNAR_DAY - 2 * DAY;
    if (D.t0 > need && !D.loadingMore) loadMore('earlier');
    const o = cmpOpts();
    const cEnd = o.ahead ? tideTo : Number.isFinite(D.lastObs) ? D.lastObs : D.obsEnd;
    const back = (t) => m.back(t);
    if (anom) {
      if (o.obs) tr.push(line('ΔH @ t−Δt', xyOf(shiftedSeries(anomalySeries(D.obs, D.tide), back, t0, cEnd), tz, t0, cEnd, undefined, HOUR), c.anomaly, { dash: 'dot', width: 2 }));
    } else {
      if (o.tide) {
        // Dotted like the other lines at t−Δt; dash-dot only inside the forecast zone.
        const sh = shiftedSeries(D.tide, back, t0, cEnd);
        const fa = D.live && Number.isFinite(fcEnd) && Number.isFinite(D.lastObs) ? D.lastObs : NaN;
        const inFc = (t) => Number.isFinite(fa) && t >= fa && t <= fcEnd;
        tr.push(line('Tide only @ t−Δt', xyOf(sh, tz, t0, cEnd, (v, t) => (inFc(t) && !(t === fa || t === fcEnd) ? null : v), HOUR), c.pred, { dash: 'dot', width: 1.5 }));
        if (Number.isFinite(fa)) {
          tr.push(line('Tide only @ t−Δt, forecast zone', xyOf(sh, tz, fa, Math.min(fcEnd, cEnd), undefined, HOUR), c.pred, { dash: 'dashdot', width: 1.5 }));
        }
      }
      if (o.obs) tr.push(line('Observed @ t−Δt', xyOf(shiftedSeries(D.obs, back, t0, cEnd), tz, t0, cEnd, undefined, HOUR), c.obs, { dash: 'dot', width: 2 }));
    }
  }
  // The top panel's range, set here (not autoranged) so the shading can sit exactly under the
  // Tide only line in the water-level view.
  let yRange;
  {
    let lo = Infinity;
    let hi = -Infinity;
    for (const t of tr) for (const v of t.y) if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; }
    if (Number.isFinite(lo)) {
      const pad = 0.05 * (hi - lo || 1);
      yRange = [lo - pad, hi + pad];
    }
  }
  // Very light shading of the tide-only height: where in the cycle we are. In the water-level
  // view it is the Tide only line filled down; in the anomaly view it has its own hidden axis.
  const tideXY = xyOf(D.tide, tz, t0, tideTo);
  const shade = tideShade(tideXY, anom ? 'y3' : 'y', alpha(c.obs, 0.09));
  if (shade) tr.unshift(...shade);
  const cv = COV[s.cov];
  const cs = covSeries(s.cov);
  const sc = cv.scale || 1;
  const gap = s.cov === 'outflow' ? 3 * DAY : 2 * HOUR;
  tr.push(line(cv.name, xyOf(cs.obs, tz, t0, t1, (v) => v * sc, gap), covColor(s.cov), { yaxis: 'y2', width: 2, shape: cs.step ? 'hv' : 'linear' }));
  if (cs.fc) tr.push(line(`${cv.name} forecast`, xyOf(cs.fc, tz, t0, t1, (v) => v * sc, gap), covColor(s.cov), { yaxis: 'y2', dash: 'dash', shape: cs.step ? 'hv' : 'linear' }));

  const shapes = [];
  // After the last reading: shaded as the future.
  if (D.live && Number.isFinite(D.lastObs)) {
    shapes.push({ type: 'rect', xref: 'x', yref: 'paper', x0: wallString(D.lastObs, tz), x1: wallString(t1, tz), y0: 0, y1: 1, fillcolor: c.future, line: { width: 0 }, layer: 'below' });
  }
  // Midnight lines.
  for (let t = t0 - (t0 % HOUR); t <= t1; t += HOUR) {
    const z = zonedParts(t, tz);
    if (z.hour === 0 && z.minute === 0) shapes.push({ type: 'line', xref: 'x', yref: 'paper', x0: wallString(t, tz), x1: wallString(t, tz), y0: 0, y1: 1, line: { color: c.axis, width: 1 }, layer: 'below' });
  }
  if (anom) shapes.push({ type: 'line', xref: 'paper', yref: 'y', x0: 0, x1: 1, y0: 0, y1: 0, line: { color: c.axis, width: 1 } });
  // The four points of the tide cycle (tide book): light dotted lines.
  const annotations = [];
  for (const e of tideEvents()) {
    if (e.t < t0 || e.t > tideTo) continue;
    const x = wallString(e.t, tz);
    const hi = e.kind === 'H';
    shapes.push({ type: 'line', xref: 'x', yref: 'paper', x0: x, x1: x, y0: 0, y1: 1, line: { color: alpha(c.text2, hi ? 0.45 : 0.3), width: 1, dash: 'dot' }, layer: 'below' });
  }
  const height = plotHeight();
  const margin = { l: phone ? 40 : 56, r: phone ? 8 : 16, t: 8, b: land ? 26 : 30 };
  // Moon quarters, small, just inside the top edge.
  shapes.push(...moonShapes(t0, t1, tz, c, 1 - 6 / Math.max(1, height - margin.t - margin.b)));

  const step = land ? 12 : phone ? 6 : 3;
  const layout = {
    height,
    margin,
    paper_bgcolor: c.surface,
    plot_bgcolor: c.surface,
    font: { family: c.font, color: c.text2, size: phone ? 12 : 13 },
    showlegend: false,
    hovermode: false,
    dragmode: false,
    xaxis: {
      type: 'date',
      range: mainSp.xRange(),
      ...hourTicks(t0, t1, tz, step),
      tickfont: { size: phone ? 11 : 12, color: c.text2 },
      gridcolor: c.grid,
      linecolor: c.axis,
      fixedrange: true,
      anchor: 'y2',
    },
    yaxis: {
      domain: [0.36, 1],
      title: { text: land ? '' : anom ? 'Anomaly (ft)' : 'ft NAVD88', font: { size: 11, color: c.text2 } },
      gridcolor: c.grid,
      zeroline: false,
      fixedrange: true,
      range: yRange,
      tickformat: '.1f',
      tickfont: { size: phone ? 11 : 12, color: c.obs },
    },
    yaxis2: {
      domain: [0, 0.28],
      title: { text: land ? '' : s.cov === 'wind' && D.windDef && D.windDef.units ? D.windDef.units : cv.axis, font: { size: 11, color: c.text2 } },
      gridcolor: c.grid,
      zeroline: false,
      fixedrange: true,
      nticks: 4,
      tickformat: s.cov === 'coastal' ? '.1f' : '',
      tickfont: { size: phone ? 11 : 12, color: covColor(s.cov) },
    },
    // Anomaly view: the shading's own axis over the top panel.
    yaxis3: {
      domain: [0.36, 1],
      overlaying: 'y',
      visible: false,
      fixedrange: true,
      range: tideAxisRange(),
    },
    shapes,
    annotations,
  };
  window.Plotly.react(node, tr, layout, plotlyConfig({ responsive: true, displaylogo: false, displayModeBar: false, scrollZoom: false, doubleClick: false }));
  mainSp.afterDraw();
  renderLegend(cs);
  renderReadout();
  drawSplit();
  notifyOld('data');
}

// ---------------------------------------------------------------------------
// For the "I'm Old" mode (js/oldmode.js): the same data, time of interest and covariate
// ---------------------------------------------------------------------------

/** Tell the I'm Old mode that the time ('time') or the data ('data') changed. */
function notifyOld(what = 'time') {
  window.dispatchEvent(new CustomEvent('home:change', { detail: { what } }));
}

/** The split row at t: { row, cfg } or { reason }. */
function splitAt(t) {
  if (!D) return { reason: 'Loading…' };
  if (readoutAt(t, { ...D, fc: D.live ? D.fc : null }).levelKind !== 'observed') return { reason: 'The anomaly is split for observed water levels only.' };
  if (!D.decs.length) return { reason: D.splitState === 'loading' ? 'Working it out…' : 'The anomaly could not be split.' };
  for (const d of D.decs) {
    const row = valuesAt(d.dec, t);
    if (row) return Number.isFinite(row.unexplained) ? { row, cfg: d.cfg } : { reason: 'Not split at this time (missing data).' };
  }
  return { reason: 'Not split at this time.' };
}

export const homeApi = {
  data: () => D,
  tz: () => (host ? host.tz() : 'America/Los_Angeles'),
  state: () => readState(),
  centre,
  covariates: HOME_COVARIATES,
  covAt,
  covSeries,
  covColor,
  covAvailability,
  limits,
  loadMore,
  xyOf,
  hourTicks,
  fromAxis,
  splitAt,
  short: SHORT,
  readout: (t) => (D ? readAt(t, { ...D, fc: D.live ? D.fc : null }) : null),
  /** Move Home's time of interest (no event back). */
  setCentre(t) {
    if (!mainSp || !Number.isFinite(t)) return;
    mainSp.setCenter(t);
    renderReadout(mainSp.center);
    if (splitSp && D && D.rows.length) {
      splitSp.setCenter(mainSp.center);
      renderSplitReadout(mainSp.center);
    }
  },
  setCov(k) {
    if (!COV[k]) return;
    const s = { ...readState(), cov: k };
    writeState(s);
    syncControls(s);
    draw();
  },
  /** A day ("2026-12-20", from noon) or null for the latest reading. */
  setDay(dateString) {
    const t = dateString && host ? noonOf(dateString, host.tz()) : null;
    const s = { ...readState(), t: t != null && t <= Date.now() ? t : null };
    writeState(s);
    syncControls(s);
    return refresh();
  },
  /**
   * The comparison for js/comparetext.js at time t: Home's Δt if it is on, else the tide-phase
   * match one tidal day earlier. { T, C, obsT, obsC, anomT, anomC, phaseT, matched, isLatest } or null.
   */
  compareInfo(t) {
    if (!D || !Number.isFinite(t)) return null;
    const s = readState();
    const m = cmpMapper(s.dt ? s : { ...s, dt: { kind: 'phase', n: 1 } });
    if (!m) return null;
    const C = m.back(t);
    const at = (x) => readAt(x, { ...D, fc: null });
    const a = at(t);
    const b = at(C);
    const obs = (r) => (r.levelKind === 'observed' ? r.level : NaN);
    return {
      T: t,
      C,
      obsT: obs(a),
      obsC: obs(b),
      anomT: a.levelKind === 'observed' ? a.anomaly : NaN,
      anomC: b.levelKind === 'observed' ? b.anomaly : NaN,
      phaseT: phaseAt(tideEvents(), t),
      matched: true,
      isLatest: D.live && Math.abs(t - D.lastObs) < 10 * MINUTE,
      n: (s.dt && s.dt.n) || 1,
    };
  },
  /** Tidal cycles back for the comparison (Home's dt=phaseN; 1 when Δt is off). */
  cycles: () => (readState().dt && readState().dt.n) || 1,
  /** Set the cycles back (turns Home's Δt on); older data loads from draw(). */
  setCycles(n) {
    const s = { ...readState(), dt: { kind: 'phase', n: clampCycles(n) } };
    writeState(s);
    syncControls(s);
    draw();
  },
  maxCycles: MAX_CYCLES,
  /** The comparison point t−Δt for t (the current cycles back). */
  backOf(t) {
    const s = readState();
    const m = cmpMapper(s.dt ? s : { ...s, dt: { kind: 'phase', n: 1 } });
    return m && Number.isFinite(t) ? m.back(t) : NaN;
  },
  /** Load everything again (the Focused View's tap-to-load box). */
  reload: () => refresh(),
  /** Show the data around an exact time t (e.g. a high tide); a future t means the latest reading. */
  setTime(t) {
    const s = { ...readState(), t: Number.isFinite(t) && t <= Date.now() ? t : null };
    writeState(s);
    syncControls(s);
    return refresh();
  },
  /** The tide book's high tides on a day ("2026-12-20"): [{ t, type, level }] (level in the plot's datum). */
  async highsOn(dateString) {
    if (!host || !D || !dateString) return [];
    const tz = host.tz();
    const noon = noonOf(dateString, tz);
    const p = await loadPredicted(D.site, noon - 14 * HOUR, noon + 14 * HOUR);
    return classifyEvents(p.events)
      .filter((e) => e.kind === 'H' && localDateString(e.t, tz) === dateString)
      .map((e) => ({ t: e.t, type: e.type, level: e.v + D.offset }));
  },
};

/** The legend: colours for the series, solid vs dashed for observed vs forecast. */
function renderLegend(cs) {
  const c = themeColors();
  const s = readState();
  const anom = s.view === 'anomaly';
  const sw = (color, text, cls = '') => {
    const e = el('span', 'home-leg');
    const k = el('span', `home-leg-line ${cls}`.trim());
    k.style.setProperty('--c', color);
    e.append(k, text);
    return e;
  };
  const items = anom ? [sw(c.anomaly, 'Anomaly')] : [sw(c.obs, 'Water level'), sw(c.pred, 'Tide only')];
  items.push(sw(covColor(s.cov), COV[s.cov].name));
  const hasFc = D.live && (D.fc || (cs && cs.fc));
  items.push(el('span', 'home-leg-sep'));
  items.push(sw(c.text2, 'observed'));
  if (hasFc) items.push(sw(c.text2, 'forecast', 'is-dash'));
  if (s.dt) items.push(sw(c.text2, 'at t−Δt', 'is-dot'));
  $('home-legend').replaceChildren(...items);
}

// ---------------------------------------------------------------------------
// The split at each high tide, sliding with the main plot
// ---------------------------------------------------------------------------

function drawSplit() {
  const node = $('home-split');
  const box = $('home-split-box');
  if (!D || !window.Plotly || !splitSp) return;
  // The box stays laid out (never hidden), so Plotly measures its real width.
  box.classList.toggle('is-empty', !D.rows.length);
  if (!D.rows.length) {
    $('home-split-readout').textContent = D.splitState === 'loading' ? 'Working out the split…' : D.splitState.startsWith('error') ? 'The split could not be worked out.' : 'No high tide could be split in these days.';
    return;
  }
  const tz = host.tz();
  const c = mechColors();
  const list = mechanismList(D.cfg);
  const phone = isPhone();
  const rows = D.rows.filter((r) => !r.missing.length && Number.isFinite(r.anomaly));
  const x = rows.map((r) => wallString(r.t, tz));
  const tr = list.map((m) => ({
    type: 'bar',
    name: m.legend,
    x,
    y: rows.map((r) => r[m.key]),
    marker: { color: c[m.key] || c.text2 },
    width: 2.2 * HOUR,
    hoverinfo: 'none',
    showlegend: false,
  }));
  tr.push({ type: 'scatter', mode: 'markers', name: 'Anomaly', x, y: rows.map((r) => r.anomaly), marker: { symbol: 'diamond', size: 8, color: c.text, line: { color: c.surface, width: 1 } }, hoverinfo: 'none', showlegend: false });
  splitSp.center = centre();
  const t0 = D.t0;
  const t1 = D.live ? Math.max(D.lastObs, D.T) + DAY : D.t1;
  // The same tide-only shading as the main plot, on a hidden axis of its own.
  const shade = tideShade(xyOf(D.tide, tz, t0, t1), 'y2', alpha(themeColors().obs, 0.09));
  if (shade) tr.unshift(...shade);
  const height = phone ? 200 : 230;
  const margin = { l: phone ? 40 : 56, r: phone ? 8 : 16, t: 6, b: 26 };
  const layout = {
    height,
    margin,
    yaxis2: { overlaying: 'y', visible: false, fixedrange: true, range: tideAxisRange() },
    shapes: moonShapes(t0, t1, tz, themeColors(), 1 - 6 / Math.max(1, height - margin.t - margin.b)),
    paper_bgcolor: c.surface,
    plot_bgcolor: c.surface,
    font: { family: c.font, color: c.text2, size: phone ? 11 : 12 },
    barmode: 'relative',
    showlegend: false,
    hovermode: false,
    dragmode: false,
    xaxis: { type: 'date', range: splitSp.xRange(), ...hourTicks(t0, t1, tz, phone ? 12 : 6), gridcolor: c.grid, linecolor: c.axis, fixedrange: true, tickfont: { size: 11, color: c.text2 } },
    yaxis: { title: { text: 'ft', font: { size: 11 } }, gridcolor: c.grid, zeroline: true, zerolinecolor: c.axis, fixedrange: true, tickformat: '.1f' },
  };
  window.Plotly.react(node, tr, layout, plotlyConfig({ responsive: true, displaylogo: false, displayModeBar: false, scrollZoom: false, doubleClick: false }));
  splitSp.afterDraw();
  renderSplitLegend(list, c);
  renderSplitReadout(splitSp.center);
}

function renderSplitLegend(list, c) {
  const items = list.map((m) => {
    const e = el('span', 'home-leg');
    const k = el('span', 'home-leg-box');
    k.style.setProperty('--c', c[m.key] || c.text2);
    e.append(k, SHORT[m.key] || m.short);
    return e;
  });
  const a = el('span', 'home-leg');
  a.append(el('span', 'home-leg-diamond'), 'Anomaly');
  items.push(a);
  $('home-split-legend').replaceChildren(...items);
}

/** Small value boxes for the high tide nearest the bullseye. */
function renderSplitReadout(t) {
  const out = $('home-split-readout');
  if (!D || !D.rows.length || !Number.isFinite(t)) return;
  const rows = D.rows.filter((r) => !r.missing.length && Number.isFinite(r.anomaly));
  let best = null;
  for (const r of rows) if (!best || Math.abs(r.t - t) < Math.abs(best.t - t)) best = r;
  if (!best || Math.abs(best.t - t) > 13 * HOUR) {
    out.replaceChildren(el('span', 'muted', 'No split high tide near this time'));
    return;
  }
  const c = mechColors();
  const chips = [el('span', 'home-split-time', `High tide ${hmDay(best.t, host.tz())}`)];
  const chip = (name, v, color) => {
    const e = el('span', 'home-chip');
    e.style.setProperty('--c', color);
    e.append(`${name} `, el('b', '', sf2(v)));
    return e;
  };
  chips.push(chip('Anomaly', best.anomaly, c.text));
  for (const m of mechanismList(D.cfg)) if (Number.isFinite(best[m.key])) chips.push(chip(SHORT[m.key] || m.short, best[m.key], c[m.key] || c.text2));
  out.replaceChildren(...chips);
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
  const T = Number.isFinite(D.lastObs) && D.live ? D.lastObs : D.T;
  const dObs = ip(D.obs, T) - ip(D.obs, T - LUNAR_DAY);
  const dTide = interp(D.tide, T, 30 * MINUTE) - interp(D.tide, T - LUNAR_DAY, 30 * MINUTE);
  $('home-more-explorer').textContent = Number.isFinite(dObs)
    ? `Since one tidal cycle earlier (24 h 50 min), the water level changed ${sf2(dObs)} ft; the tide alone ${sf2(dTide)} ft.`
    : 'Compare the water level with one tidal cycle earlier, cycle by cycle.';
  const d = D.decs[0];
  const row = d ? valuesAt(d.dec, T) : null;
  const top = row ? topContributions(row, mechanismList(d.cfg), { max: 1 }) : [];
  $('home-more-mech').textContent = top.length
    ? `The anomaly of ${sf2(row.anomaly)} ft is mostly ${top[0].name.toLowerCase()} (${sf2(top[0].value)} ft).`
    : 'What raises or lowers the water level: air pressure, the ocean, Delta outflow.';
}
