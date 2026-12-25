// Focused View (was "I'm Old"): a full-screen, very large and simple version of the Home tab for phones held
// upright. A fixed header (view title, a big circled X to leave), a fixed bar with the two
// repeated buttons (time of interest, covariate), one view at a time, and a fixed footer with
// big ← → arrows (a sideways swipe does the same, except on a plot, where the data slides).
// All views share Home's time of interest and covariate (js/homepage.js homeApi).
// Also: on the Home tab on a phone, a pinch or two-finger touch offers this mode.
// The calculations are in js/old.js.

import { homeApi as H, isFocusHash, HOME_HASH } from './homepage.js';
import { DAY, wallString, localDateString } from './time.js';
import { themeColors } from './plot.js';
import { mechColors } from './mechplot.js';
import { mechanismList } from './mechanisms.js';
import { forecastSnapshot, CHIP_TITLES } from './forecastpage.js';
import { LEVELS } from './forecast.js';
import { plotlyConfig } from './touch.js';
import { createSlidePlot } from './slideplot.js';
import { getAveraging, avgInfo } from './smoothing.js';
import { focusBullets, cyclesPhrase, focusDaily } from './comparetext.js';
import { OLD_VIEWS, OLD_WORD, pickHighs, shiftHigh, oldNum, oldSigned, oldDayTime, oldStamp, oldShort, anomalyParts, swipeDir, dayHighest, forecastFor } from './old.js';
import { bulletinUrl, parseBulletins, observedExtreme } from './fcquality.js';
import { fetchText } from './data/net.js';

const NO_PROMPT = 'tides.oldPrompt.off';
let root = null;
let view = 0;
let open = false;
const sp = {}; // slide plots by view key

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function btn(cls, text, fn) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', fn);
  return b;
}

const tz = () => H.tz();
const T = () => H.centre();
const cov = () => H.state().cov;
const covDef = (k = cov()) => H.covariates.find((c) => c.key === k);
const covUnit = (k = cov()) => {
  const D = H.data();
  return k === 'wind' && D && D.windDef && D.windDef.units ? D.windDef.units : covDef(k).unit;
};

// ---------------------------------------------------------------------------
// Frame
// ---------------------------------------------------------------------------

function build() {
  root = el('div', 'old');
  root.id = 'old-mode';
  root.hidden = true;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'old-title');
  root.innerHTML = `
    <div class="old-turn" aria-live="polite"><span class="old-turn-icon" aria-hidden="true">📱</span>Turn your phone upright</div>
    <header class="old-head">
      <h2 id="old-title">Focused View</h2>
      <button type="button" class="old-share" id="old-share" aria-label="Share a link to Focused View">Share</button>
      <button type="button" class="old-x" id="old-x" aria-label="Leave Focused View">✕</button>
    </header>
    <div class="old-bar">
      <button type="button" class="old-pill" id="old-time" aria-haspopup="dialog"></button>
      <button type="button" class="old-pill" id="old-cov" aria-haspopup="dialog"></button>
    </div>
    <div class="old-main" id="old-main"></div>
    <footer class="old-foot">
      <button type="button" class="old-arrow" id="old-prev" aria-label="Previous view">←</button>
      <span class="old-count" id="old-count"></span>
      <button type="button" class="old-arrow" id="old-next" aria-label="Next view">→</button>
    </footer>
    <div class="old-sheet" id="old-sheet" hidden></div>`;
  document.body.append(root);
  const $ = (id) => root.querySelector('#' + id);
  $('old-x').addEventListener('click', close);
  $('old-share').addEventListener('click', shareLink);
  $('old-prev').addEventListener('click', () => go(view - 1));
  $('old-next').addEventListener('click', () => go(view + 1));
  $('old-time').addEventListener('click', openTimeSheet);
  $('old-cov').addEventListener('click', openCovSheet);
  // Sideways swipe between views (not on a plot: there the data slides).
  let s = null;
  const main = $('old-main');
  main.addEventListener('touchstart', (e) => {
    s = e.touches.length === 1 && !e.target.closest('.old-plot') ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
  }, { passive: true });
  main.addEventListener('touchend', (e) => {
    if (!s) return;
    const t = e.changedTouches[0];
    const d = swipeDir(t.clientX - s.x, t.clientY - s.y);
    s = null;
    if (d) go(view - d);
  });
  // No page scrolling or pinch zoom while open.
  root.addEventListener('touchmove', (e) => {
    if (!e.target.closest('.old-scroll')) e.preventDefault();
  }, { passive: false });
  window.addEventListener('home:change', (e) => {
    if (!open) return;
    if (e.detail && e.detail.what === 'data') render();
    else renderLight();
  });
  window.addEventListener('resize', () => {
    if (open) render();
  });
}

