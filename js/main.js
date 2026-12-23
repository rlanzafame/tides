// App controller: state, URL sync, data loading, rendering and UI wiring.

import { SITES, DEFAULTS, COVARIATE_GROUPS, REGIONS, customSite, APP_NAME, obsSourceLabel, datumName } from './config.js';
import { renderVerify, renderSites } from './docs.js';
import { cdecQueryUrl, noaaWaterLevelsPageUrl } from './links.js';
import {
  TIME_ZONES,
  tzId,
  toInputValue,
  parseWallString,
  wallString,
  fmtDateTime,
  fmtTime,
  fmtSignedHM,
  fmtInterval,
  parseDuration,
  relativeDayWord,
  tzAbbrev,
  HOUR,
  MINUTE,
} from './time.js';
import { EVENT_TYPES, EVENT_NAMES, MIN_LAG, MAX_LAG, LUNAR_DAY, clampComparison, createCycleMapper, findEvent, emptySeries, interp } from './tides.js';
import { analyze, VIEW_MODES, ALIGN_MODES, RANGE_ANCHORS } from './analysis.js';
import { buildHeadline, buildStatement } from './statement.js';
import { fmtDeltaT } from './comparetext.js';
import { buildFigure, themeColors, fitYRanges } from './plot.js';
import { momentsTable, cycleTable, eventsTable, covariatesTable } from './tables.js';
import { initStatus, setSummary, note, newRound } from './status.js';
import { isTouch, plotlyConfig, enableTapInspect, clearReadout } from './touch.js';
import { VERSION, RELEASE_DATE, REPO_URL, CHANGELOG_URL, releaseUrl } from './version.js';

// Touch screens get their own plot instructions (see js/touch.js).
if (isTouch()) for (const el of document.querySelectorAll('[data-touch-hint]')) el.textContent = el.dataset.touchHint;
import { detectEnvironment, cdecEnv, cdecLiveRoute, snapshotInfo, invalidateRecentCdec, clearCdecCaches } from './data/cdec.js';
import { invalidateRecentNoaa } from './data/noaa.js';
import { latestObserved, loadObserved, loadPredicted, loadCovariate } from './data/load.js';
import { openCompareDialog, wireCompareDialog } from './compare.js';
import { wirePhoneFolds } from './phonefold.js';
import { showMechanisms, refresh as refreshMechanisms, redrawMechanisms, isMechHash, mechTabHash } from './mechpage.js';
import { getAveraging, setAveraging, onAveragingChange, averagingPicker, DEFAULT_AVG } from './smoothing.js';
import { showHome, refresh as refreshHome, redrawHome, homeStale, isHomeHash, HOME_HASH } from './homepage.js';
import { showForecast, refresh as refreshForecast, redrawForecast, forecastStale, isForecastHash, FORECAST_HASH, openForecastSection } from './forecastpage.js';

const $ = (id) => document.getElementById(id);
// The development preview (/dev/ on GitHub Pages) is built with "DEV · " before the title; keep it.
const TITLE_PREFIX = document.title.startsWith('DEV · ') ? 'DEV · ' : '';
const LS = {
  get(key, dflt) {
    try {
      const v = localStorage.getItem('tides.' + key);
      return v == null ? dflt : JSON.parse(v);
    } catch {
      return dflt;
    }
  },
  set(key, v) {
    try {
      localStorage.setItem('tides.' + key, JSON.stringify(v));
    } catch {
      /* private mode */
    }
  },
};

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const state = {
  siteId: DEFAULTS.site,
  T: NaN,
  followLatest: true,
  // Plot range: tidal cycles before and after the anchor ('toi' or 'cmp').
  before: DEFAULTS.before,
  after: DEFAULTS.after,
  anchor: DEFAULTS.anchor,
  // Interval from a comparison point chosen by the user to the time of interest (ms); NaN
  // for the tide-phase match.
  cmpLag: NaN,
  view: DEFAULTS.view,
  align: DEFAULTS.align,
  // True once the user picks an alignment (or a link sets one); until then each site uses
  // its own default (NOAA bay sites show predictions as published).
  alignExplicit: false,
  customOffset: DEFAULTS.customOffset,
  tz: DEFAULTS.tz,
  covariates: new Set(DEFAULTS.covariates),
  moon: DEFAULTS.moon,
};

let customSites = LS.get('customSites', []);
// Lines hidden or shown in the legend, by trace uid; kept from site to site.
const traceVisibility = {};
let lastModel = null;
// Tide-phase matching, for the time-of-interest step buttons (whatever the comparison point).
let lastPhaseMapper = null;
let lastEvents = [];
let lastPred = null;
let latestInfo = { siteId: null, t: NaN, v: NaN, fetchedAt: 0 };
let renderToken = 0;
let plotReady = false;
let plotStale = false;
let lastNarrow = null;

function allSites() {
  return [...SITES, ...customSites.map((f) => customSite(f))];
}
function currentSite() {
  return allSites().find((s) => s.id === state.siteId) || SITES[0];
}
const tz = () => tzId(state.tz);
const defaultAlign = (site) => site.alignDefault || DEFAULTS.align;

/**
 * The alignment used at a site: the one chosen (kept from site to site), or the site's
 * default. A datum conversion needs one to be known there; otherwise the observed mean is matched.
 */
function alignFor(site) {
  const a = state.alignExplicit ? state.align : defaultAlign(site);
  return a === 'datum' && !site.datumOffset ? 'auto' : a;
}

/** A site's source for a covariate group: the water level anomaly is the site's own, or the alternative site's at a site without observed data. */
function covariateDef(site, key) {
  const c = site.covariates || {};
  return (key === 'anomaly' ? c.anomaly || c.anomalyAlt : c[key]) || null;
}

// ---------------------------------------------------------------------------
// URL state
// ---------------------------------------------------------------------------

function readUrl() {
  const p = new URLSearchParams(location.search);
  const known = new Set(allSites().map((s) => s.id));
  if (p.get('site') && known.has(p.get('site'))) state.siteId = p.get('site');
  const t = p.get('t');
  if (t && t !== 'latest') {
    const ms = Date.parse(t);
    if (Number.isFinite(ms)) {
      state.T = ms;
      state.followLatest = false;
    }
  }
  // range=before,after in tidal cycles; rel=cmp measures it from the comparison point. Older
  // links used cycles=N (cycles before) and after=H (hours after).
  const range = (p.get('range') || '').split(',').map(parseFloat);
  if (Number.isFinite(range[0])) state.before = clampRange(range[0], RANGE_LIMITS.before);
  else if (p.has('cycles') && Number.isFinite(parseFloat(p.get('cycles')))) state.before = clampRange(parseFloat(p.get('cycles')), RANGE_LIMITS.before);
  if (Number.isFinite(range[1])) state.after = clampRange(range[1], RANGE_LIMITS.after);
  else if (p.has('after') && Number.isFinite(parseFloat(p.get('after')))) state.after = clampRange((parseFloat(p.get('after')) * HOUR) / LUNAR_DAY, RANGE_LIMITS.after);
  if (p.get('rel') === 'cmp') state.anchor = 'cmp';
  // cmp=h:mm, the comparison point's interval before the time of interest. Older links used
  // method=fixed&fixed=h:mm; their other methods are now tide-phase matching.
  const cmp = p.get('cmp') || (p.get('method') === 'fixed' ? p.get('fixed') || '24:50' : null);
  if (cmp) {
    const ms = parseDuration(cmp);
    if (Number.isFinite(ms) && ms >= MIN_LAG && ms <= MAX_LAG) state.cmpLag = Math.round(ms / MINUTE) * MINUTE;
  }
  if (VIEW_MODES[p.get('view')]) state.view = p.get('view');
  if (ALIGN_MODES[p.get('align')]) {
    state.align = p.get('align');
    state.alignExplicit = true;
  }
  if (p.has('offset') && Number.isFinite(parseFloat(p.get('offset')))) state.customOffset = parseFloat(p.get('offset'));
  if (TIME_ZONES[p.get('tz')]) state.tz = p.get('tz');
  // Older links name the reference station's anomaly "surge"; it is now the anomaly's alternative site.
  if (p.has('cov')) state.covariates = new Set(p.get('cov').split(',').filter(Boolean).map((k) => (k === 'surge' ? 'anomaly' : k)));
  if (p.get('moon') === '1') state.moon = true;
  // Averaging of ΔH (shared with Home and Focused View; saved in this browser).
  if (p.has('avg')) setAveraging(p.get('avg'));
}

