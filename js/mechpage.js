// Mechanisms tab: loads the data for a window, splits non-tidal (observed − tide) into mechanisms
// (js/mechanisms.js) and renders the figure, summary and tables. The window runs from the
// chosen number of days before the time of interest to half a tidal cycle after it. State lives
// in the hash: #mechanisms?t=2026-12-01T08:00Z&days=14&coef=fit&flood=7.9 (no t: the latest
// reading).

import { REGIONS, obsSourceLabel, datumName } from './config.js';
import { fmtDateTime, fmtInterval, fmtSignedHM, toInputValue, parseWallString, relativeDayWord, MINUTE, HOUR, DAY } from './time.js';
import { EVENT_TYPES, EVENT_NAMES, LUNAR_DAY, findEvent, createCycleMapper, sliceSeries, mapSeries } from './tides.js';
import { latestObserved, loadObserved, loadPredicted, loadCovariate } from './data/load.js';
import { cdecStationUrl, noaaStationUrl } from './links.js';
import {
  SF_STATION,
  COASTAL_STATION,
  COASTAL_AVERAGE,
  REPORT,
  P_REF,
  mechanismList,
  mechSiteConfig,
  highWaterLag,
  sfOceanSignal,
  coastalLevel,
  reportCoefficients,
  fitCoefficients,
  decompose,
  highTideBreakdown,
  mechanismParts,
  valuesAt,
  windowMeans,
} from './mechanisms.js';
import { buildMechFigure } from './mechplot.js';
import { isTouch, plotlyConfig, enableTapInspect } from './touch.js';
import { IB_FT_PER_MB } from './analysis.js';

export const MECH_HASH = '#mechanisms';
const DAY_CHOICES = [3, 7, 14, 30];
const DEFAULT_DAYS = 14;
/** How far the window runs past the time of interest: half a tidal cycle, as in the Explorer. */
const TAIL = LUNAR_DAY / 2;

const $ = (id) => document.getElementById(id);
let host = null; // { ready, sites(), site(), setSite(id), tz(), invalidateRecent() }
let wired = false;
let busy = 0;
let lastRender = null;
let resizeTimer = 0;

// ---------------------------------------------------------------------------
// State in the hash
// ---------------------------------------------------------------------------

export function isMechHash(hash = location.hash) {
  return hash === MECH_HASH || hash.startsWith(MECH_HASH + '?');
}

function readState() {
  const q = new URLSearchParams(location.hash.slice(MECH_HASH.length + 1));
  const days = Number(q.get('days'));
  // 'end' is how links made before the time of interest named it.
  const tq = q.get('t') || q.get('end');
  const t = tq ? Date.parse(tq) : NaN;
  const flood = q.get('flood');
  return {
    days: DAY_CHOICES.includes(days) ? days : DEFAULT_DAYS,
    t: Number.isFinite(t) ? t : null, // null = latest reading
    coef: q.get('coef') === 'fit' ? 'fit' : 'report',
    flood: flood === 'none' ? 'none' : flood != null && flood !== '' && Number.isFinite(Number(flood)) ? Number(flood) : null, // null = site default
  };
}

/** The hash for a state (omitting defaults). */
export function mechHash(s) {
  const q = new URLSearchParams();
  if (s.t != null) q.set('t', new Date(s.t).toISOString().slice(0, 16) + 'Z');
  if (s.days !== DEFAULT_DAYS) q.set('days', String(s.days));
  if (s.coef === 'fit') q.set('coef', 'fit');
  if (s.flood != null) q.set('flood', String(s.flood));
  const qs = q.toString();
  return MECH_HASH + (qs ? '?' + qs : '');
}

let lastHash = MECH_HASH;

/** The hash to return to when the tab is chosen again: its last state. */
export function mechTabHash() {
  return lastHash;
}

function writeState(s) {
  lastHash = mechHash(s);
  history.replaceState(null, '', location.pathname + location.search + lastHash);
}

/** Change the state, then reload. */
function update(fn) {
  const s = readState();
  fn(s);
  writeState(s);
  refresh();
}

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------

function option(value, text, title) {
  const o = document.createElement('option');
  o.value = value;
  o.textContent = text;
  if (title) o.title = title;
  return o;
}

function buildSiteSelect() {
  const sel = $('mech-site');
  sel.replaceChildren();
  const sites = host.sites();
  for (const r of [...REGIONS, { key: 'custom', label: 'Your sites' }]) {
    const g = document.createElement('optgroup');
    g.label = r.label;
    for (const s of sites.filter((x) => x.region === r.key && x.obs)) g.append(option(s.id, `${s.name} (${obsSourceLabel(s)})`, s.longName));
    if (g.children.length) sel.append(g);
  }
  sel.value = host.site().id;
}

function syncControls(s) {
  buildSiteSelect();
  $('mech-days').value = String(s.days);
  for (const r of document.querySelectorAll('input[name="mech-coef"]')) r.checked = r.value === s.coef;
}

/** "Thursday (today) · latest reading · HHW": the weekday the date field leaves out, and how it was set. */
function toiNote(L, tz) {
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long' }).format(new Date(L.T));
  const rel = relativeDayWord(L.T, Date.now(), tz);
  const day = ['today', 'yesterday', 'tomorrow'].includes(rel) ? `${weekday} (${rel})` : weekday;
  const at = L.events.find((e) => Math.abs(e.t - L.T) < MINUTE);
  return [day, L.follow ? 'latest reading' : '', at ? at.type : ''].filter(Boolean).join(' · ');
}