/** The short …/focus address next to the running page (so /dev/ shares /dev/focus). */
function focusLink() {
  const u = new URL('focus', location.origin + location.pathname.replace(/focus\/?$/, ''));
  return u.href;
}

/** Share sheet where the browser has one, else copy the link and say so on the button. */
async function shareLink() {
  const url = focusLink();
  const btn = root.querySelector('#old-share');
  if (navigator.share) {
    try { await navigator.share({ title: 'Tide Focused View', url }); } catch { /* cancelled */ }
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    btn.textContent = 'Copied';
  } catch {
    window.prompt('Copy this link:', url);
    return;
  }
  setTimeout(() => { btn.textContent = 'Share'; }, 2000);
}

export function openOldMode() {
  if (!root) build();
  hidePrompt();
  open = true;
  root.hidden = false;
  document.documentElement.classList.add('old-open');
  render();
  root.querySelector('#old-x').focus({ preventScroll: true });
}

function close() {
  open = false;
  root.hidden = true;
  closeSheet();
  document.documentElement.classList.remove('old-open');
  document.getElementById('home-old')?.focus({ preventScroll: true });
  // Opened from the short …/focus address: leaving goes to the ordinary Home tab.
  if (isFocusHash()) history.replaceState(null, '', location.pathname + location.search + HOME_HASH);
}

function go(i) {
  view = (i + OLD_VIEWS.length) % OLD_VIEWS.length;
  render();
}

/** The two repeated buttons: identical text format on every view. */
function renderBar() {
  // Values only (no "Time"/"Covariate" words), so they can be as big as the button allows.
  root.querySelector('#old-time').replaceChildren(el('b', '', oldStamp(T(), tz())));
  root.querySelector('#old-cov').replaceChildren(el('b', '', covDef().name));
  root.querySelector('#old-time').setAttribute('aria-label', `Time: ${oldStamp(T(), tz())}. Change`);
  root.querySelector('#old-cov').setAttribute('aria-label', `Covariate: ${covDef().name}. Change`);
}

function render() {
  if (!root) return;
  const v = OLD_VIEWS[view];
  root.querySelector('#old-title').textContent = v.title;
  root.querySelector('#old-count').textContent = `${view + 1} of ${OLD_VIEWS.length}`;
  root.dataset.view = v.key;
  renderBar();
  const main = root.querySelector('#old-main');
  if (!H.data()) {
    main.replaceChildren(el('p', 'old-big', 'Loading…'));
    return;
  }
  // Plots are kept (their slide state lives on the node); other views are rebuilt.
  if (v.key === 'plot' || v.key === 'covariates') renderPlotView(main, v.key);
  else main.replaceChildren(VIEWS[v.key]());
}

/** The time moved (a slide here or on Home): update the numbers, not the plots. */
function renderLight() {
  renderBar();
  const k = OLD_VIEWS[view].key;
  if (k === 'plot' || k === 'covariates') {
    const p = sp[k];
    if (p && Math.abs(p.center - T()) > 1000) p.setCenter(T());
    renderValues(k);
  } else render();
}

// ---------------------------------------------------------------------------
// Sheets: the time and the covariate list (big, the list scrolls)
// ---------------------------------------------------------------------------

function sheet(title, body) {
  const sh = root.querySelector('#old-sheet');
  const head = el('div', 'old-sheet-head');
  head.append(el('h3', '', title), btn('old-x', '✕', closeSheet));
  head.lastChild.setAttribute('aria-label', 'Close');
  sh.replaceChildren(head, body);
  sh.hidden = false;
}
function closeSheet() {
  const sh = root && root.querySelector('#old-sheet');
  if (sh) sh.hidden = true;
}