const RANGE_LIMITS = { before: [0.25, 14], after: [0, 7] };
/** A plot-range value within its limits, to two decimals. */
function clampRange(v, [lo, hi]) {
  return Math.round(Math.min(hi, Math.max(lo, v)) * 100) / 100;
}

function urlForState() {
  const p = new URLSearchParams();
  p.set('site', state.siteId);
  p.set('t', state.followLatest ? 'latest' : new Date(state.T).toISOString().replace(/:00\.000Z$/, 'Z'));
  if (state.before !== DEFAULTS.before || state.after !== DEFAULTS.after) p.set('range', `${state.before},${state.after}`);
  if (state.anchor !== DEFAULTS.anchor) p.set('rel', state.anchor);
  if (Number.isFinite(state.cmpLag)) p.set('cmp', hoursMinutes(state.cmpLag));
  if (state.view !== DEFAULTS.view) p.set('view', state.view);
  if (state.alignExplicit && state.align !== defaultAlign(currentSite())) p.set('align', state.align);
  if (alignFor(currentSite()) === 'custom') p.set('offset', state.customOffset);
  if (state.tz !== DEFAULTS.tz) p.set('tz', state.tz);
  const cov = [...state.covariates].join(',');
  if (cov !== DEFAULTS.covariates.join(',')) p.set('cov', cov);
  if (state.moon) p.set('moon', '1');
  if (getAveraging() !== DEFAULT_AVG) p.set('avg', getAveraging());
  return `${location.pathname}?${p.toString().replace(/%3A/gi, ':').replace(/%2C/gi, ',')}`;
}

/** "24:50" for an interval in ms. */
function hoursMinutes(ms) {
  const mins = Math.round(ms / MINUTE);
  return `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`;
}

function writeUrl() {
  history.replaceState(null, '', urlForState() + location.hash);
}

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------

function option(value, label, title) {
  const o = document.createElement('option');
  o.value = value;
  o.textContent = label;
  if (title) o.title = title;
  return o;
}

function buildSiteSelect() {
  const sel = $('site-select');
  sel.replaceChildren();
  for (const r of REGIONS) {
    const g = document.createElement('optgroup');
    g.label = r.label;
    for (const s of SITES.filter((x) => x.region === r.key)) g.append(option(s.id, `${s.name} (${obsSourceLabel(s) || 'NOAA ' + s.noaa.station})`, s.longName));
    if (g.children.length) sel.append(g);
  }
  if (customSites.length) {
    const g2 = document.createElement('optgroup');
    g2.label = 'Your sites';
    for (const f of customSites) {
      const s = customSite(f);
      g2.append(option(s.id, s.name));
    }
    sel.append(g2);
  }
  sel.append(option('__custom__', 'Add a custom site…'));
  if (currentSite().custom) sel.append(option('__edit__', `Edit “${currentSite().name}”…`));
  sel.value = state.siteId;
}

function buildStaticSelects() {
  const tzSel = $('tz-select');
  for (const [k, v] of Object.entries(TIME_ZONES)) tzSel.append(option(k, v.label));
  const vSel = $('view-select');
  for (const [k, v] of Object.entries(VIEW_MODES)) vSel.append(option(k, v));
  for (const t of EVENT_TYPES) {
    $('shift-type').append(option(t, t));
    $('cmp-main-type').append(option(t, t));
  }
}

function buildAlignSelect() {
  const sel = $('align-select');
  sel.replaceChildren();
  const site = currentSite();
  for (const [k, v] of Object.entries(ALIGN_MODES)) {
    if (k === 'datum' && !site.datumOffset) continue;
    sel.append(option(k, k === 'datum' ? site.datumOffset.label : v, k === 'datum' ? site.datumOffset.note : ''));
  }
  sel.value = alignFor(site);
}

/** The anomaly toggle's tooltip before data load: the site's own anomaly, and the alternative site if it has one. */
function anomalyChipTitle(site) {
  const c = site.covariates || {};
  const alt = c.anomalyAlt;
  const altText = alt ? `the anomaly at ${alt.place} (NOAA ${alt.station}), labelled “alternative site”` : '';
  if (c.anomaly) {
    return `Non-tidal water level (observed minus tide) at ${site.name}.` + (alt ? ` When ${site.name} has no observed data for the plotted period, ${altText} is shown instead.` : '');
  }
  return `${site.name} has no observed water level, so this shows ${altText}.`;
}

/** After a load: the anomaly toggle's colour and tooltip follow the anomaly shown, with why. */
function syncAnomalyChip(m) {
  const el = document.querySelector('#cov-toggles .chip[data-key="anomaly"]');
  if (!el) return;
  const cv = m.anomaly ? m.covariates.find((c) => c.key === 'anomaly') : null;
  const def = cv ? cv.def : covariateDef(m.site, 'anomaly');
  el.title = m.anomaly ? `${def.label}: ${m.anomaly.why}` : anomalyChipTitle(m.site);
  el.querySelector('.key').style.background = `var(--series-${(def && def.colorKey) || 'anomaly'})`;
}

function buildCovariateToggles() {
  const box = $('cov-toggles');
  box.replaceChildren();
  const site = currentSite();
  const lab = document.createElement('span');
  lab.className = 'label';
  lab.textContent = 'Covariates:';
  box.append(lab);
  const chip = (label, title, checked, onChange, keyClass, keyColor) => {
    const el = document.createElement('label');
    el.className = 'chip';
    el.title = title;
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = checked;
    cb.addEventListener('change', () => onChange(cb.checked));
    const key = document.createElement('span');
    key.className = keyClass;
    if (keyColor) key.style.background = keyColor;
    const text = document.createElement('span');
    text.textContent = label;
    el.append(cb, key, text);
    return el;
  };
  for (const g of COVARIATE_GROUPS) {
    const def = covariateDef(site, g.key);
    if (!def) continue;
    const title = g.key === 'anomaly' ? anomalyChipTitle(site) : `${def.label} — ${def.source}`;
    const el = chip(g.label, title, state.covariates.has(g.key), (on) => {
      if (on) state.covariates.add(g.key);
      else state.covariates.delete(g.key);
      update();
    }, 'key', `var(--series-${def.colorKey || g.key})`);
    el.dataset.key = g.key;
    box.append(el);
  }
  // The moon is computed, not loaded: toggling it only redraws the plot.
  box.append(
    chip('Moon phase', 'New moon, first quarter, full moon and last quarter, with dashed lines at their times', state.moon, (on) => {
      state.moon = on;
      writeUrl();
      if (lastModel) {
        drawPlot(lastModel);
        renderNotes(lastModel);
      }
    }, 'moon-key'),
  );
}

function syncControls() {
  buildSiteSelect();
  buildAlignSelect();
  buildCovariateToggles();
  $('tz-select').value = state.tz;
  $('view-select').value = state.view;
  $('offset-field').hidden = alignFor(currentSite()) !== 'custom';
  $('offset-input').value = state.customOffset;
  $('range-before').value = state.before;
  $('range-after').value = state.after;
  $('range-anchor').checked = state.anchor === 'cmp';
  $('range-anchor-text').textContent = RANGE_ANCHORS[state.anchor];
  if (Number.isFinite(state.T)) $('toi-input').value = toInputValue(state.T, tz());
  const site = currentSite();
  $('site-subtitle').textContent = `${site.longName} · observed: ${obsSourceLabel(site) || 'none (tide only)'} · tide only: NOAA ${site.noaa.station}`;
  document.title = `${TITLE_PREFIX}${site.name} · ${APP_NAME}`;
  syncMomentControls();
}