/** A short message in place of the time of interest's note, until the next load. */
function say(text) {
  const n = $('mech-toi-note');
  n.textContent = text;
  n.classList.add('is-message');
}

/** Options of the "Shift time of interest to…" menu: each tide's offset from the time of interest. */
function updateShiftOptions() {
  const L = lastRender && lastRender.L;
  const tz = host ? host.tz() : 'UTC';
  const dir = $('mech-shift-dir').value;
  const sel = $('mech-shift-type');
  for (const o of sel.options) {
    const e = L ? findEvent(L.events, o.value, L.T, dir) : null;
    const late = !!e && Number.isFinite(L.latest) && e.t > L.latest;
    o.textContent = e && !late ? `${o.value} (${fmtSignedHM(e.t - L.T)})` : `${o.value} (—)`;
    o.disabled = !e || late;
    o.title = !e ? 'Not in the loaded tides' : `${EVENT_NAMES[o.value]} at ${fmtDateTime(e.t, tz)}${late ? ', after the latest reading' : ''}`;
  }
  const cur = sel.selectedOptions[0];
  $('mech-shift').title = cur && !cur.disabled ? `Move the time of interest to the ${dir} ${cur.title}` : '';
}

/** Move the time of interest to t; at or past the latest reading it follows the latest reading. */
function setToi(t) {
  const L = lastRender && lastRender.L;
  const latest = L && Number.isFinite(L.latest) ? L.latest : Infinity;
  if (t >= latest && L && L.follow) {
    say('The time of interest is already the latest reading.');
    return;
  }
  update((s) => (s.t = t >= latest ? null : Math.round(t / MINUTE) * MINUTE));
}

function shiftToTide() {
  const L = lastRender && lastRender.L;
  if (!L) return;
  const dir = $('mech-shift-dir').value;
  const type = $('mech-shift-type').value;
  const e = findEvent(L.events, type, L.T, dir);
  if (!e) say(`There is no ${dir} ${type} in the loaded tides.`);
  else if (Number.isFinite(L.latest) && e.t > L.latest) say(`The ${dir} ${type}, ${fmtDateTime(e.t, host.tz())}, is after the latest reading.`);
  else setToi(e.t);
}

function step(kind) {
  const L = lastRender && lastRender.L;
  if (!L) return;
  let t;
  if (kind === '-cycle' || kind === 'cycle') {
    // The same point in the tide one tidal cycle away (as the Explorer's steps).
    const mapper = createCycleMapper({ events: L.events });
    t = kind === 'cycle' ? mapper.forward(L.T) : mapper.back(L.T);
  } else t = L.T + Number(kind) * MINUTE;
  if (Number.isFinite(t)) setToi(t);
}

function wire() {
  if (wired) return;
  wired = true;
  const days = $('mech-days');
  for (const d of DAY_CHOICES) days.append(option(String(d), `${d} days before`));
  for (const t of EVENT_TYPES) $('mech-shift-type').append(option(t, t));
  $('mech-site').addEventListener('change', (e) => {
    host.setSite(e.target.value);
    update((s) => (s.flood = null)); // back to the new site's default
  });
  $('mech-days').addEventListener('change', () => update((s) => (s.days = Number($('mech-days').value))));
  $('mech-toi').addEventListener('change', () => {
    const t = parseWallString($('mech-toi').value, host.tz());
    if (Number.isFinite(t)) setToi(t);
  });
  $('mech-latest').addEventListener('click', () => {
    if (host.invalidateRecent) host.invalidateRecent();
    update((s) => (s.t = null));
  });
  $('mech-shift-dir').addEventListener('change', updateShiftOptions);
  $('mech-shift-type').addEventListener('change', updateShiftOptions);
  $('mech-shift').addEventListener('click', shiftToTide);
  for (const b of document.querySelectorAll('[data-mstep]')) b.addEventListener('click', () => step(b.dataset.mstep));
  for (const r of document.querySelectorAll('input[name="mech-coef"]')) r.addEventListener('change', () => update((s) => (s.coef = r.value)));
  $('mech-flood').addEventListener('change', () =>
    update((s) => {
      const v = $('mech-flood').value.trim();
      s.flood = v === '' ? 'none' : Number.isFinite(Number(v)) ? Number(v) : null;
    }),
  );
  window.addEventListener('resize', () => {
    if ($('page-mech').hidden || !lastRender) return;
    // The figure's legends wrap with its width, so it is rebuilt rather than only resized.
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => draw(lastRender.L, lastRender.R, host.tz()), 150);
  });
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

const sfSurgeDef = { kind: 'noaa-surge', station: SF_STATION.id, datum: 'MLLW' };
const sfPressureDef = { kind: 'noaa-met', product: 'air_pressure', station: SF_STATION.id };
const sfPredSite = { noaa: { station: SF_STATION.id, datum: 'MLLW' } };
const coastalSurgeDef = { kind: 'noaa-surge', station: COASTAL_STATION.id, datum: 'MLLW' };
const coastalPressureDef = { kind: 'noaa-met', product: 'air_pressure', station: COASTAL_STATION.id };
const none = Promise.resolve({ series: null });