function openCovSheet() {
  const list = el('div', 'old-list old-scroll');
  for (const c of H.covariates) {
    const av = H.covAvailability(c.key);
    const b = btn('old-item', null, () => {
      closeSheet();
      H.setCov(c.key);
    });
    b.setAttribute('aria-pressed', String(c.key === cov()));
    b.disabled = !av.ok;
    b.append(el('b', '', c.name), el('span', '', av.ok ? c.sub : av.reason));
    list.append(b);
  }
  sheet('Choose Covariate', list);
  list.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'center' });
}

function openTimeSheet() {
  const box = el('div', 'old-timebox');
  const label = el('label', 'old-label', 'Jump to a day (from noon)');
  const input = el('input', 'old-date');
  input.type = 'date';
  input.max = localDateString(Date.now(), tz());
  const s = H.state();
  input.value = localDateString(s.t != null ? s.t : T(), tz());
  label.append(input);
  // On the Anomaly view a day leads to its high tides (pick one), not to noon.
  const anomaly = OLD_VIEWS[view].key === 'anomaly';
  if (anomaly) label.firstChild.textContent = 'Jump to a high tide on a day';
  const goDay = btn('old-go', anomaly ? 'Show its high tides' : 'Choose this day', () => {
    if (!input.value) return;
    if (anomaly) openHighSheet(input.value);
    else {
      closeSheet();
      H.setDay(input.value);
    }
  });
  const latest = btn('old-go is-alt', 'Most recent', () => {
    closeSheet();
    H.setDay(null);
  });
  box.append(label, goDay, latest);
  sheet('Time', box);
}

/** How many tidal cycles back the comparison goes: ◀ further back, ▶ nearer (as on Home). */
function openCyclesSheet() {
  const box = el('div', 'old-timebox');
  const n = H.cycles();
  const row = el('div', 'old-stepper');
  const prev = btn('old-go is-alt old-step', '◀', () => setN(n + 1));
  const next = btn('old-go is-alt old-step', '▶', () => setN(n - 1));
  prev.setAttribute('aria-label', 'One more cycle back');
  next.setAttribute('aria-label', 'One cycle less');
  prev.disabled = n >= H.maxCycles;
  next.disabled = n <= 1;
  const val = el('b', 'old-step-n', String(n));
  val.setAttribute('aria-live', 'polite');
  row.append(prev, val, next);
  const say = el('p', 'old-text', `Comparing with ${cyclesPhrase(n)}: the same point in the tide ${n} tidal day${n > 1 ? 's' : ''} (about ${n} × 24 h 50 min) earlier.`);
  const done = btn('old-go', 'Done', closeSheet);
  box.append(row, say, done);
  sheet('Tidal cycles back', box);
  function setN(k) {
    H.setCycles(k);
    openCyclesSheet();
  }
}