/** "Thursday (today)", "Wednesday (yesterday)", "Monday": the weekday the date field leaves out. */
function dayHint(t, zone) {
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'long' }).format(new Date(t));
  const rel = relativeDayWord(t, Date.now(), zone);
  return ['today', 'yesterday', 'tomorrow'].includes(rel) ? `${weekday} (${rel})` : weekday;
}

/** The comparison point: known once the data for the time of interest has loaded. */
function currentC(m = lastModel) {
  if (Number.isFinite(state.cmpLag) && Number.isFinite(state.T)) return state.T - state.cmpLag;
  return m && m.T === state.T ? m.C : NaN;
}

/** The time of interest and comparison point rows: same date field, a note with the weekday and how each was set. */
function syncMomentControls(m = lastModel) {
  const zone = tz();
  const T = state.T;
  const manual = Number.isFinite(state.cmpLag);
  const site = currentSite();
  if (Number.isFinite(T)) {
    const how = state.followLatest ? (site.obs && Number.isFinite(latestInfo.t) ? 'latest reading' : 'current time') : '';
    $('toi-note').textContent = [dayHint(T, zone), how].filter(Boolean).join(' · ');
  } else $('toi-note').textContent = '';
  const C = currentC(m);
  $('cmp-main-input').value = Number.isFinite(C) ? toInputValue(C, zone) : '';
  $('cmp-note').textContent = Number.isFinite(C)
    ? [dayHint(C, zone), `${fmtInterval(T - C)} before`, manual ? 'your choice' : 'tide-phase match'].join(' · ')
    : manual
      ? `${fmtInterval(state.cmpLag)} before · your choice`
      : 'tide-phase match';
  const dt = Number.isFinite(C) ? T - C : manual ? state.cmpLag : NaN;
  $('cmp-dt').textContent = Number.isFinite(dt) ? `Δt = ${fmtDeltaT(dt)}` : '';
  $('btn-cmp-auto').setAttribute('aria-pressed', String(!manual));
  $('btn-cmp-auto').title = manual
    ? 'Return to the tide-phase match: the same point in the tide one tidal day earlier'
    : 'The comparison point is the tide-phase match: the same point in the tide one tidal day earlier';
  updateCmpShiftOptions(C);
}

/** Move the comparison point to C (kept 1 hour to 7 days before the time of interest). */
function setComparison(C) {
  if (!Number.isFinite(state.T) || !Number.isFinite(C)) {
    note('The comparison point can be moved once the data has loaded', '', 'info');
    return;
  }
  const r = clampComparison(state.T, Math.round(C / MINUTE) * MINUTE);
  if (r.message) note('Comparison point adjusted', r.message, 'info');
  state.cmpLag = state.T - r.C;
  syncMomentControls(null);
  update();
}

function updateCmpShiftOptions(C = currentC()) {
  const dir = $('cmp-main-dir').value;
  const sel = $('cmp-main-type');
  for (const o of sel.options) {
    const e = Number.isFinite(C) ? findEvent(lastEvents, o.value, C, dir) : null;
    const lagE = e ? state.T - e.t : NaN;
    const ok = !!e && lagE >= MIN_LAG && lagE <= MAX_LAG;
    o.textContent = e ? `${o.value} (${fmtSignedHM(e.t - C)})` : `${o.value} (—)`;
    o.disabled = !ok;
    o.title = !e
      ? 'Not in the loaded tides'
      : `${EVENT_NAMES[o.value]} at ${fmtDateTime(e.t, tz())}` +
        (ok ? '' : lagE < MIN_LAG ? ', less than 1 hour before the time of interest' : ', more than 7 days before the time of interest');
  }
  const cur = sel.selectedOptions[0];
  $('btn-cmp-shift').title = cur && !cur.disabled ? `Move the comparison point to the ${dir} ${cur.title}` : '';
}

function openCompare() {
  if (!Number.isFinite(state.T)) {
    note('The comparison point can be chosen once the data has loaded', '', 'info');
    return;
  }
  const m = lastModel && lastModel.T === state.T ? lastModel : null;
  const pred = lastPred || { curve: emptySeries(), events: [] };
  openCompareDialog({
    site: currentSite(),
    T: state.T,
    C: m ? m.C : state.T - (Number.isFinite(state.cmpLag) ? state.cmpLag : LUNAR_DAY),
    auto: !Number.isFinite(state.cmpLag),
    isLatest: state.followLatest,
    tz: tz(),
    offset: m ? m.offset.value : 0,
    axisTitle: m ? `Tide only (${m.units}${m.obsDatum ? ' ' + m.obsDatum : ''})` : 'Tide only (ft)',
    curve: pred.curve,
    events: pred.events,
  });
}

function updateShiftOptions() {
  const dir = $('shift-dir').value;
  const sel = $('shift-type');
  const T = state.T;
  for (const o of sel.options) {
    const e = Number.isFinite(T) ? findEvent(lastEvents, o.value, T, dir) : null;
    if (e) {
      o.textContent = `${o.value} (${fmtSignedHM(e.t - T)})`;
      o.title = `${EVENT_NAMES[o.value]} at ${fmtDateTime(e.t, tz())}`;
      o.disabled = false;
    } else {
      o.textContent = `${o.value} (—)`;
      o.title = 'Not in the loaded tides';
      o.disabled = true;
    }
  }
  const cur = sel.selectedOptions[0];
  $('btn-shift').title = cur && !cur.disabled ? `Move the time of interest to the ${dir} ${cur.title}` : '';
}

function setT(t, { follow = false } = {}) {
  if (!Number.isFinite(t)) return;
  state.T = t;
  state.followLatest = follow;
  $('toi-input').value = toInputValue(t, tz());
  update();
}