async function load(site, s) {
  const latestR = await latestObserved(site);
  const latest = Number.isFinite(latestR.t) ? latestR.t : NaN;
  const follow = s.t == null || (Number.isFinite(latest) && s.t >= latest);
  const T = follow ? (Number.isFinite(latest) ? latest : Date.now()) : s.t;
  const t0 = T - s.days * DAY;
  const t1 = T + TAIL;
  const pad = 10 * HOUR; // the Golden Gate signal is read up to ~9 h earlier
  const cfg0 = mechSiteConfig(site);
  // The coastal sea level averages the 25 hours before each time.
  const cFrom = t0 - pad - COASTAL_AVERAGE - HOUR;
  const [obs, pred, sfPred, sfAnom, sfP, localP, outflow, cAnom, cP] = await Promise.all([
    loadObserved(site, t0, t1),
    // Predictions run on past the window, for "next" tides and "+1 cycle".
    loadPredicted(site, t0 - 6 * HOUR, T + 1.5 * DAY),
    loadPredicted(sfPredSite, t0 - DAY, t1 + 6 * HOUR),
    loadCovariate(sfSurgeDef, t0 - pad, t1),
    loadCovariate(sfPressureDef, t0 - pad, t1),
    site.covariates && site.covariates.pressure ? loadCovariate(site.covariates.pressure, t0 - pad, t1) : none,
    site.covariates && site.covariates.outflow ? loadCovariate(site.covariates.outflow, t0, t1) : none,
    cfg0.coastal != null ? loadCovariate(coastalSurgeDef, cFrom, t1) : none,
    cfg0.coastal != null ? loadCovariate(coastalPressureDef, cFrom, t1) : none,
  ]);
  let lag = highWaterLag(pred.events, sfPred.events);
  const lagSource = Number.isFinite(lag) ? 'computed' : 'report';
  if (!Number.isFinite(lag)) lag = cfg0.ocean == null ? 0 : REPORT.lagSfToPc;
  // Pressure differs little across the area (at most ~2 mb between San Francisco and Port
  // Chicago in the report), so when one of the two sources has no data the other stands in.
  const has = (r) => !!(r && r.series && r.series.length);
  const localDef = localP.def || (site.covariates && site.covariates.pressure);
  let sfPressure = sfP.series;
  let localPressure = localP.series;
  let pressureNote = '';
  let sfPressureLabel = 'San Francisco pressure';
  if (!has(sfP) && has(localP) && localDef && localDef.station !== SF_STATION.id) {
    sfPressure = localP.series;
    sfPressureLabel = `${localDef.source} pressure`;
    pressureNote = `San Francisco pressure has no data for this window, so pressure from ${localDef.source} is used in its place (the report found them within 2 mb of each other).`;
  } else if (!has(localP) && has(sfP)) {
    localPressure = sfP.series;
    pressureNote = `${localDef ? localDef.source : 'The site’s pressure source'} has no data for this window, so San Francisco pressure is used in its place.`;
  }
  const sfOcean = has(sfAnom) && sfPressure && sfPressure.length ? sfOceanSignal(sfAnom.series, sfPressure) : null;
  // Coastal sea level from Monterey, with its own pressure (or San Francisco's) removed.
  let coastal = null;
  let coastalNote = '';
  if (cfg0.coastal != null) {
    const cPressure = has(cP) ? cP.series : sfPressure && sfPressure.length ? sfPressure : null;
    coastal = has(cAnom) && cPressure ? coastalLevel(cAnom.series, cPressure, cFrom, t1) : null;
    if (!coastal || !coastal.length) {
      coastal = null;
      coastalNote =
        `${COASTAL_STATION.name} has no sea level data for this window, so the coastal sea level (El Niño, Kelvin waves) is not split off` +
        (cfg0.ocean != null ? ': it stays part of the Golden Gate signal.' : '.');
    } else if (!has(cP)) {
      coastalNote = `${COASTAL_STATION.name} has no pressure data for this window, so ${sfPressureLabel} is used to remove the pressure effect from its sea level.`;
    }
  }
  const cfg = coastal ? cfg0 : { ...cfg0, coastal: null };
  const inp = {
    obs: obs.series,
    pred: pred.curve,
    datumOffset: site.datumOffset ? site.datumOffset.value : null,
    t0,
    t1,
    pressure: localPressure,
    sfPressure,
    sfOcean,
    coastal,
    outflow: outflow.series,
    lag,
  };
  return {
    site, cfg, inp, T, follow, latest, t0, t1, lag, lagSource, pressureNote, sfPressureLabel, coastalNote,
    events: pred.events,
    predCurve: pred.curve,
    errors: { obs: obs.error, pred: pred.error, sfAnom: sfAnom.error, sfP: sfP.error, localP: localP.error, outflow: outflow.error, cAnom: cAnom.error, cP: cP.error },
    pressureDef: cfg.pressure === 'sf' ? null : (localP.def || (site.covariates && site.covariates.pressure)),
    outflowDef: outflow.def || (site.covariates && site.covariates.outflow),
  };
}