/** The high tides of a day, big, with the tide book time and level; a tap jumps there. */
async function openHighSheet(day) {
  const list = el('div', 'old-list old-scroll');
  list.append(el('p', 'old-note', 'Loading the tide book…'));
  sheet('Pick a high tide', list);
  let highs = [];
  try {
    highs = await H.highsOn(day);
  } catch (e) {
    list.replaceChildren(el('p', 'old-note', 'The tide book could not be loaded.'));
    return;
  }
  if (!highs.length) {
    list.replaceChildren(el('p', 'old-note', 'No high tide on that day.'));
    return;
  }
  list.replaceChildren(
    ...highs.map((h) => {
      const b = btn('old-item old-high', null, () => {
        closeSheet();
        H.setTime(h.t);
      });
      b.disabled = h.t > Date.now();
      b.append(
        el('b', 'old-high-time', oldDayTime(h.t, tz())),
        el('span', 'old-high-level', `Tide book ${oldNum(h.level)} ft`),
        el('span', '', h.type === 'HHW' ? 'Higher high tide' : 'Lower high tide'),
      );
      return b;
    }),
  );
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

const VIEWS = { overview, about, highs, cmphighs, forecast, anomaly };

/** A button with the punctuation after it, kept on one line. */
function link(text, fn, after = '') {
  const s = el('span', 'old-nowrap');
  s.append(btn('old-inline', text, fn), after);
  return s;
}

/**
 * Whether the data needed at t and its comparison point t−Δt is loaded. If not, earlier data
 * starts loading (the view redraws when it arrives) and a box says so, with a tap to load.
 * Returns null when ready, else the box.
 */
function dataBox(t, C) {
  const D = H.data();
  let why = null;
  let act = null;
  if (!D.obs || !D.obs.length) {
    why = D.errors && D.errors.obs ? 'The water levels could not be loaded.' : 'The water levels have not loaded yet.';
    act = () => H.reload();
  } else if ((Number.isFinite(C) && C < D.t0) || t < D.t0) {
    why = 'Loading the earlier water levels for this comparison…';
    act = () => H.loadMore('earlier');
    if (!D.loadingMore) H.loadMore('earlier');
  }
  if (!why) return null;
  const b = btn('old-loadbox', null, () => {
    act();
    b.querySelector('span').textContent = 'Loading…';
  });
  b.append(el('b', '', why), el('span', '', 'Tap to load'));
  return b;
}

// CNRFC bulletins (Iowa Environmental Mesonet) for the Overview: loaded once per data load.
let bull = { key: null, list: null, failed: false };
function bulletins() {
  const D = H.data();
  const key = D.loadedAt;
  if (bull.key === key) return bull;
  bull = { key, list: null, failed: false };
  const day0 = localDateString(D.T - 3 * DAY, 'UTC');
  const day1 = localDateString(D.T + 2 * DAY, 'UTC');
  fetchText(bulletinUrl(day0, day1), { label: 'CNRFC Delta Tide Forecast bulletins (Iowa Environmental Mesonet)', timeoutMs: 30000 })
    .then((text) => { if (bull.key === key) bull.list = parseBulletins(text, 'MLIC1'); })
    .catch((e) => { console.error(e); if (bull.key === key) bull.failed = true; })
    .finally(() => { if (open && bull.key === key && OLD_VIEWS[view].key === 'overview') render(); });
  return bull;
}

/** Segments ({ b } bold) into an element. */
function segs(node, line) {
  for (const s of line) node.append(typeof s === 'string' ? s : el('b', '', s.b));
  return node;
}

/** The highest tide today and yesterday: river forecast, tide book, actual. */
function overview() {
  const D = H.data();
  const z = tz();
  const today = localDateString(D.T, z);
  const yday = localDateString(D.T - DAY, z);
  const wrap = el('div', 'old-view old-scroll');
  if (!D.live) wrap.append(el('p', 'old-text old-note', `Showing an earlier day: ${oldDayTime(D.T, z)}.`));
  const hT = dayHighest(D.rawEvents, today, z, D.offset);
  const hY = dayHighest(D.rawEvents, yday, z, D.offset);
  const wait = dataBox(hY ? hY.t : D.T, NaN);
  if (wait) {
    wrap.append(wait);
    return wrap;
  }
  const b = bulletins();
  const list = b.list || [];
  const out = focusDaily({
    tz: z,
    today: hT && { ...hT, fc: forecastFor(list, hT.t) },
    yesterday: hY && { ...hY, obs: observedExtreme(D.obs, hY.t, 'H'), fc: forecastFor(list, hY.t) },
    updated: D.loadedAt,
  });
  for (const s of out.sections) {
    wrap.append(el('h3', 'old-sub', s.title));
    const ul = el('ul', 'old-text old-bullets');
    for (const line of s.lines) ul.append(segs(el('li'), line));
    wrap.append(ul);
  }
  if (!b.list) wrap.append(el('p', 'old-note', b.failed ? 'The river forecast bulletins could not be loaded.' : 'Loading the river forecast…'));
  wrap.append(segs(el('p', 'old-text'), out.updated));
  return wrap;
}

/** What the views show and the settings behind them (was the top of the Overview). */
function about() {
  const D = H.data();
  const latest = Number.isFinite(D.latest) ? D.latest : D.lastObs;
  const t = T();
  const ci = H.compareInfo(t);
  const n = ci ? ci.n : H.cycles();
  const p = el('p', 'old-text');
  p.append(
    'These pages show the ',
    el('b', '', 'Mallard Island gauge'),
    ': the observed water level next to the tide book. The latest reading is from ',
    link(oldDayTime(latest, tz()), openTimeSheet, '.'),
    ' Readings are compared with ',
    link(cyclesPhrase(n), openCyclesSheet, ','),
    ' and the plots show ',
    link(covDef().name, openCovSheet, '.'),
    ' Tap an underlined value to change it.',
  );
  const wrap = el('div', 'old-view old-scroll');
  wrap.append(p);
  if (!D.live) wrap.append(el('p', 'old-text old-note', `Showing an earlier day: ${oldDayTime(D.T, tz())}.`));
  // The reading in short bullets (js/comparetext.js focusBullets), once the data is there.
  const wait = dataBox(t, ci ? ci.C : NaN);
  if (wait || !ci) {
    wrap.append(wait || el('p', 'old-text', 'Loading…'));
    return wrap;
  }
  const ul = el('ul', 'old-text old-bullets');
  for (const line of focusBullets({ ...ci, tz: tz() })) {
    const li = el('li');
    for (const seg of line) {
      if (typeof seg === 'string') li.append(seg);
      else if (seg.act === 'cycles') li.append(btn('old-inline', seg.b, openCyclesSheet));
      else li.append(el('b', '', seg.b));
    }
    ul.append(li);
  }
  wrap.append(ul);
  return wrap;
}

/**
 * Compare Anomaly: the anomaly (water level − tide book) at the high tides around the time of
 * interest, against the same point n tidal cycles before.
 */
function cmphighs() {
  const D = H.data();
  const t = T();
  const n = H.cycles();
  const wrap = el('div', 'old-view');
  const lead = el('p', 'old-text');
  lead.append(
    'Water level minus tide book (ft) at the high tides around ',
    el('b', '', oldShort(t, tz())),
    ', compared with ',
    link(n > 1 ? `${n} cycles before` : '1 cycle before', openCyclesSheet, ':'),
  );
  const avg = getAveraging();
  if (avg !== 'raw') lead.append(` Values are a ${avgInfo(avg).label} of the anomaly.`);
  wrap.append(lead);
  const wait = dataBox(t, H.backOf(t));
  if (wait) {
    wrap.append(wait);
    return wrap;
  }
  const { before, after } = pickHighs(D.rawEvents, t, 2);
  const tbl = el('table', 'old-table');
  const head = el('tr');
  for (const h of ['High', 'Current', 'Prior', 'Δ']) head.append(el('th', '', h));
  const thead = el('thead');
  thead.append(head);
  const tb = el('tbody');
  const row = (e) => {
    const tr = el('tr');
    const cur = H.readout(e.t) || {};
    const pr = H.readout(H.backOf(e.t)) || {};
    const fc = cur.levelKind === 'forecast';
    const cell = (text, cls = '') => tr.append(el('td', cls, text));
    cell(oldShort(e.t, tz()), 'is-time');
    cell(oldSigned(cur.anomaly), fc ? 'is-fc' : '');
    cell(oldSigned(pr.anomaly));
    cell(oldSigned(cur.anomaly - pr.anomaly), fc ? 'is-fc' : '');
    tb.append(tr);
  };
  before.forEach(row);
  const now = el('tr', 'old-now');
  const nc = el('td', '', `▼ ${oldShort(t, tz())} ▲`);
  nc.colSpan = 4;
  now.append(nc);
  tb.append(now);
  after.forEach(row);
  tbl.append(thead, tb);
  wrap.append(tbl);
  const key = el('p', 'old-key');
  key.append(el('span', 'old-key-obs', 'observed'), ' ', el('span', 'is-fc', 'forecast'), ' · Δ = Current − Prior');
  wrap.append(key);
  return wrap;
}

function highs() {
  const D = H.data();
  const t = T();
  const { before, after } = pickHighs(D.rawEvents, t, 2);
  const wrap = el('div', 'old-view');
  wrap.append(el('p', 'old-lead', 'Tide book predictions and observed or forecast water levels for recent and future high tides are:'));
  const tbl = el('table', 'old-table');
  const k = cov();
  const showCov = window.innerWidth >= 380;
  const head = el('tr');
  for (const h of ['High', 'Book', 'Water', 'Diff', ...(showCov ? [OLD_WORD[k]] : [])]) head.append(el('th', '', h));
  const thead = el('thead');
  thead.append(head);
  const tb = el('tbody');
  const row = (e) => {
    const tr = el('tr');
    const book = e.v + D.offset;
    const r = H.readout(e.t);
    const fc = r.levelKind === 'forecast';
    const cell = (text, cls = '') => tr.append(el('td', cls, text));
    cell(oldShort(e.t, tz()), 'is-time');
    cell(oldNum(book));
    cell(oldNum(r.level), fc ? 'is-fc' : '');
    cell(oldSigned(r.level - book), fc ? 'is-fc' : '');
    if (showCov) {
      const c = H.covAt(k, e.t);
      cell(Number.isFinite(c.v) ? c.v.toFixed(covDef(k).decimals) : 'N/A', c.kind === 'forecast' ? 'is-fc' : '');
    }
    tb.append(tr);
  };
  before.forEach(row);
  const now = el('tr', 'old-now');
  const nc = el('td', '', `▼ ${oldShort(t, tz())} ▲`);
  nc.colSpan = showCov ? 5 : 4;
  now.append(nc);
  tb.append(now);
  after.forEach(row);
  tbl.append(thead, tb);
  wrap.append(tbl);
  const key = el('p', 'old-key');
  key.append(el('span', 'old-key-obs', 'observed'), ' ', el('span', 'is-fc', 'forecast'), ` · ft · ${covUnit(k)}`);
  wrap.append(key);
  const nav = el('div', 'old-row');
  const move = (dir) => {
    const nt = shiftHigh(D.rawEvents, T(), dir);
    if (Number.isFinite(nt)) H.setCentre(nt);
    render();
  };
  nav.append(btn('old-go is-alt', '▲ Earlier', () => move(-1)), btn('old-go is-alt', 'Later ▼', () => move(1)));
  if (H.state().t == null) nav.append(btn('old-go is-alt', 'Reset', () => {
    H.setCentre(Number.isFinite(D.lastObs) ? D.lastObs : D.T);
    render();
  }));
  wrap.append(nav);
  return wrap;
}

function forecast() {
  const f = forecastSnapshot();
  const wrap = el('div', 'old-view old-fc');
  if (!H.data().live) wrap.append(el('p', 'old-note', 'For the coming days, not the day shown.'));
  for (const k of Object.keys(CHIP_TITLES)) {
    const s = f.status[k];
    const lvl = s ? s.level : -1;
    const b = el('div', `old-fc-box lvl-edge-${lvl >= 0 ? LEVELS[lvl].key : 'none'}`);
    const head = el('div', 'old-fc-head');
    head.append(el('b', '', CHIP_TITLES[k]), el('span', `lvl lvl-${lvl >= 0 ? LEVELS[lvl].key : 'none'}`, lvl >= 0 ? LEVELS[lvl].word : s ? 'No data' : 'Loading…'));
    b.append(head, el('p', '', s ? s.text : ''));
    wrap.append(b);
  }
  return wrap;
}

function anomaly() {
  const t = T();
  const wrap = el('div', 'old-view');
  const r = H.readout(t);
  const top = el('p', 'old-lead');
  top.append('Anomaly ', el('b', 'old-huge-inline', `${oldSigned(r.anomalyRaw ?? r.anomaly)} ft`), ` at ${oldShort(t, tz())}, made up of:`);
  wrap.append(top);
  const s = H.splitAt(t);
  if (!s.row) {
    wrap.append(el('p', 'old-big', s.reason));
    return wrap;
  }
  const c = mechColors();
  const parts = anomalyParts(s.row, mechanismList(s.cfg));
  const max = Math.max(...parts.map((p) => Math.abs(p.value)), 0.01);
  const list = el('div', 'old-bars');
  for (const p of parts) {
    const row = el('div', 'old-bar-row');
    const lab = el('div', 'old-bar-lab');
    lab.append(el('b', '', H.short[p.key] || p.key), el('span', '', `${oldSigned(p.value)} ft · ${Math.round(p.share * 100)}%`));
    const track = el('div', 'old-track');
    const bar = el('div', 'old-fill');
    bar.style.width = `${(Math.abs(p.value) / max) * 100}%`;
    bar.style.background = c[p.key] || c.text2;
    track.append(bar);
    row.append(lab, track);
    list.append(row);
  }
  wrap.append(list);
  return wrap;
}

// ---------------------------------------------------------------------------
// Plot views: Water levels (with the covariate below) and Covariates (the covariate alone)
// ---------------------------------------------------------------------------

function renderPlotView(main, key) {
  let wrap = main.querySelector(`.old-plotview[data-k="${key}"]`);
  if (!wrap) {
    wrap = el('div', 'old-view old-plotview');
    wrap.dataset.k = key;
    const node = el('div', 'old-plot');
    const vals = el('div', 'old-vals');
    wrap.append(node, vals);
    main.replaceChildren(wrap);
    delete sp[key];
  }
  renderValues(key);
  drawPlot(wrap.querySelector('.old-plot'), key, wrap);
}

function slideFor(node, key) {
  if (sp[key] && sp[key].node === node) return sp[key];
  const p = createSlidePlot(node, {
    width: () => 1.25 * DAY,
    toX: (t) => wallString(t, tz()),
    fromAxis: H.fromAxis,
    limits: H.limits,
    loaded: () => {
      const D = H.data();
      return D ? [D.t0, D.live ? D.t1 : D.obsEnd] : [NaN, NaN];
    },
    onNeed: H.loadMore,
    onMove: (t) => {
      H.setCentre(t);
      renderBar();
      renderValues(key);
    },
    markers: (t) => markers(key, t),
    stopText: (s) => `${s.label} · ${oldShort(s.t, tz())}`,
    endText: () => 'Limit of data',
  });
  p.node = node;
  sp[key] = p;
  return p;
}

function markers(key, t) {
  const r = H.readout(t);
  const k = cov();
  const v = H.covAt(k, t).v * (covDef(k).scale || 1);
  const cm = { yaxis: key === 'plot' ? 'y2' : 'y', v, color: H.covColor(k) };
  return key === 'plot' ? [{ yaxis: 'y', v: r ? r.level : NaN, color: themeColors().obs }, cm] : [cm];
}

function drawPlot(node, key, wrap) {
  const D = H.data();
  if (!window.Plotly || !D) return;
  const p = slideFor(node, key);
  p.center = T();
  const c = themeColors();
  const k = cov();
  const cd = covDef(k);
  const sc = cd.scale || 1;
  const t0 = D.t0;
  const t1 = D.live ? Math.max(D.t1, D.fc && D.fc.length ? D.fc.t[D.fc.length - 1] : 0) : D.t1;
  const line = (xy, color, o = {}) => ({ type: 'scatter', mode: 'lines', x: xy.x, y: xy.y, line: { color, width: o.width || 3.5, dash: o.dash || 'solid', shape: o.shape || 'linear' }, yaxis: o.yaxis || 'y', hoverinfo: 'none', showlegend: false, connectgaps: false });
  const tr = [];
  const cs = H.covSeries(k);
  const cy = key === 'plot' ? 'y2' : 'y';
  if (key === 'plot') {
    tr.push(line(H.xyOf(D.tide, tz(), t0, t1), c.pred, { width: 2.5 }));
    tr.push(line(H.xyOf(D.obs, tz(), t0, t1), c.obs, { width: 4 }));
    if (D.live && D.fc) tr.push(line(H.xyOf(D.fc, tz(), t0, t1), c.obs, { dash: 'dash' }));
  }
  const gap = k === 'outflow' ? 3 * DAY : 2 * 3600e3;
  tr.push(line(H.xyOf(cs.obs, tz(), t0, t1, (v) => v * sc, gap), H.covColor(k), { yaxis: cy, shape: cs.step ? 'hv' : 'linear' }));
  if (cs.fc) tr.push(line(H.xyOf(cs.fc, tz(), t0, t1, (v) => v * sc, gap), H.covColor(k), { yaxis: cy, dash: 'dash', shape: cs.step ? 'hv' : 'linear' }));
  const big = { size: 20, color: c.text };
  const vals = wrap.querySelector('.old-vals');
  const height = Math.max(200, wrap.clientHeight - (vals ? vals.offsetHeight : 0) - 12);
  const shapes = [];
  if (D.live && Number.isFinite(D.lastObs)) shapes.push({ type: 'rect', xref: 'x', yref: 'paper', x0: wallString(D.lastObs, tz()), x1: wallString(t1, tz()), y0: 0, y1: 1, fillcolor: c.future, line: { width: 0 }, layer: 'below' });
  const layout = {
    height,
    width: wrap.clientWidth,
    margin: { l: 62, r: 10, t: 6, b: 40 },
    paper_bgcolor: c.surface,
    plot_bgcolor: c.surface,
    font: { family: c.font, color: c.text, size: 20 },
    showlegend: false,
    hovermode: false,
    dragmode: false,
    xaxis: { type: 'date', range: p.xRange(), ...H.hourTicks(t0, t1, tz(), 12), tickfont: big, gridcolor: c.grid, linecolor: c.axis, fixedrange: true, anchor: key === 'plot' ? 'y2' : 'y' },
    yaxis: { domain: key === 'plot' ? [0.4, 1] : [0, 1], gridcolor: c.grid, zeroline: false, fixedrange: true, nticks: 4, tickformat: key === 'plot' || k === 'coastal' ? '.1f' : '', tickfont: { size: 20, color: key === 'plot' ? c.obs : H.covColor(k) } },
    shapes,
  };
  if (key === 'plot') layout.yaxis2 = { domain: [0, 0.3], gridcolor: c.grid, zeroline: false, fixedrange: true, nticks: 3, tickformat: k === 'coastal' ? '.1f' : '', tickfont: { size: 20, color: H.covColor(k) } };
  window.Plotly.react(node, tr, layout, plotlyConfig({ responsive: true, displaylogo: false, displayModeBar: false, scrollZoom: false, doubleClick: false }));
  p.afterDraw();
}

/** The value boxes under a plot; a tap shows the value in the largest type. */
function renderValues(key) {
  const box = root.querySelector(`.old-plotview[data-k="${key}"] .old-vals`);
  if (!box) return;
  const t = T();
  const r = H.readout(t) || {};
  const k = cov();
  const ca = H.covAt(k, t);
  const cv = Number.isFinite(ca.v) ? ca.v.toFixed(covDef(k).decimals) : 'N/A';
  const items = key === 'plot'
    ? [
        { word: OLD_WORD.level, v: oldNum(r.level), unit: 'ft', color: themeColors().obs },
        { word: OLD_WORD.anomaly, v: oldSigned(r.anomaly), unit: 'ft', color: themeColors().anomaly },
        { word: OLD_WORD[k], v: cv, unit: covUnit(k), color: H.covColor(k) },
      ]
    : [{ word: OLD_WORD[k], v: cv, unit: covUnit(k), color: H.covColor(k) }];
  box.replaceChildren(
    ...items.map((it) => {
      const b = btn('old-val', null, () => popValue(it));
      b.style.setProperty('--c', it.color);
      b.append(el('span', 'old-val-k', it.word), el('b', '', it.v), el('span', 'old-val-u', it.v === 'N/A' ? '' : it.unit));
      return b;
    }),
  );
}

function popValue(it) {
  const pop = el('button', 'old-pop');
  pop.type = 'button';
  pop.style.setProperty('--c', it.color);
  pop.append(el('span', 'old-pop-k', it.word), el('b', 'old-pop-v', it.v), el('span', 'old-pop-u', it.v === 'N/A' ? '' : it.unit));
  pop.addEventListener('click', () => pop.remove());
  root.append(pop);
  pop.focus();
}

// ---------------------------------------------------------------------------
// The pinch prompt on the Home tab (phones)
// ---------------------------------------------------------------------------

let prompt = null;
function promptOff() {
  try {
    return sessionStorage.getItem(NO_PROMPT) === '1';
  } catch {
    return false;
  }
}
function showPrompt() {
  if (open || promptOff() || window.innerWidth > 700) return;
  const home = document.getElementById('page-home');
  if (!home || home.hidden) return;
  if (!prompt) {
    prompt = el('div', 'old-prompt');
    prompt.setAttribute('role', 'dialog');
    prompt.setAttribute('aria-label', 'Larger view');
    const b = btn('home-btn home-old old-prompt-btn', null, openOldMode);
    b.innerHTML = document.getElementById('home-old').innerHTML;
    const no = btn('old-prompt-no', 'No thanks', () => {
      try {
        sessionStorage.setItem(NO_PROMPT, '1');
      } catch {}
      hidePrompt();
    });
    prompt.append(el('p', '', 'Are you having trouble reading this? Click here:'), b, no);
    document.body.append(prompt);
  }
  prompt.hidden = false;
}
function hidePrompt() {
  if (prompt) prompt.hidden = true;
}

function watchPinch() {
  const home = document.getElementById('page-home');
  if (!home) return;
  home.addEventListener('touchstart', (e) => {
    if (e.touches.length >= 2) showPrompt();
  }, { passive: true });
  document.addEventListener('gesturestart', () => showPrompt());
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', () => {
      if (window.visualViewport.scale > 1.05) showPrompt();
    });
  }
}

window.openOldMode = openOldMode;
watchPinch();
if (isFocusHash()) openOldMode();
window.addEventListener('hashchange', () => {
  if (isFocusHash() && !open) openOldMode();
});