function wireControls() {
  $('site-select').addEventListener('change', (e) => {
    const v = e.target.value;
    if (v === '__custom__' || v === '__edit__') {
      e.target.value = state.siteId;
      openCustomDialog(v === '__edit__' ? customSites.find((f) => f.id === state.siteId) : null);
      return;
    }
    // The time of interest (or "latest reading"), the comparison point and the plot settings,
    // including lines hidden in the legend, carry over to the new site.
    state.siteId = v;
    if (!state.alignExplicit) state.align = defaultAlign(currentSite());
    syncControls();
    update();
  });
  $('toi-input').addEventListener('change', (e) => {
    const t = parseWallString(e.target.value, tz());
    if (Number.isFinite(t)) setT(t);
  });
  $('btn-latest').addEventListener('click', () => {
    state.followLatest = true;
    latestInfo.fetchedAt = 0;
    invalidateRecentCdec();
    update({ refreshLatest: true });
  });
  $('btn-now').addEventListener('click', () => setT(Math.floor(Date.now() / (6 * MINUTE)) * 6 * MINUTE));
  $('tz-select').addEventListener('change', (e) => {
    state.tz = e.target.value;
    if (Number.isFinite(state.T)) $('toi-input').value = toInputValue(state.T, tz());
    update();
  });
  $('shift-dir').addEventListener('change', updateShiftOptions);
  $('shift-type').addEventListener('change', updateShiftOptions);
  $('btn-shift').addEventListener('click', () => {
    const e = findEvent(lastEvents, $('shift-type').value, state.T, $('shift-dir').value);
    if (e) setT(e.t);
  });
  for (const b of document.querySelectorAll('[data-step]')) {
    b.addEventListener('click', () => {
      const s = b.dataset.step;
      if (!Number.isFinite(state.T)) return;
      if (s === '-cycle' && lastPhaseMapper) setT(lastPhaseMapper.back(state.T));
      else if (s === 'cycle' && lastPhaseMapper) setT(lastPhaseMapper.forward(state.T));
      else setT(state.T + Number(s) * MINUTE);
    });
  }
  for (const key of ['before', 'after']) {
    $('range-' + key).addEventListener('change', (e) => {
      const v = parseFloat(e.target.value);
      state[key] = Number.isFinite(v) ? clampRange(v, RANGE_LIMITS[key]) : DEFAULTS[key];
      e.target.value = state[key];
      update();
    });
  }
  $('range-anchor').addEventListener('change', (e) => {
    state.anchor = e.target.checked ? 'cmp' : 'toi';
    $('range-anchor-text').textContent = RANGE_ANCHORS[state.anchor];
    update();
  });
  // The comparison point: the same controls as the time of interest, plus the preview window.
  $('btn-cmp').addEventListener('click', openCompare);
  $('btn-cmp-auto').addEventListener('click', () => {
    if (!Number.isFinite(state.cmpLag)) return;
    state.cmpLag = NaN;
    syncMomentControls(null);
    update();
  });
  $('cmp-main-input').addEventListener('change', (e) => {
    const t = parseWallString(e.target.value, tz());
    if (Number.isFinite(t)) setComparison(t);
  });
  $('cmp-main-dir').addEventListener('change', () => updateCmpShiftOptions());
  $('cmp-main-type').addEventListener('change', () => updateCmpShiftOptions());
  $('btn-cmp-shift').addEventListener('click', () => {
    const C = currentC();
    const type = $('cmp-main-type').value;
    const dir = $('cmp-main-dir').value;
    const e = Number.isFinite(C) ? findEvent(lastEvents, type, C, dir) : null;
    if (e) setComparison(e.t);
    else note(`There is no ${dir} ${type} in the loaded tides`, '', 'info');
  });
  for (const b of document.querySelectorAll('[data-cstep]')) {
    b.addEventListener('click', () => {
      const s = b.dataset.cstep;
      const C = currentC();
      if (!Number.isFinite(C)) return setComparison(NaN);
      if (s === '-cycle' && lastPhaseMapper) setComparison(lastPhaseMapper.back(C));
      else if (s === 'cycle' && lastPhaseMapper) setComparison(lastPhaseMapper.forward(C));
      else setComparison(C + Number(s) * MINUTE);
    });
  }
  wirePhoneFolds();
  wireCompareDialog({
    onApply: (lag) => {
      state.cmpLag = lag;
      syncMomentControls(null);
      update();
    },
  });
  const details = $('statement-details');
  details.open = !!LS.get('summaryOpen', false);
  details.addEventListener('toggle', () => LS.set('summaryOpen', details.open));
  // Averaging of ΔH: a picker by the View menu and one in Settings, both bound to the shared
  // setting (js/smoothing.js). A change re-runs the analysis while the Explorer is shown.
  $('avg-slot').append(averagingPicker({ id: 'avg-select', long: true }));
  $('settings-avg-slot').append(averagingPicker({ id: 'settings-avg-select', long: true }));
  onAveragingChange(() => {
    if (!$('page-explorer').hidden) update();
    else if (lastModel && lastModel.avg !== getAveraging()) avgStale = true;
  });
  $('view-select').addEventListener('change', (e) => {
    state.view = e.target.value;
    if (lastModel) render(lastModel);
  });
  $('align-select').addEventListener('change', (e) => {
    state.align = e.target.value;
    state.alignExplicit = true;
    $('offset-field').hidden = alignFor(currentSite()) !== 'custom';
    update();
  });
  $('offset-input').addEventListener('change', (e) => {
    state.customOffset = parseFloat(e.target.value) || 0;
    update();
  });
  for (const b of document.querySelectorAll('[data-zoom]')) b.addEventListener('click', () => zoom(b.dataset.zoom));
  $('btn-copy-link').addEventListener('click', copyLink);
  $('btn-csv').addEventListener('click', downloadCsv);
  wireSettings();
  wireCustomDialog();
  addDialogCloseX();
}

/** Every popup gets the same close button: a circled ✕ at the top right, so there is
 *  no need to scroll to close it. Bottom buttons that only closed are hidden. */
function addDialogCloseX() {
  for (const d of document.querySelectorAll('dialog')) {
    if (d.querySelector(':scope > .dialog-x')) continue;
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'dialog-x';
    x.setAttribute('aria-label', 'Close');
    x.title = 'Close';
    x.textContent = '✕';
    x.addEventListener('click', () => d.close('cancel'));
    d.prepend(x);
    for (const b of d.querySelectorAll('.dialog-actions button')) {
      if (b.textContent.trim() === 'Close') b.hidden = true;
    }
    for (const a of d.querySelectorAll('.dialog-actions')) {
      if (![...a.children].some((c) => !c.hidden)) a.hidden = true;
    }
  }
}

// ---------------------------------------------------------------------------
// Loading and rendering
// ---------------------------------------------------------------------------

function selectedCovariates(site) {
  return COVARIATE_GROUPS.filter((g) => state.covariates.has(g.key) && covariateDef(site, g.key)).map((g) => ({
    key: g.key,
    def: covariateDef(site, g.key),
  }));
}

async function update({ refreshLatest = false } = {}) {
  const token = ++renderToken;
  newRound();
  $('results').classList.add('is-loading');
  try {
    const site = currentSite();
    const now = Date.now();
    if (latestInfo.siteId !== site.id || refreshLatest || now - latestInfo.fetchedAt > 5 * MINUTE) {
      const l = await latestObserved(site, now);
      if (token !== renderToken) return;
      latestInfo = { siteId: site.id, t: l.t, v: l.v, fetchedAt: Date.now(), error: l.error };
      if (!Number.isFinite(l.t) && site.obs) {
        note(`No recent observations for ${obsSourceLabel(site)}`, l.error ? l.error.message : 'the station may be offline', 'warn');
      }
    }
    if (state.followLatest || !Number.isFinite(state.T)) {
      state.T = Number.isFinite(latestInfo.t) ? latestInfo.t : Math.floor(now / (6 * MINUTE)) * 6 * MINUTE;
    }
    const T = state.T;
    $('toi-input').value = toInputValue(T, tz());
    $('btn-latest').title = !site.obs
      ? 'This site has no observed data, so this uses the current time'
      : Number.isFinite(latestInfo.t)
        ? `Most recent reading: ${fmtDateTime(latestInfo.t, tz())}`
        : 'No recent reading found; this uses the current time';

    const lag = state.cmpLag;
    const manual = Number.isFinite(lag);
    const range = { before: state.before, after: state.after, anchor: state.anchor };
    // Tide-phase matching places the comparison point once the predictions have loaded, 22.5
    // to 27 hours before the time of interest, so the periods below allow for either end.
    const lagLo = manual ? lag : 22.5 * HOUR;
    const lagHi = manual ? lag : 27 * HOUR;
    const fromCmp = range.anchor === 'cmp';
    const winStart = (fromCmp ? T - lagHi : T) - range.before * LUNAR_DAY - 1.5 * HOUR;
    const winEnd = (fromCmp ? T - lagLo : T) + range.after * LUNAR_DAY;
    // Observed data reaches one interval (at least a tidal day) before the earliest moment:
    // for the previous-cycle overlay, the oldest moment's change and the high/low pairing.
    // Predictions reach further, so tide-phase matching has the tides around everything shown.
    const first = Math.min(winStart, T - lagHi);
    const obsFrom = first - Math.max(lagHi, 27 * HOUR) - 3 * HOUR;
    const obsTo = Math.min(Math.max(winEnd, T) + HOUR, now + HOUR);
    const predFrom = Math.min(obsFrom, first - 32 * HOUR) - 8 * HOUR;
    const predTo = Math.max(winEnd, T) + 30 * HOUR;
    const covFrom = Math.min(winStart - 28 * HOUR, T - lagHi - 2 * HOUR) - HOUR;
    const covDefs = selectedCovariates(site);
    const haveObsWindow = obsTo > obsFrom;
    const [pred, obs, ...covs] = await Promise.all([
      loadPredicted(site, predFrom, predTo),
      haveObsWindow ? loadObserved(site, obsFrom, obsTo) : Promise.resolve({ series: emptySeries() }),
      ...covDefs.map((c) =>
        (obsTo > covFrom ? loadCovariate(c.def, covFrom, obsTo) : Promise.resolve({ series: emptySeries() })).then((r) => ({ ...c, ...r })),
      ),
    ]);
    if (token !== renderToken) return;

    const mapper = createCycleMapper({ events: pred.events, lag });
    const args = {
      site,
      T,
      range,
      mapper,
      obs: obs.series,
      pred: pred.curve,
      events: pred.events,
      alignMode: alignFor(site),
      customOffset: state.customOffset,
      latestObsT: latestInfo.t,
      covariates: covs,
      hiloOnly: pred.hiloOnly,
      obsError: obs.error,
      cdecSnapshot: !cdecEnv.localProxy && !cdecEnv.proxyTemplate && !!snapshotInfo(),
      avg: getAveraging(),
    };
    let model = analyze(args);
    // The site has no water level anomaly of its own for this period: load the alternative
    // site's (a NOAA station nearby) and show that instead.
    const alt = site.covariates && site.covariates.anomalyAlt;
    if (alt && model.anomaly && model.anomaly.source === 'none' && model.anomaly.def !== alt) {
      const r = obsTo > covFrom ? await loadCovariate(alt, covFrom, obsTo) : { series: emptySeries(), error: null };
      if (token !== renderToken) return;
      args.covariates = covs.map((c) => (c.key === 'anomaly' ? { key: 'anomaly', def: alt, ...r } : c));
      model = analyze(args);
    }
    model.predError = pred.error;
    lastModel = model;
    lastPhaseMapper = manual ? createCycleMapper({ events: pred.events }) : mapper;
    lastEvents = pred.events;
    lastPred = pred;
    render(model);
    setSummary(`Updated ${fmtTime(Date.now(), tz())}`);
  } catch (e) {
    console.error(e);
    renderError(e);
    note('Something went wrong', String(e && e.message ? e.message : e), 'error');
  } finally {
    if (token === renderToken) $('results').classList.remove('is-loading');
  }
}