/**
 * The split for the Home tab: the anomaly and each mechanism (the report's coefficients) over
 * the 3 days before T and half a tidal cycle after it, as the Mechanisms tab works it out.
 */
export async function splitAround(site, T) {
  const L = await load(site, { t: T, days: 3, coef: 'report', flood: null });
  return { dec: decompose(L.inp, L.cfg, reportCoefficients(L.cfg)), cfg: L.cfg, errors: L.errors };
}

function compute(L, s) {
  const { cfg, inp, site } = L;
  let coeffs = reportCoefficients(cfg);
  let fit = null;
  let fitNote = '';
  if (s.coef === 'fit') {
    fit = fitCoefficients(inp, cfg);
    if (fit.ok) coeffs = fit.coeffs;
    else fitNote = `Could not fit this window (${fit.reason}); the report’s coefficients are shown instead.`;
  }
  const dec = decompose(inp, cfg, coeffs);
  const rows = highTideBreakdown(dec, L.events, inp.obs, L.t0, L.t1);
  let flood = null;
  if (s.flood === 'none') flood = null;
  else if (Number.isFinite(s.flood)) flood = { value: s.flood, label: 'Flood level', phrase: 'flood level' };
  else if (cfg.flood) flood = cfg.flood;
  // The time of interest: the split there, the high tide at it (predicted or observed peak
  // within 1.5 h), and otherwise the latest high tide before it with an observed peak.
  const at = valuesAt(dec, L.T);
  const dist = (r) => Math.min(Math.abs(r.t - L.T), Number.isFinite(r.obsT) ? Math.abs(r.obsT - L.T) : Infinity);
  const focusRow = rows.reduce((b, r) => (dist(r) <= 1.5 * HOUR && (!b || dist(r) < dist(b)) ? r : b), null);
  const before = rows.filter((r) => r.t <= L.T && Number.isFinite(r.anomaly));
  const prevRow = before.length ? before[before.length - 1] : null;
  return { dec, rows, coeffs, fit, fitNote, flood, site, at, focusRow, prevRow };
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/** A table; each row is an array of cells, or { cells, cls, title } for a styled row. */
function table(columns, rows, empty = 'No data') {
  const wrap = el('div', 'table-wrap');
  const t = el('table', 'data-table');
  const hr = el('tr');
  for (const c of columns) {
    const th = el('th', c.num ? 'num' : '', c.label);
    th.scope = 'col';
    if (c.title) th.title = c.title;
    hr.append(th);
  }
  t.append(el('thead'));
  t.tHead.append(hr);
  const tb = el('tbody');
  if (!rows.length) {
    const tr = el('tr');
    const td = el('td', 'empty', empty);
    td.colSpan = columns.length;
    tr.append(td);
    tb.append(tr);
  }
  for (const r of rows) {
    const row = Array.isArray(r) ? { cells: r } : r;
    const tr = el('tr', row.cls || '');
    if (row.title) tr.title = row.title;
    row.cells.forEach((cell, i) => {
      const c = cell && typeof cell === 'object' ? cell : { text: cell };
      const td = el('td', [columns[i].num ? 'num' : '', c.cls || ''].join(' ').trim(), c.text == null ? '—' : String(c.text));
      if (c.title) td.title = c.title;
      td.dataset.label = columns[i].label || ''; // phone: rows become labelled cards (css/app.css)
      tr.append(td);
    });
    tb.append(tr);
  }
  t.append(tb);
  wrap.append(t);
  return wrap;
}

const sg = (v, d = 2) => (Number.isFinite(v) ? (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(d) : '—');
const f2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '—');
const MISSING_NAME = { ocean: 'the Golden Gate signal', coastal: 'the coastal sea level (Monterey)', pressure: 'pressure', outflow: 'outflow' };
const missingText = (keys) => keys.map((k) => MISSING_NAME[k]).join(' or ');
/** Margin below a flood level: plain when below, "−0.17" (highlighted) when above. */
const margin = (m) => (m >= 0 ? m.toFixed(2) : { text: '−' + Math.abs(m).toFixed(2), cls: 'warn', title: `${Math.abs(m).toFixed(2)} ft above the flood level` });

function renderSummary(L, R, tz) {
  const box = $('mech-summary');
  box.replaceChildren();
  const { site, cfg } = L;
  const { dec, rows } = R;
  const mech = mechanismList(cfg);
  const list = el('ul', 'statement-list');
  const li = (text, cls) => list.append(el('li', cls, text));
  if (!dec.t.length) {
    li(`No observed data for ${site.name} in this window.`, 'muted');
    box.append(list);
    return;
  }
  const tideName = (r) => (EVENT_NAMES[r.type] || 'high water').toLowerCase();
  const aboveBelow = (v) => `${Math.abs(v).toFixed(2)} ft ${v >= 0 ? 'above' : 'below'}`;
  const split = (r) => (Number.isFinite(r.unexplained) ? `Split: ${mechanismParts(r, mech)}.` : `Not split: no data for ${missingText(r.missing)} at that time.`);
  const tide = (r, lead) =>
    `${lead} (${tideName(r)}), ${fmtDateTime(r.obsT, tz)}: observed ${f2(r.observed)} ft, ${aboveBelow(r.anomaly)} the tide-only ${f2(r.predicted)} ft. ${split(r)}`;
  const flood = (r) => {
    if (!R.flood || !r) return;
    const m = R.flood.value - r.observed;
    li(`That is ${Math.abs(m).toFixed(2)} ft ${m >= 0 ? 'below' : 'above'} the ${R.flood.phrase} (${f2(R.flood.value)} ft).`);
  };
  // 1. The time of interest: the high tide at it, or the split at that moment.
  const focus = R.focusRow && Number.isFinite(R.focusRow.anomaly) ? R.focusRow : null;
  let described = null;
  if (focus) {
    li(tide(focus, 'High tide at the time of interest'));
    flood(focus);
    described = focus;
  } else {
    if (R.at) {
      li(
        `Time of interest, ${fmtDateTime(R.at.t, tz)}: observed ${f2(R.at.observed)} ft, ${aboveBelow(R.at.anomaly)} the tide-only ${f2(R.at.predicted)} ft. ` +
          (Number.isFinite(R.at.unexplained) ? `Split: ${mechanismParts(R.at, mech)}.` : `Not split: no data for ${missingText(R.at.missing)} at that time.`),
      );
    } else {
      li(`No observed reading within 30 minutes of the time of interest (${fmtDateTime(L.T, tz)}).`, 'muted');
    }
    if (R.prevRow) {
      li(tide(R.prevRow, 'Latest high tide before it'));
      flood(R.prevRow);
      described = R.prevRow;
    }
  }
  // 2. The largest high-tide anomaly in the window.
  const seen = rows.filter((r) => Number.isFinite(r.anomaly));
  const peak = seen.reduce((best, r) => (!best || r.anomaly > best.anomaly ? r : best), null);
  if (peak && peak !== described) {
    li(`Largest at a high tide in the window: ${sg(peak.anomaly)} ft, ${fmtDateTime(peak.obsT, tz)} (observed ${f2(peak.observed)} ft). ${split(peak)}`);
  }
  // 3. The window as a whole.
  const m = windowMeans(dec);
  if (!m) {
    const missing = dec.keys.filter((k) => dec.missing[k] === dec.t.length);
    li(`Non-tidal (observed − tide) cannot be split into mechanisms in this window: ${missing.length ? `there is no data for ${missingText(missing)}` : 'no time has data for every mechanism'}.`, 'warn');
  } else {
    const lead =
      dec.offsetMode === 'relative'
        ? `Averaged over the window, non-tidal (observed − tide) was ${sg(m.anomaly)} ft (its level set to match the mechanisms, as no datum conversion is known):`
        : `Averaged over the window, non-tidal (observed − tide) was ${sg(m.anomaly)} ft:`;
    li(`${lead} ${mechanismParts(m, mech)}. The unexplained part varies by ±${m.unexplainedSd.toFixed(2)} ft (standard deviation) around its average.`);
  }
  box.append(list);
}

function renderNotes(L, R) {
  const box = $('mech-notes');
  box.replaceChildren();
  const { site, cfg } = L;
  const { dec } = R;
  const add = (text) => box.append(el('p', '', text));
  add(cfg.note);
  if (cfg.coastal != null) {
    add(
      `The coastal sea level is ${COASTAL_STATION.name}’s non-tidal (observed − tide), minus its pressure effect, averaged over the past 25 hours (which removes the tide). ` +
        'It changes over days to months: El Niño and the coastal Kelvin waves it sends north raise it, upwelling lowers it, and it includes the rise in sea level since the 1983–2001 mean sea level NOAA’s predictions are based on. ' +
        (cfg.ocean != null
          ? `It reaches ${site.name} as part of the Golden Gate signal, so it takes that signal’s factor and delay; the Golden Gate term is then the rest of that signal.`
          : 'On 25-hour averages San Francisco follows Monterey closely (r = 0.96–0.98, slope 1.06–1.08, in 2015–16 and 2026), so it is applied with factor 1.'),
    );
  }
  if (L.coastalNote) add(L.coastalNote);
  if (dec.offsetMode === 'relative') {
    add(
      `No datum conversion is known for ${site.name}, so the level of its non-tidal (observed − tide) is unknown. It is set so that the unexplained part averages zero over the window ` +
        `(tide-only curve shifted ${sg(dec.offset)} ft): the mechanisms are taken to account for the average level, and the unexplained part shows departures from it. Observed levels, and the flood level, are as measured (${datumName(site.obs.datum)}).`,
    );
  } else if (site.datumOffset && site.datumOffset.value) add(`The tide-only curve is ${site.datumOffset.phrase || `shifted ${sg(site.datumOffset.value)} ft (${site.datumOffset.label})`}.`);
  if (cfg.ocean != null) {
    const lagText = fmtInterval(L.lag);
    add(
      L.lagSource === 'computed'
        ? `The Golden Gate signal is read ${lagText} earlier: the median time from a San Francisco high tide to the next high tide at ${site.name} in NOAA’s predictions for this window. (The report found 2 h 23 min to Port Chicago.)`
        : `NOAA high-tide predictions could not be paired for this window, so the report’s 2 h 23 min (San Francisco to Port Chicago) is used.`,
    );
  }
  for (const [k, label] of [['ocean', 'Golden Gate signal'], ['coastal', 'coastal sea level'], ['pressure', 'pressure'], ['outflow', 'outflow']]) {
    if (!dec.keys.includes(k)) continue;
    const pct = Math.round((100 * dec.missing[k]) / Math.max(1, dec.t.length));
    // Short gaps are normal (sources publish on different schedules); mention longer ones.
    if (pct >= 3) add(`No ${label} data for ${pct}% of the window: there, non-tidal (observed − tide) is not split into mechanisms.`);
  }
  if (L.pressureNote) add(L.pressureNote);
  if (R.flood && R.flood.note) add(R.flood.note);
  if (R.fitNote) add(R.fitNote);
  if (R.fit && R.fit.ok && R.fit.coastalFixed) add('In the fit, the coastal sea level keeps its factor of 1: it is measured, not fitted. The other coefficients are fitted to what is left after it.');
  if (R.fit && R.fit.ok && R.fit.collinear.length) {
    const name = { pressure: 'pressure', ocean: 'the Golden Gate signal', outflow: 'outflow' };
    const pairs = R.fit.collinear.map((c) => `${name[c.a]} and ${name[c.b]} (r = ${c.r.toFixed(2)})`).join('; ');
    add(
      `In this window ${pairs} moved together, so the fit cannot tell their effects apart well and the fitted coefficients can trade off against each other. ` +
        'Compare them with the report’s values, or use a longer window.',
    );
  }
  if (R.fit && R.fit.ok && R.coeffs.pressure) {
    // The physical inverse-barometer response is about 1 cm per mb.
    const ratio = -R.coeffs.pressure / IB_FT_PER_MB;
    if (ratio < 0) add('The fitted pressure response has the wrong sign for the inverse-barometer effect (water should rise as pressure falls): other effects dominate this window.');
    else if (ratio > 1.5 || ratio < 0.5) {
      add(
        `The fitted pressure response, ${Math.abs(R.coeffs.pressure).toFixed(3)} ft per mb, is ${ratio.toFixed(1)} times the inverse-barometer value (about ${IB_FT_PER_MB} ft per mb). ` +
          (ratio > 1.5 ? 'Storms bring wind setup together with low pressure, so the pressure term is probably taking up some wind effect.' : 'Other effects may be masking the pressure response in this window.'),
      );
    }
  }
  if (cfg.outflow === 0 && R.coeffs.mode === 'report') add('Delta outflow is not applied here in the report’s coefficients; choose “Fit to this window” to estimate it from the data.');
}

function renderCoefficients(L, R) {
  const { cfg } = L;
  const c = R.coeffs;
  const fit = c.mode === 'fit';
  const src = (calibrated) => (fit ? 'Fitted to this window' : calibrated ? 'van der Kooij (2020)' : 'van der Kooij (2020), not calibrated here');
  const lagText = fmtInterval(L.lag);
  const split = cfg.coastal != null;
  const rows = [];
  if (split) {
    rows.push([
      'Coastal sea level',
      `× ${f2(c.coastal)}`,
      cfg.ocean != null
        ? `Coastal sea level (${COASTAL_STATION.name}), ${lagText} earlier: it arrives with the Golden Gate signal`
        : `${COASTAL_STATION.name} (NOAA ${COASTAL_STATION.id}) non-tidal (observed − tide), minus its pressure effect, averaged over the past 25 hours`,
      cfg.ocean != null
        ? fit
          ? 'Fitted with the Golden Gate signal'
          : 'The Golden Gate signal’s factor'
        : 'Measured, not fitted: San Francisco follows Monterey with slope 1.06–1.08 (r = 0.96–0.98) on 25-hour averages',
    ]);
  }
  if (cfg.ocean != null) {
    rows.push([
      split ? 'Ocean signal, short-term (Golden Gate)' : 'Ocean signal (Golden Gate)',
      `× ${f2(c.ocean)}`,
      `San Francisco anomaly minus its pressure effect${split ? ' and the coastal sea level' : ''}, ${lagText} earlier`,
      fit ? src() : `${src(cfg.calibrated)}: 0.89 to Port Chicago${cfg.ocean !== REPORT.factorSfToPc && cfg.ocean !== 1 ? ', × 0.98 to Mallard Island' : ''}`,
    ]);
  }
  rows.push([
    'Air pressure',
    `${sg(c.pressure, 4)} ft per mb`,
    `${cfg.pressure === 'sf' ? `${L.sfPressureLabel}, ${lagText} earlier,` : 'Pressure at ' + (L.pressureDef ? L.pressureDef.source : 'the site')} minus ${P_REF.toFixed(1)} mb`,
    fit ? src() : `${src(true)}: −0.0094 m/mb at San Francisco${cfg.pressure === 'sf' ? ` × ${cfg.ocean.toFixed(3)}` : ''}`,
  ]);
  rows.push([
    'Delta outflow',
    fit ? `${sg(c.outflow * 1000, 3)} ft per 1000 m³/s` : c.outflow ? `× ${f2(c.outflow)}` : 'not applied',
    fit ? 'Daily outflow (CDEC DTO) above 600 m³/s' : 'Daily outflow (CDEC DTO): (3.42e-5·Q + 0.0081) m when Q > 600 m³/s',
    fit ? src() : c.outflow ? `${src(cfg.calibrated)}${c.outflow !== 1 ? ' × 0.98' : ''}` : 'Not significant at San Francisco in the report',
  ]);
  if (fit) rows.push(['Constant (in unexplained)', `${sg(c.constant)} ft`, '', 'Fitted to this window']);
  const box = $('mech-coeffs');
  box.replaceChildren(table([{ label: 'Mechanism' }, { label: 'Coefficient' }, { label: 'Driver' }, { label: 'Source' }], rows));
  if (fit && R.fit && R.fit.ok) {
    const dropped = R.fit.dropped.length ? ` Left out (no variation in this window): ${R.fit.dropped.join(', ')}.` : '';
    const what = R.fit.coastalFixed ? 'of non-tidal (observed − tide) minus the coastal sea level' : 'of non-tidal (observed − tide) and the drivers';
    box.append(
      el(
        'p',
        'table-note',
        `Fitted to 25-hour averages ${what}, which remove what varies at tidal periods: R² = ${R.fit.r2.toFixed(2)}, RMSE = ${R.fit.rmse.toFixed(2)} ft, ${R.fit.n} hourly values.${dropped}`,
      ),
    );
  }
}

function renderHighTides(L, R, tz) {
  const mech = mechanismList(L.cfg);
  const cols = [
    { label: 'High tide' },
    { label: 'Tide' },
    { label: 'Tide only (ft)', num: true },
    { label: 'Observed peak (ft)', num: true },
    { label: 'Obs. − pred. (ft)', num: true },
    ...mech.map((m) => ({ label: m.short + ' (ft)', num: true, title: m.label })),
    ...(R.flood ? [{ label: 'Below flood level (ft)', num: true, title: `${R.flood.label}: ${f2(R.flood.value)} ft. Negative: the observed peak was above it.` }] : []),
  ];
  // The high tide the summary describes (at, or else before, the time of interest) is marked.
  const marked = R.focusRow && Number.isFinite(R.focusRow.anomaly) ? R.focusRow : R.focusRow || R.prevRow;
  // High tides whose peak may still be to come: the 2.5 h after them are not all observed yet.
  const notYet = (r) => !Number.isFinite(r.anomaly) && Number.isFinite(L.latest) && r.t + 2.5 * HOUR > L.latest;
  const rows = R.rows.map((r) => ({
    cls: r === marked ? 'is-toi' : '',
    title: r === marked ? (r === R.focusRow ? 'The high tide at the time of interest' : 'The latest high tide before the time of interest') : '',
    cells: [
      fmtDateTime(r.t, tz),
      r.type || 'High',
      f2(r.predicted),
      notYet(r) ? { text: 'not yet', cls: 'muted', title: 'After the latest reading' } : r.gap ? { text: 'gap in record', cls: 'muted' } : f2(r.observed),
      sg(r.anomaly),
      ...mech.map((m) => {
        if (!Number.isFinite(r.anomaly) || !r.missing || !r.missing.length) return sg(r[m.key]);
        if (m.key === 'unexplained') return { text: '—', cls: 'muted', title: `Not split: no data for ${missingText(r.missing)} at this time` };
        return r.missing.includes(m.key) ? { text: 'no data', cls: 'muted' } : sg(r[m.key]);
      }),
      ...(R.flood ? [Number.isFinite(r.observed) ? margin(R.flood.value - r.observed) : '—'] : []),
    ],
  }));
  $('mech-tides').replaceChildren(table(cols, rows.reverse(), 'No high tides in this window'));
}

function renderSources(L) {
  const { site, cfg } = L;
  const box = $('mech-sources');
  box.replaceChildren();
  const ul = el('ul');
  const link = (href, text) => {
    const a = el('a', '', text);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    return a;
  };
  const item = (...parts) => {
    const li = el('li');
    li.append(...parts);
    ul.append(li);
  };
  const o = site.obs;
  item(
    'Observed: ',
    o.source === 'cdec' ? link(cdecStationUrl(o.station), `CDEC ${o.station}`) : link(noaaStationUrl(o.station), `NOAA ${o.station}`),
    '. Tide only: ',
    link(noaaStationUrl(site.noaa.station), `NOAA ${site.noaa.station}`),
    ` (${datumName(site.noaa.datum)}).`,
  );
  item('Golden Gate signal and San Francisco pressure: ', link(noaaStationUrl(SF_STATION.id), `NOAA ${SF_STATION.id} San Francisco`), '.');
  if (cfg.coastal != null || L.coastalNote) {
    item('Coastal sea level: ', link(noaaStationUrl(COASTAL_STATION.id), `NOAA ${COASTAL_STATION.id} ${COASTAL_STATION.name}`), ' (observed and tide only water level, air pressure).');
  }
  if (cfg.pressure === 'local' && L.pressureDef) item(`Pressure: ${L.pressureDef.source}.`);
  item('Delta outflow: ', link(cdecStationUrl('DTO'), 'CDEC DTO'), ' (daily net Delta outflow index).');
  box.append(ul);
}

function draw(L, R, tz) {
  const plotEl = $('mech-plot');
  if (!window.Plotly) {
    plotEl.replaceChildren(el('p', 'muted', 'The plotting library did not load.'));
    return;
  }
  const { cfg } = L;
  const lagText = fmtInterval(L.lag);
  const pressureTitle =
    cfg.pressure === 'sf' ? `Air pressure: ${L.sfPressureLabel}, ${lagText} earlier (mb)` : `Air pressure${L.pressureDef ? ': ' + L.pressureDef.source : ''} (mb)`;
  const drivers = [
    { key: 'pressure', title: pressureTitle, short: 'Air pressure (mb)', unit: 'mb', series: cfg.pressure === 'sf' ? L.inp.sfPressure : L.inp.pressure, color: 'pressure', decimals: 1, name: 'Pressure' },
    ...(cfg.coastal != null
      ? [{ key: 'coastal', title: `Coastal sea level: ${COASTAL_STATION.name}, 25-hour mean, pressure effect removed (ft)`, short: `Coastal sea level, ${COASTAL_STATION.name} (ft)`, unit: 'ft', series: L.inp.coastal, color: 'coastal', decimals: 2, name: 'Coastal' }]
      : []),
    ...(cfg.ocean != null
      ? [{ key: 'ocean', title: 'Golden Gate signal: San Francisco non-tidal (observed − tide), pressure effect removed (ft)', short: 'Golden Gate signal (ft)', unit: 'ft', series: L.inp.sfOcean, color: 'ocean', decimals: 2, name: 'Golden Gate' }]
      : []),
    { key: 'outflow', title: 'Delta outflow, daily (cfs)', short: 'Delta outflow (cfs)', unit: 'cfs', series: L.inp.outflow, color: 'outflow', decimals: 0, shape: 'hv', maxGap: 3 * DAY, name: 'Outflow' },
  ];
  const predCurve = mapSeries(sliceSeries(L.predCurve, L.t0, L.t1), (t, v) => v + R.dec.offset);
  const fig = buildMechFigure(
    {
      dec: R.dec,
      rows: R.rows,
      cfg,
      flood: R.flood,
      t0: L.t0,
      t1: L.t1,
      T: L.T,
      latest: L.latest,
      predCurve,
      datumLabel: datumName(L.site.obs.datum),
      drivers,
    },
    { tz, width: plotEl.clientWidth, narrow: plotEl.clientWidth < 700, uirevision: [L.site.id, L.t0, L.t1].join('|'), legendRevision: L.site.id },
  );
  if (isTouch()) {
    // Touch screens: drags pan sideways only, nothing zooms by gesture (see js/touch.js).
    fig.layout.dragmode = 'pan';
    for (const k of Object.keys(fig.layout)) if (k.startsWith('yaxis')) fig.layout[k].fixedrange = true;
  }
  window.Plotly.react(plotEl, fig.traces, fig.layout, plotlyConfig({
    responsive: true,
    displaylogo: false,
    scrollZoom: false,
    modeBarButtonsToRemove: ['select2d', 'lasso2d'],
    toImageButtonOptions: { format: 'png', filename: `tide-mechanisms-${L.site.id}`, scale: 2 },
  }));
  enableTapInspect(plotEl);
}

// ---------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------

/** Show the tab (called by main.js whenever the Mechanisms tab becomes visible). */
export function showMechanisms(h) {
  host = h;
  wire();
  refresh();
}

/** Reload the data and redraw, if the tab is visible. */
export async function refresh() {
  if (!host || $('page-mech').hidden) return;
  const s = readState();
  lastHash = mechHash(s);
  syncControls(s);
  const site = host.site();
  const tz = host.tz();
  $('mech-title').textContent = `What makes ${site.name} differ from its tide-only level`;
  if (!site.obs) {
    $('mech-summary').replaceChildren(el('p', 'muted', `${site.name} has no observed water level, so there is no anomaly to explain.`));
    return;
  }
  const token = ++busy;
  $('mech-page-body').setAttribute('aria-busy', 'true');
  try {
    // Opened straight on this tab, the page must first learn how to reach CDEC.
    await host.ready;
    const L = await load(site, s);
    if (token !== busy) return;
    // A time of interest at or past the latest reading follows the latest reading.
    if (L.follow && s.t != null) {
      s.t = null;
      writeState(s);
    }
    const R = compute(L, s);
    lastRender = { L, R };
    $('mech-toi').value = toInputValue(L.T, tz);
    const note = $('mech-toi-note');
    note.classList.remove('is-message');
    note.textContent = toiNote(L, tz);
    updateShiftOptions();
    $('mech-flood').value = R.flood ? R.flood.value.toFixed(2) : '';
    $('mech-sub').textContent = `${fmtDateTime(L.t0, tz)} to ${fmtDateTime(L.t1, tz, true)} · ${R.coeffs.mode === 'fit' ? 'coefficients fitted to this window' : 'coefficients from van der Kooij (2020)'}`;
    renderSummary(L, R, tz);
    draw(L, R, tz);
    renderCoefficients(L, R);
    renderHighTides(L, R, tz);
    renderNotes(L, R);
    renderSources(L);
  } catch (e) {
    if (token === busy) $('mech-summary').replaceChildren(el('p', 'error', `Could not build the breakdown: ${e.message}`));
    console.error(e);
  } finally {
    if (token === busy) $('mech-page-body').removeAttribute('aria-busy');
  }
}

/** Redraw the figure (theme change, resize) without reloading. */
export function redrawMechanisms() {
  if (!host || !lastRender || $('page-mech').hidden) return;
  draw(lastRender.L, lastRender.R, host.tz());
}