/** Append statement segments (strings, { b } bold, { muted } quiet) to an element. */
function appendSegments(el, segs) {
  for (const s of segs) {
    if (typeof s === 'string') el.append(document.createTextNode(s));
    else if (s.b != null) {
      const b = document.createElement('b');
      b.textContent = s.b;
      el.append(b);
    } else if (s.muted != null) {
      const span = document.createElement('span');
      span.className = 'muted';
      span.textContent = s.muted;
      el.append(span);
    }
  }
  return el;
}

/** The summary: bullet points under a "Summary" heading that opens and closes; the headline comes first. */
function renderStatement(headline, bullets) {
  const items = [headline, ...bullets].filter((segs) => segs && segs.length);
  $('statement-list').replaceChildren(
    ...items.map((segs, i) => {
      const li = appendSegments(document.createElement('li'), segs);
      if (i === 0 && segs === headline) li.className = 'lead';
      return li;
    }),
  );
}

function render(m) {
  const zone = tz();
  // Summary
  const headline = buildHeadline(m, zone);
  const bullets = buildStatement(m, zone);
  if (m.predError && !m.predWin.length) {
    headline.push(' · ', { b: 'tide only unavailable' });
    bullets.unshift([{ b: 'Tide only unavailable: ' }, m.predError.message]);
  }
  renderStatement(headline, bullets);

  // Figure
  const site = m.site;
  const titles = {
    abs: site.obs ? `Water level at ${site.name}: observed vs tide only` : `Tide-only water level at ${site.name}`,
    diff: `ΔH: anomaly (observed − tide only) at ${site.name}`,
    change: `ΔH Δt: change from the comparison point at ${site.name}`,
  };
  $('figure-title').textContent = titles[state.view];
  const manual = m.method.key === 'manual';
  const r = m.range;
  $('figure-sub').textContent =
    `${r.before} tidal cycle${r.before === 1 ? '' : 's'} before and ${r.after} after ${RANGE_ANCHORS[r.anchor]} · ` +
    `comparison point ${fmtDateTime(m.C, zone)}, ${fmtInterval(m.T - m.C)} before the time of interest (${manual ? 'your choice' : 'tide-phase match'}) · ` +
    `times in ${tzAbbrev(m.T, zone)} · tide-only curve ${m.offset.label}`;
  syncMomentControls(m);
  syncAnomalyChip(m);
  drawPlot(m);

  // Tables
  $('table-moments').replaceChildren(momentsTable(m, state.view, zone));
  $('table-cov').replaceChildren(covariatesTable(m, zone));
  $('table-cycles').replaceChildren(cycleTable(m, state.view, zone));
  $('table-events').replaceChildren(eventsTable(m, state.view, zone));

  renderNotes(m);
  updateShiftOptions();
  writeUrl();
  if (currentTab() === 'docs') renderDocsPage();
}

function plotConfig() {
  return plotlyConfig({
    responsive: true,
    displaylogo: false,
    scrollZoom: false,
    modeBarButtonsToRemove: ['select2d', 'lasso2d'],
    toImageButtonOptions: { format: 'png', filename: `tide-cycle-${state.siteId}`, scale: 2 },
  });
}

function uirevision(m) {
  return [state.siteId, m.T, state.before, state.after, state.anchor, state.cmpLag, state.view, state.tz, [...state.covariates].sort().join('+')].join('|');
}

function drawPlot(m) {
  const plotEl = $('plot');
  if (!window.Plotly) {
    plotEl.textContent = 'The plotting library could not be loaded (check the internet connection). The tables below still show the results.';
    return;
  }
  if ($('page-explorer').hidden) {
    // Drawn when the Explorer is shown again (a hidden plot has no width to lay out).
    plotStale = true;
    return;
  }
  plotStale = false;
  const narrow = plotEl.clientWidth < 760;
  lastNarrow = narrow;
  const fig = buildFigure(m, {
    view: state.view,
    tz: tz(),
    covariates: m.covariates,
    colors: themeColors(),
    visibility: traceVisibility,
    narrow,
    width: plotEl.clientWidth,
    moon: state.moon,
    touch: isTouch(),
    uirevision: uirevision(m),
  });
  clearReadout(plotEl);
  window.Plotly.react(plotEl, fig.traces, fig.layout, plotConfig());
  if (!plotReady) {
    plotReady = true;
    enableTapInspect(plotEl, { centerLine: true }); // touch: fixed centre line, the plot slides behind it
    plotEl.on('plotly_restyle', (ev) => {
      const [update, indices] = ev || [];
      if (!update || !('visible' in update)) return;
      const idx = indices || plotEl.data.map((_, i) => i);
      idx.forEach((i, k) => {
        const tr = plotEl.data[i];
        if (tr && tr.uid) traceVisibility[tr.uid] = Array.isArray(update.visible) ? update.visible[k] : update.visible;
      });
    });
    new ResizeObserver(() => {
      const nowNarrow = plotEl.clientWidth < 760;
      if (lastModel && nowNarrow !== lastNarrow) drawPlot(lastModel);
    }).observe(plotEl);
  }
}

function renderError(e) {
  renderStatement([{ b: 'Something went wrong: ' }, String(e && e.message ? e.message : e)], []);
}

function zoom(kind) {
  const plotEl = $('plot');
  if (!lastModel || !window.Plotly || !plotEl.data) return;
  const m = lastModel;
  const zone = tz();
  let t0;
  let t1;
  if (kind === 'window') {
    t0 = m.windowStart - 20 * MINUTE;
    t1 = m.windowEnd + 20 * MINUTE;
  } else if (kind === 'cycle') {
    t0 = m.bounds[1] - 30 * MINUTE;
    t1 = m.T + 30 * MINUTE;
  } else if (kind === 'near') {
    t0 = m.T - 6 * HOUR;
    t1 = m.T + 6 * HOUR;
  } else {
    const r = plotEl.layout.xaxis.range;
    const a = parseWallString(String(r[0]).slice(0, 19), zone);
    const b = parseWallString(String(r[1]).slice(0, 19), zone);
    const mid = (a + b) / 2;
    const half = Math.max(b - a, HOUR);
    t0 = mid - half;
    t1 = mid + half;
  }
  const x0 = wallString(t0, zone);
  const x1 = wallString(t1, zone);
  window.Plotly.relayout(plotEl, { 'xaxis.range': [x0, x1], ...fitYRanges(plotEl, x0, x1) });
}

// ---------------------------------------------------------------------------
// Notes, CSV, link
// ---------------------------------------------------------------------------

function link(href, text) {
  const a = document.createElement('a');
  a.href = href;
  a.textContent = text;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}

function li(...parts) {
  const item = document.createElement('li');
  for (const p of parts) item.append(typeof p === 'string' ? document.createTextNode(p) : p);
  return item;
}

/** How CDEC data reaches this page, as a sentence about `subject` (a plural noun); `series`: the CDEC series meant, if one. */
function accessSentence(subject, series) {
  const route = cdecLiveRoute();
  const snap = snapshotInfo(series);
  if (cdecEnv.localProxy) return `${subject} are loaded live, through the local server’s proxy.`;
  if (cdecEnv.proxyTemplate) return `${subject} are loaded live, through the configured CORS proxy.`;
  if (snap) {
    const at = (t) => fmtDateTime(t, tz());
    if (series && snap.seriesGenerated < snap.generated) {
      return `${subject} come from the snapshot published with this site, from its update of ${at(snap.seriesGenerated)}: CDEC could not be reached for them at the latest update (${at(snap.generated)}). Newer readings need the local server or a proxy (Settings).`;
    }
    const older = !series && snap.older ? ` CDEC could not be reached for ${snap.older} series at that update; they are kept from earlier updates, the oldest from ${at(snap.oldest)}.` : '';
    return `${subject} come from the snapshot published with this site (updated ${at(snap.generated)}); newer readings need the local server or a proxy (Settings).${older}`;
  }
  if (route === 'public') return `${subject} are loaded through free public CORS proxies (unreliable).`;
  return `${subject} cannot be read from this page: run node server.mjs or set a proxy in Settings.`;
}

function renderNotes(m) {
  const site = m.site;
  const zone = tz();
  const ul = document.createElement('ul');
  const o = site.obs;
  let observed;
  if (o && o.source === 'cdec') {
    observed = li(
      'Observed: ',
      link(cdecQueryUrl(o.station), `CDEC ${o.station}`),
      ` ${o.label} (sensor ${o.sensor}, ${o.dur === 'E' ? '15-minute' : 'hourly'} data, ${o.units}${o.datum ? ' ' + o.datum : ''}). Provisional data from the California Department of Water Resources. ${accessSentence('They', o)}`,
    );
  } else if (o && o.source === 'noaa') {
    observed = li(
      'Observed: ',
      link(noaaWaterLevelsPageUrl(o.station, o.datum), `NOAA ${o.station}`),
      ` water level (6-minute data, ${o.units} ${datumName(o.datum)}) from NOAA CO-OPS; recent values are preliminary.`,
    );
  } else {
    observed = li('Observed: none. This site shows NOAA tide only.');
  }
  const docsLink = document.createElement('a');
  docsLink.href = '#docs';
  docsLink.textContent = 'Documentation';
  docsLink.addEventListener('click', (e) => {
    e.preventDefault();
    setTab('docs');
  });
  ul.append(
    observed,
    li(
      'Tide only: ',
      link(`https://tidesandcurrents.noaa.gov/noaatidepredictions.html?id=${encodeURIComponent(site.noaa.station)}`, `NOAA ${site.noaa.station} ${site.noaa.name}`.trim()),
      ` tide predictions relative to ${site.noaa.datum === 'NAVD' ? 'NAVD88' : site.noaa.datum}${m.hiloOnly ? '; this station publishes only high and low tides, so the curve between them is interpolated (half-cosine)' : ' (6-minute harmonic predictions)'}. They describe the astronomical tide only — river flow, wind and air pressure are not included.`,
    ),
    li(
      `Alignment: the tide-only curve is ${m.offset.label}.${m.offset.note ? ' ' + m.offset.note : ''}` +
        (m.offset.value !== 0 ? ' The same shift applies at every time, so it cancels in every change; observed values are never shifted.' : ''),
    ),
    li(`Comparison point: ${m.method.label}${m.method.key === 'manual' ? ` (${fmtInterval(m.method.lag)} before the time of interest)` : ''}. ${m.method.help}`),
    li(
      `Times are shown in ${TIME_ZONES[state.tz].label}. CDEC timestamps are read as Pacific local clock time (they skip the spring-forward hour); NOAA data are requested in UTC.`,
    ),
  );
  for (const c of m.covariates) {
    const why = c.key === 'anomaly' && m.anomaly ? ' ' + m.anomaly.why : '';
    ul.append(li(`${c.def.label}: ${c.def.source}${c.def.fallbackNote ? ` (${c.def.fallbackNote})` : ''}.${c.error ? ' Not available: ' + c.error.message + '.' : ''}${why}`));
  }
  if (state.moon) {
    ul.append(li('Moon phases: times of new moon, first quarter, full moon and last quarter computed in the browser with the method in Meeus, Astronomical Algorithms (chapter 49); accurate to about a minute.'));
  }
  if (m.obsError && !m.obsWin.length) ul.append(li(`Observed data could not be loaded: ${m.obsError.message}.`));
  ul.append(li('To check these values against the agencies’ own pages, open the ', docsLink, ' tab.'));
  $('notes-body').replaceChildren(ul);
}

function csvCell(v) {
  if (v == null || (typeof v === 'number' && !Number.isFinite(v))) return '';
  if (typeof v === 'number') return String(Math.round(v * 1000) / 1000);
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadCsv() {
  const m = lastModel;
  if (!m) return;
  const zone = tz();
  const times = [...new Set([...m.obsWin.t, ...m.predWin.t])].filter((t) => t >= m.windowStart && t <= m.windowEnd).sort((a, b) => a - b);
  const obsSet = new Map();
  for (let i = 0; i < m.obsWin.length; i++) obsSet.set(m.obsWin.t[i], m.obsWin.v[i]);
  const head = ['time_local', 'time_utc', 'observed_ft', 'predicted_aligned_ft', 'observed_minus_predicted_ft', 'observed_previous_cycle_ft', 'predicted_previous_cycle_ft'];
  for (const c of m.covariates) head.push(`${c.key}${c.def.alternative ? '_alternative_site' : ''}_${c.def.units}`);
  const lines = [head.join(',')];
  for (const t of times) {
    const o = obsSet.has(t) ? obsSet.get(t) : NaN;
    const p = interp(m.predWin, t, 30 * MINUTE);
    const row = [wallString(t, zone), new Date(t).toISOString(), o, p, o - p, interp(m.obsPrev, t, 45 * MINUTE), interp(m.predPrev, t, 30 * MINUTE)];
    for (const c of m.covariates) row.push(c.series && c.series.length ? (c.def.step ? NaN : interp(c.series, t, (c.def.maxGapMin || 60) * MINUTE)) : NaN);
    lines.push(row.map(csvCell).join(','));
  }
  const blob = new Blob([lines.join('\n') + '\n'], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `tide-cycle-${m.site.id}-${wallString(m.T, zone).slice(0, 16).replace(/[: ]/g, '')}.csv`;
  document.body.append(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

async function copyLink() {
  const url = new URL(urlForState() + location.hash, location.href).href;
  // Touch devices: the system share sheet (Messages, Mail, …); elsewhere copy the link.
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title: document.title, url });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return; // the user closed the sheet
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    note('Link copied', url, 'done');
  } catch {
    prompt('Copy this link:', url);
  }
}

// ---------------------------------------------------------------------------
// Settings and custom sites
// ---------------------------------------------------------------------------

function applySettings() {
  const s = LS.get('settings', {});
  if (typeof s.proxy === 'string' && s.proxy) cdecEnv.proxyTemplate = s.proxy;
  cdecEnv.usePublicProxies = !!s.publicProxies;
}

function applyTheme(theme) {
  if (theme === 'light' || theme === 'dark') document.documentElement.setAttribute('data-theme', theme);
  else document.documentElement.removeAttribute('data-theme');
  try {
    localStorage.setItem('tides.theme', theme);
  } catch {
    /* ignore */
  }
  if (lastModel) drawPlot(lastModel);
  redrawMechanisms();
  redrawForecast();
  redrawHome();
}

/** Enter in a dialog's text field submits with its primary button (the first button is Cancel). */
function enterSubmitsPrimary(form) {
  form.addEventListener('keydown', (e) => {
    const el = e.target;
    if (e.key !== 'Enter' || !(el instanceof HTMLInputElement) || ['checkbox', 'radio'].includes(el.type)) return;
    e.preventDefault();
    const btn = form.querySelector('button.primary[value]');
    if (btn) form.requestSubmit(btn);
  });
}

function wireSettings() {
  const dlg = $('settings-dialog');
  enterSubmitsPrimary(dlg.querySelector('form'));
  $('btn-settings').addEventListener('click', () => {
    const s = LS.get('settings', {});
    $('proxy-input').value = s.proxy || '';
    $('public-proxy-input').checked = !!s.publicProxies;
    let theme = 'auto';
    try {
      theme = localStorage.getItem('tides.theme') || 'auto';
    } catch {
      /* ignore */
    }
    $('theme-select').value = theme;
    $('access-status').textContent = accessSentence('CDEC observations');
    dlg.returnValue = '';
    dlg.showModal();
  });
  $('theme-select').addEventListener('change', (e) => applyTheme(e.target.value));
  // Layout: saved, then the page reloads so js/layout.js applies it (from the outer page when
  // the app runs in a forced-layout frame).
  const layoutMode = (window.tidesLayout && window.tidesLayout.mode) || 'auto';
  for (const b of dlg.querySelectorAll('[data-layout]')) {
    b.setAttribute('aria-pressed', String(b.dataset.layout === layoutMode));
    b.addEventListener('click', () => {
      if (b.dataset.layout === layoutMode) return;
      try {
        if (b.dataset.layout === 'auto') localStorage.removeItem('tides.layout');
        else localStorage.setItem('tides.layout', b.dataset.layout);
      } catch {
        /* ignore */
      }
      const top = window.top || window;
      // The outer page reopens at the frame's address, so the view is kept. Setting href to
      // an address that differs only in its #hash does not reload, so set it, then reload.
      try {
        top.history.replaceState(null, '', location.href);
      } catch {
        /* ignore */
      }
      top.location.reload();
    });
  }
  dlg.addEventListener('close', () => {
    if (dlg.returnValue !== 'save') return;
    const proxy = $('proxy-input').value.trim();
    const s = { proxy, publicProxies: $('public-proxy-input').checked };
    LS.set('settings', s);
    cdecEnv.proxyTemplate = proxy || '';
    cdecEnv.usePublicProxies = s.publicProxies;
    cdecEnv.directBlocked = false;
    cdecEnv.deadProxies.clear();
    clearCdecCaches();
    latestInfo.fetchedAt = 0;
    update({ refreshLatest: true });
  });
  $('btn-clear-cache').addEventListener('click', () => {
    clearCdecCaches();
    location.reload();
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (document.documentElement.hasAttribute('data-theme')) return;
    if (lastModel) drawPlot(lastModel);
    redrawForecast();
    redrawHome();
  });
}

let editingCustom = null;

/** CDEC fields are shown only when observed data comes from CDEC. */
function syncCustomObsFields() {
  const cdec = $('cs-obs').value === 'cdec';
  for (const el of document.querySelectorAll('[data-cdec-field]')) {
    el.hidden = !cdec;
    // Disabled while hidden, so the browser's form checks skip them.
    for (const input of el.querySelectorAll('input, select')) input.disabled = !cdec;
  }
  // Required only when shown, so the dialog stays open until it is filled in.
  $('cs-cdec').required = cdec;
}

function openCustomDialog(existing) {
  editingCustom = existing || null;
  const f = existing || {};
  $('cs-name').value = f.name || '';
  $('cs-obs').value = f.obsSource || (f.cdecStation ? 'cdec' : 'noaa');
  $('cs-cdec').value = f.cdecStation || '';
  $('cs-sensor').value = f.cdecSensor || 1;
  $('cs-dur').value = f.cdecDur || 'E';
  $('cs-noaa').value = f.noaaStation || '';
  $('cs-datum').value = f.noaaDatum || 'MLLW';
  $('cs-offset').value = Number.isFinite(f.offset) ? f.offset : '';
  $('cs-met').value = f.metStation || '';
  $('cs-delete').hidden = !existing;
  syncCustomObsFields();
  $('custom-dialog').returnValue = '';
  $('custom-dialog').showModal();
}

function wireCustomDialog() {
  const dlg = $('custom-dialog');
  enterSubmitsPrimary($('custom-form'));
  $('cs-delete').addEventListener('click', () => {
    if (!editingCustom) return;
    customSites = customSites.filter((f) => f.id !== editingCustom.id);
    LS.set('customSites', customSites);
    dlg.close('deleted');
    state.siteId = DEFAULTS.site;
    if (!state.alignExplicit) state.align = defaultAlign(currentSite());
    syncControls();
    update();
  });
  $('cs-obs').addEventListener('change', syncCustomObsFields);
  dlg.addEventListener('close', () => {
    if (dlg.returnValue !== 'save') return;
    const obsSource = $('cs-obs').value;
    const cdecStation = obsSource === 'cdec' ? $('cs-cdec').value.trim().toUpperCase() : '';
    const noaaStation = $('cs-noaa').value.trim();
    if (!/^\d{7}$/.test(noaaStation)) {
      note('Custom site not saved', 'the NOAA station is a 7-digit number, e.g. 9414290', 'warn');
      return;
    }
    if (obsSource === 'cdec' && !/^[A-Z0-9]{2,5}$/.test(cdecStation)) {
      note('Custom site not saved', 'enter the CDEC station (3 letters, e.g. MAL), or choose NOAA or no observed data', 'warn');
      return;
    }
    const offsetRaw = $('cs-offset').value.trim();
    const metStation = $('cs-met').value.trim();
    const fields = {
      id: editingCustom ? editingCustom.id : `X-${obsSource === 'cdec' ? cdecStation + '-' : ''}${noaaStation}${obsSource === 'none' ? '-P' : ''}`,
      name: $('cs-name').value.trim(),
      obsSource,
      cdecStation,
      cdecSensor: parseInt($('cs-sensor').value, 10) || 1,
      cdecDur: $('cs-dur').value,
      noaaStation,
      noaaDatum: $('cs-datum').value,
      offset: obsSource === 'cdec' && offsetRaw !== '' ? parseFloat(offsetRaw) : null,
      metStation: /^\d{7}$/.test(metStation) ? metStation : '',
    };
    customSites = customSites.filter((f) => f.id !== fields.id).concat([fields]);
    LS.set('customSites', customSites);
    state.siteId = fields.id;
    if (!state.alignExplicit) state.align = defaultAlign(currentSite());
    syncControls();
    update();
  });
}

// ---------------------------------------------------------------------------
// Page tabs (Home | Explorer | Mechanisms | Forecasting | Documentation)
// ---------------------------------------------------------------------------

function currentTab() {
  if (isHomeHash()) return 'home';
  if (location.hash === '#docs' || location.hash.startsWith('#docs/')) return 'docs';
  if (isForecastHash()) return 'forecast';
  return isMechHash() ? 'mech' : 'explorer';
}

/** Resolves once the plotting library and the CDEC route are known (see init). */
let markAppReady;
const appReady = new Promise((resolve) => (markAppReady = resolve));

/** What the Mechanisms tab needs from the Explorer: the shared site and time zone. */
const mechHost = {
  ready: appReady,
  sites: () => allSites(),
  site: () => currentSite(),
  tz: () => tz(),
  invalidateRecent() {
    invalidateRecentCdec();
    invalidateRecentNoaa();
  },
  openForecast(sectionId) {
    setTab('forecast');
    requestAnimationFrame(() => openForecastSection(sectionId));
  },
  openMech(hash) {
    history.pushState(null, '', urlForState() + hash);
    showTab('mech');
    window.scrollTo(0, 0);
  },
  setSite(id) {
    if (id === state.siteId || !allSites().some((s) => s.id === id)) return;
    state.siteId = id;
    if (!state.alignExplicit) state.align = defaultAlign(currentSite());
    syncControls();
    update();
  },
};

function renderDocsPage() {
  renderVerify($('docs-verify'), lastModel, tz());
  renderSites($('docs-sites'), allSites());
}

/** The averaging changed while the Explorer was hidden: re-run its analysis when shown. */
let avgStale = false;

function showTab(tab) {
  const home = tab === 'home';
  const docs = tab === 'docs';
  const mech = tab === 'mech';
  const forecast = tab === 'forecast';
  $('page-home').hidden = !home;
  $('tab-home').setAttribute('aria-selected', String(home));
  $('page-explorer').hidden = home || docs || mech || forecast;
  $('page-mech').hidden = !mech;
  $('page-forecast').hidden = !forecast;
  $('page-docs').hidden = !docs;
  $('tab-explorer').setAttribute('aria-selected', String(!home && !docs && !mech && !forecast));
  $('tab-mech').setAttribute('aria-selected', String(mech));
  $('tab-forecast').setAttribute('aria-selected', String(forecast));
  $('tab-docs').setAttribute('aria-selected', String(docs));
  if (home) showHome(mechHost);
  else if (docs) {
    renderDocsPage();
    scrollToDocsSection();
  }
  else if (mech) showMechanisms(mechHost);
  else if (forecast) showForecast(mechHost);
  else if (avgStale) {
    avgStale = false;
    update();
  } else if (plotStale && lastModel) drawPlot(lastModel);
  else if (window.Plotly && plotReady) window.Plotly.Plots.resize($('plot'));
}

/** #docs/<name> opens the Documentation tab at the section with id doc-<name>. */
function scrollToDocsSection() {
  const m = /^#docs\/([\w-]+)$/.exec(location.hash);
  const target = m && document.getElementById('doc-' + m[1]);
  if (target) requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
}

function setTab(tab) {
  if (tab === currentTab()) return showTab(tab);
  history.pushState(null, '', urlForState() + (tab === 'home' ? HOME_HASH : tab === 'docs' ? '#docs' : tab === 'mech' ? mechTabHash() : tab === 'forecast' ? FORECAST_HASH : ''));
  showTab(tab);
  window.scrollTo(0, 0);
}

function wireTabs() {
  $('tab-home').addEventListener('click', () => setTab('home'));
  // Help remembers the tab it was opened from; its ✕ (phones) goes back there.
  let helpFrom = 'home';
  $('btn-help').addEventListener('click', () => {
    if (currentTab() !== 'docs') helpFrom = currentTab();
    setTab('docs');
  });
  $('docs-x').addEventListener('click', () => setTab(helpFrom));
  for (const b of document.querySelectorAll('[data-open-settings]')) b.addEventListener('click', () => $('btn-settings').click());
  for (const a of document.querySelectorAll('[data-home-tab]')) {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      setTab(a.dataset.homeTab);
    });
  }
  $('tab-explorer').addEventListener('click', () => setTab('explorer'));
  $('tab-mech').addEventListener('click', () => setTab('mech'));
  $('tab-forecast').addEventListener('click', () => setTab('forecast'));
  $('tab-docs').addEventListener('click', () => setTab('docs'));
  window.addEventListener('popstate', () => showTab(currentTab()));
  window.addEventListener('hashchange', () => showTab(currentTab()));
  // A contents link to the section already in the address bar fires no hashchange.
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href^="#docs/"]');
    if (a && a.getAttribute('href') === location.hash) scrollToDocsSection();
  });
}

// ---------------------------------------------------------------------------
// Start-up
// ---------------------------------------------------------------------------

function waitForPlotly(timeoutMs = 20000) {
  return new Promise((resolve) => {
    const start = Date.now();
    (function poll() {
      if (window.Plotly) return resolve(true);
      if (Date.now() - start > timeoutMs) return resolve(false);
      setTimeout(poll, 50);
    })();
  });
}

function autoRefresh() {
  // The Forecasting tab reloads once its data are 30 minutes old.
  if (!document.hidden && forecastStale()) refreshForecast();
  if (!document.hidden && homeStale()) refreshHome();
  if (!document.hidden && currentTab() === 'mech' && !/[?&](t|end)=/.test(location.hash)) {
    // The Mechanisms tab follows the latest reading unless its time of interest is set.
    invalidateRecentCdec();
    invalidateRecentNoaa();
    refreshMechanisms();
  }
  if (document.hidden || !lastModel) return;
  const now = Date.now();
  const live = state.followLatest || lastModel.windowEnd > now - 2 * HOUR;
  if (!live) return;
  invalidateRecentCdec();
  invalidateRecentNoaa();
  latestInfo.fetchedAt = 0;
  update({ refreshLatest: true });
}

function showVersion() {
  const v = $('app-version');
  v.textContent = `v${VERSION}`;
  v.title = `Released ${RELEASE_DATE}`;
  $('app-changelog').href = CHANGELOG_URL;
  $('app-source').href = REPO_URL;
  for (const el of document.querySelectorAll('[data-version]')) el.textContent = `v${VERSION}`;
  for (const el of document.querySelectorAll('a[data-release-link]')) el.href = releaseUrl();
  for (const el of document.querySelectorAll('a[data-changelog-link]')) el.href = CHANGELOG_URL;
}

async function init() {
  showVersion();
  // The documentation contents start closed on narrow screens, where they sit above the text.
  if (matchMedia('(max-width: 900px)').matches) document.querySelector('.docs-toc-box').open = false;
  initStatus();
  // The bare address opens the Home tab; links with the Explorer's settings but no # still
  // open the Explorer, as before the Home tab existed.
  if (!location.hash && !location.search) history.replaceState(null, '', location.pathname + HOME_HASH);
  readUrl();
  if (!state.alignExplicit) state.align = defaultAlign(currentSite());
  buildStaticSelects();
  syncControls();
  wireControls();
  wireTabs();
  showTab(currentTab());
  applySettings();
  const [plotlyOk] = await Promise.all([waitForPlotly(), detectEnvironment()]);
  if (!plotlyOk) note('Plotting library not loaded', 'check the internet connection', 'error');
  applySettings();
  markAppReady();
  if (!cdecEnv.localProxy && !cdecEnv.proxyTemplate) {
    const snap = snapshotInfo();
    if (snap) {
      const older = snap.older ? `; CDEC could not be reached for ${snap.older} series then, kept from earlier updates (the oldest ${fmtDateTime(snap.oldest, tz())})` : '';
      note('CDEC data from the published snapshot', `updated ${fmtDateTime(snap.generated, tz())}${older}`, 'info');
    }
  }
  await update();
  setInterval(autoRefresh, 5 * 60e3);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && lastModel && Date.now() - latestInfo.fetchedAt > 5 * 60e3) autoRefresh();
  });
}

// With a forced layout narrower than the window, this page only holds the app in a frame
// (js/layout.js), so the app starts in the frame instead.
if (!(window.tidesLayout && window.tidesLayout.framed)) init();
