// Comparison point window: choose the moment the time of interest is compared with, by date
// and time, by moving to a predicted high or low, in steps, by a number of hours, or as the
// tide-phase match, with a preview of the predicted tide around the chosen point.

import { HOUR, MINUTE, DAY, fmtDateTime, fmtTime, fmtInterval, fmtSignedHM, toInputValue, parseWallString, wallString } from './time.js';
import { EVENT_TYPES, EVENT_NAMES, MIN_LAG, MAX_LAG, clampComparison, createCycleMapper, findEvent, interp, phaseAt, sliceSeries } from './tides.js';
import { themeColors } from './plot.js';
import { phasePhrase } from './statement.js';
import { loadPredicted } from './data/load.js';

const $ = (id) => document.getElementById(id);
/** The preview shows this long either side of the comparison point. */
const PREVIEW_HALF = 15 * HOUR;
/** Predicted highs and lows needed either side of the point, for the tide list and the cycle steps. */
const NEED = 31 * HOUR;
/** Predictions loaded either side of the point when it moves outside the loaded period. */
const LOAD_HALF = 3 * DAY;

let ctx = null; // from the app, when the window opens
let draft = null; // { C, auto }
let data = null; // predictions around the point: { from, to, curve, events }
let loadToken = 0;
let draftMessage = '';
let loadMessage = '';
let previewWired = false;

function option(value, label) {
  const o = document.createElement('option');
  o.value = value;
  o.textContent = label;
  return o;
}

/** Fill an element from parts: strings, or { b } for bold text. */
function fill(el, parts) {
  el.replaceChildren();
  for (const p of parts) {
    if (p == null || p === '') continue;
    if (typeof p === 'string') el.append(document.createTextNode(p));
    else {
      const b = document.createElement('b');
      b.textContent = p.b;
      el.append(b);
    }
  }
}

const hoursText = (ms) => String(Math.round((ms / HOUR) * 100) / 100);
const curveRange = (s) => (s && s.length ? { from: s.t[0], to: s.t[s.length - 1] } : { from: Infinity, to: -Infinity });

/** The tide-phase match for the time of interest: the point the app uses by default. */
function autoPoint() {
  return createCycleMapper({ events: ctx.events }).back(ctx.T);
}

/** "Predicted 3.21 ft, falling, 56% of the way from the LHW (4:17 AM) to the HLW (8:40 AM)." */
function tideAt(t, curve, events) {
  const v = interp(curve, t, 30 * MINUTE);
  const p = phaseAt(events, t);
  const parts = [];
  if (Number.isFinite(v)) parts.push(`Predicted ${(v + ctx.offset).toFixed(2)} ft`);
  if (p) parts.push(p.fraction < 0.005 ? phasePhrase(p, ctx.tz, ctx.T) : `${p.from.kind === 'H' ? 'falling' : 'rising'}, ${phasePhrase(p, ctx.tz, ctx.T)}`);
  return parts.length ? parts.join(', ') + '.' : '';
}

/** True when C sits at about the same point in the tide as T (same pair of tides, similar fraction). */
function samePhase() {
  const a = phaseAt(ctx.events, ctx.T);
  const b = phaseAt(data.events, draft.C);
  return !!(a && b && a.from.type === b.from.type && a.to.type === b.to.type && Math.abs(a.fraction - b.fraction) < 0.03);
}

function setDraft(C, { auto = false } = {}) {
  if (!ctx || !Number.isFinite(C)) return;
  const r = clampComparison(ctx.T, auto ? C : Math.round(C / MINUTE) * MINUTE);
  draft = { C: r.C, auto: auto && !r.message };
  draftMessage = r.message;
  renderDraft();
  ensureData();
}

/** Load predictions around the point when it has moved outside the loaded period. */
async function ensureData() {
  const C = draft.C;
  if (data && C - NEED >= data.from && C + NEED <= data.to) return;
  const token = ++loadToken;
  loadMessage = 'Loading predictions for this period…';
  renderMessage();
  let p;
  try {
    p = await loadPredicted(ctx.site, C - LOAD_HALF, C + LOAD_HALF);
  } catch (e) {
    p = { curve: null, events: [], error: e };
  }
  if (token !== loadToken || !$('cmp-dialog').open) return;
  if (p.curve && p.curve.length) {
    data = { ...curveRange(p.curve), curve: p.curve, events: p.events };
    loadMessage = '';
  } else {
    loadMessage = `Predictions for this period could not be loaded${p.error ? ': ' + p.error.message : ''}.`;
  }
  renderDraft();
}

function renderMessage() {
  $('cmp-message').textContent = [draftMessage, loadMessage].filter(Boolean).join(' ');
}

function renderDraft() {
  const { T, tz } = ctx;
  const C = draft.C;
  const lag = T - C;
  $('cmp-input').value = toInputValue(C, tz);
  $('cmp-lag').value = hoursText(lag);
  fill($('cmp-toi-line'), ['Time of interest: ', { b: fmtDateTime(T, tz) }, ctx.isLatest ? ' (latest reading)' : '', '. ', tideAt(T, ctx.curve, ctx.events)]);
  fill($('cmp-point-line'), [
    'Comparison point: ',
    { b: fmtDateTime(C, tz) },
    ', ',
    { b: fmtInterval(lag) },
    ' before the time of interest. ',
    tideAt(C, data.curve, data.events),
    samePhase() ? ' This is the same point in the tide as the time of interest.' : '',
  ]);
  $('cmp-mode-line').textContent = draft.auto
    ? 'Tide-phase match: the comparison point follows the time of interest, at the same point in the tide one tidal day earlier.'
    : `Your choice: after Apply, the comparison point stays ${fmtInterval(lag)} before the time of interest, also when the time of interest moves (for example when a new reading arrives).`;
  $('cmp-auto').setAttribute('aria-pressed', String(draft.auto));
  renderMessage();
  updateShiftOptions();
  drawPreview();
}

function updateShiftOptions() {
  const dir = $('cmp-shift-dir').value;
  const sel = $('cmp-shift-type');
  for (const o of sel.options) {
    const e = findEvent(data.events, o.value, draft.C, dir);
    const lagE = e ? ctx.T - e.t : NaN;
    const ok = !!e && lagE >= MIN_LAG && lagE <= MAX_LAG;
    o.textContent = e ? `${o.value} (${fmtSignedHM(e.t - draft.C)})` : `${o.value} (—)`;
    o.disabled = !ok;
    o.title = !e
      ? 'Not in the loaded predictions'
      : `${EVENT_NAMES[o.value]} at ${fmtDateTime(e.t, ctx.tz)}` +
        (ok ? '' : lagE < MIN_LAG ? ', less than 1 hour before the time of interest' : ', more than 7 days before the time of interest');
  }
  const cur = sel.selectedOptions[0];
  $('cmp-shift').title = cur && !cur.disabled ? `Move the comparison point to the ${dir} ${cur.title}` : '';
}

function drawPreview() {
  const el = $('cmp-preview');
  if (!window.Plotly) {
    el.textContent = 'The plotting library is not loaded, so there is no preview. The lines below describe the tide at both moments.';
    return;
  }
  if (!previewWired) el.replaceChildren(); // drop the text left when Plotly was missing
  const c = themeColors();
  const tz = ctx.tz;
  const xs = (t) => wallString(t, tz);
  const C = draft.C;
  const lag = ctx.T - C;
  const off = ctx.offset;
  const x0 = C - PREVIEW_HALF;
  const x1 = C + PREVIEW_HALF;
  const pad = 30 * MINUTE;
  const here = sliceSeries(data.curve, x0 - pad, x1 + pad);
  const there = sliceSeries(ctx.curve, x0 + lag - pad, x1 + lag + pad);
  const ev = data.events.filter((e) => e.t >= x0 && e.t <= x1);
  const vC = interp(data.curve, C, 30 * MINUTE) + off;
  const vT = interp(ctx.curve, ctx.T, 30 * MINUTE) + off;
  const shifted = el.clientWidth < 520 ? `Time of interest’s tide (−${fmtInterval(lag)})` : `Tide around the time of interest, moved back ${fmtInterval(lag)}`;

  const traces = [
    {
      type: 'scatter',
      mode: 'lines',
      uid: 'cmp-pred',
      name: 'Predicted tide',
      x: Array.from(here.t, xs),
      y: Array.from(here.v, (v) => v + off),
      line: { color: c.pred, width: 2 },
      hovertemplate: '%{y:.2f} ft<extra>Predicted</extra>',
    },
    {
      type: 'scatter',
      mode: 'lines',
      uid: 'cmp-toi',
      name: shifted,
      x: Array.from(there.t, (t) => xs(t - lag)),
      y: Array.from(there.v, (v) => v + off),
      customdata: Array.from(there.t, (t) => fmtDateTime(t, tz)),
      line: { color: c.pred, width: 1.6, dash: 'dash' },
      hovertemplate: '%{y:.2f} ft at %{customdata}<extra>Time of interest side</extra>',
    },
    {
      type: 'scatter',
      mode: 'markers+text',
      uid: 'cmp-events',
      name: 'High and low tides',
      showlegend: false,
      x: ev.map((e) => xs(e.t)),
      y: ev.map((e) => e.v + off),
      text: ev.map((e) => `${e.type} ${fmtTime(e.t, tz)}`),
      // Labels near the edges point inward, so they are not cut off.
      textposition: ev.map((e) => {
        const f = (e.t - x0) / (x1 - x0);
        return `${e.kind === 'H' ? 'top' : 'bottom'} ${f > 0.92 ? 'left' : f < 0.08 ? 'right' : 'center'}`;
      }),
      textfont: { color: c.text2, size: 10 },
      customdata: ev.map((e) => EVENT_NAMES[e.type]),
      marker: { color: c.pred, size: 8, line: { color: c.surface, width: 2 } },
      hovertemplate: '%{customdata}: %{y:.2f} ft<extra></extra>',
      cliponaxis: false,
    },
    {
      type: 'scatter',
      mode: 'markers',
      uid: 'cmp-toi-point',
      name: 'Time of interest, moved back',
      showlegend: false,
      x: [xs(C)],
      y: [vT],
      marker: { symbol: 'circle-open', size: 12, color: c.pred, line: { width: 2 } },
      hovertemplate: `Time of interest (${fmtDateTime(ctx.T, tz)}): %{y:.2f} ft<extra></extra>`,
    },
    {
      type: 'scatter',
      mode: 'markers',
      uid: 'cmp-point',
      name: 'Comparison point',
      showlegend: false,
      x: [xs(C)],
      y: [vC],
      marker: { symbol: 'diamond', size: 12, color: c.text, line: { color: c.surface, width: 2 } },
      hovertemplate: 'Comparison point: %{y:.2f} ft<extra></extra>',
    },
  ];

  // Room above and below the curves for the high and low labels.
  const ys = [...traces[0].y, ...traces[1].y].filter(Number.isFinite);
  let range;
  if (ys.length) {
    const lo = Math.min(...ys);
    const hi = Math.max(...ys);
    const span = Math.max(hi - lo, 0.5);
    range = [lo - 0.22 * span, hi + 0.22 * span];
  }

  const vline = (t, color, width, dash) => ({ type: 'line', xref: 'x', yref: 'paper', x0: xs(t), x1: xs(t), y0: 0, y1: 1, line: { color, width, dash } });
  const shapes = [vline(C, c.text, 1.5, 'solid')];
  const annotations = [
    { xref: 'x', yref: 'paper', x: xs(C), y: 1, yanchor: 'bottom', text: `<b>Comparison point</b> · ${fmtTime(C, tz)}`, showarrow: false, font: { size: 11, color: c.text } },
  ];
  if (ctx.T <= x1) {
    shapes.push(vline(ctx.T, c.text, 1.2, 'dot'));
    annotations.push({ xref: 'x', yref: 'paper', x: xs(ctx.T), y: 1, yanchor: 'top', xanchor: 'left', text: 'Time of interest', showarrow: false, bgcolor: c.surface, font: { size: 10, color: c.text2 } });
  }
  const a = autoPoint();
  if (Number.isFinite(a) && a >= x0 && a <= x1 && Math.abs(a - C) > 3 * MINUTE) {
    shapes.push(vline(a, c.text2, 1, 'dot'));
    annotations.push({ xref: 'x', yref: 'paper', x: xs(a), y: 0, yanchor: 'bottom', xanchor: a < C ? 'right' : 'left', text: 'Tide-phase match', showarrow: false, bgcolor: c.surface, font: { size: 10, color: c.text2 } });
  }

  const axis = { gridcolor: c.grid, linecolor: c.axis, tickfont: { color: c.text2, size: 11 }, fixedrange: true };
  const layout = {
    height: 270,
    margin: { l: 56, r: 14, t: 24, b: 12 },
    paper_bgcolor: c.surface,
    plot_bgcolor: c.surface,
    font: { family: c.font, color: c.text2, size: 12 },
    hovermode: 'x unified',
    hoverlabel: { bgcolor: c.surface, bordercolor: c.axis, font: { color: c.text, size: 12 } },
    dragmode: false,
    showlegend: true,
    legend: { orientation: 'h', x: 0, xanchor: 'left', y: -0.16, yanchor: 'top', font: { size: 11, color: c.text2 } },
    xaxis: {
      ...axis,
      type: 'date',
      automargin: true,
      range: [xs(x0), xs(x1)],
      hoverformat: '%a %b %-d, %-I:%M %p',
      tickformatstops: [
        { dtickrange: [null, 4 * HOUR], value: '%-I:%M %p\n%a %b %-d' },
        { dtickrange: [4 * HOUR, null], value: '%-I %p\n%a %b %-d' },
      ],
    },
    yaxis: { ...axis, zeroline: false, automargin: true, range, title: { text: ctx.axisTitle, font: { color: c.text2, size: 11 } } },
    shapes,
    annotations,
  };
  window.Plotly.react(el, traces, layout, { displayModeBar: false, responsive: true, scrollZoom: false, doubleClick: false });
  el.setAttribute(
    'aria-label',
    `Predicted tide from ${fmtDateTime(x0, tz)} to ${fmtDateTime(x1, tz)}, with the comparison point at ${fmtDateTime(C, tz)} and the tide around the time of interest moved back ${fmtInterval(lag)} for comparison.`,
  );
  if (!previewWired) {
    previewWired = true;
    // Clicking the preview moves the comparison point to the time clicked.
    el.on('plotly_click', (evt) => {
      const pts = (evt && evt.points) || [];
      const pt = pts.find((p) => p.data && p.data.uid === 'cmp-pred') || pts[0];
      if (!pt) return;
      setDraft(parseWallString(String(pt.x).replace('T', ' ').slice(0, 19), ctx.tz));
    });
  }
}

/**
 * Open the window.
 * @param {object} context
 * @param {object} context.site current site
 * @param {number} context.T time of interest
 * @param {number} context.C current comparison point
 * @param {boolean} context.auto whether the current point is the tide-phase match
 * @param {boolean} context.isLatest whether T follows the latest reading
 * @param {string} context.tz display time zone
 * @param {number} context.offset alignment added to the published predictions (ft)
 * @param {string} context.axisTitle y-axis title for the preview
 * @param {object} context.curve predicted curve around T (as published)
 * @param {Array} context.events classified predicted highs and lows around T
 */
export function openCompareDialog(context) {
  ctx = context;
  data = { ...curveRange(ctx.curve), curve: ctx.curve, events: ctx.events };
  draft = { C: ctx.C, auto: ctx.auto };
  draftMessage = '';
  loadMessage = '';
  const dlg = $('cmp-dialog');
  dlg.returnValue = '';
  dlg.showModal();
  renderDraft();
  ensureData();
}

/** @param {{ onApply: (lag: number) => void }} o lag is NaN for the tide-phase match */
export function wireCompareDialog({ onApply }) {
  const dlg = $('cmp-dialog');
  const sel = $('cmp-shift-type');
  for (const t of EVENT_TYPES) sel.append(option(t, t));
  $('cmp-shift-dir').addEventListener('change', updateShiftOptions);
  sel.addEventListener('change', updateShiftOptions);
  $('cmp-shift').addEventListener('click', () => {
    const type = sel.value;
    const dir = $('cmp-shift-dir').value;
    const e = findEvent(data.events, type, draft.C, dir);
    if (e) setDraft(e.t);
    else {
      draftMessage = `There is no ${dir} ${type} in the loaded predictions.`;
      renderMessage();
    }
  });
  for (const b of dlg.querySelectorAll('[data-cmp-step]')) {
    b.addEventListener('click', () => {
      const s = b.dataset.cmpStep;
      if (s === '-cycle' || s === 'cycle') {
        const pm = createCycleMapper({ events: data.events });
        setDraft(s === '-cycle' ? pm.back(draft.C) : pm.forward(draft.C));
      } else setDraft(draft.C + Number(s) * MINUTE);
    });
  }
  const moveBy = (sign) => {
    const h = parseFloat($('cmp-hours').value);
    if (!(h > 0)) {
      draftMessage = 'Enter the number of hours to move by, such as 1.5.';
      renderMessage();
      return;
    }
    setDraft(draft.C + sign * h * HOUR);
  };
  $('cmp-earlier').addEventListener('click', () => moveBy(-1));
  $('cmp-later').addEventListener('click', () => moveBy(1));
  $('cmp-lag').addEventListener('change', (e) => {
    const h = parseFloat(e.target.value);
    if (Number.isFinite(h)) setDraft(ctx.T - h * HOUR);
    else renderDraft();
  });
  $('cmp-input').addEventListener('change', (e) => {
    const t = parseWallString(e.target.value, ctx.tz);
    if (Number.isFinite(t)) setDraft(t);
  });
  $('cmp-auto').addEventListener('click', () => setDraft(autoPoint(), { auto: true }));
  // Enter in a field applies that field (the form's first button is Cancel).
  $('cmp-form').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    e.target.dispatchEvent(new Event('change', { bubbles: true }));
  });
  dlg.addEventListener('close', () => {
    loadToken++;
    if (dlg.returnValue === 'apply' && draft && ctx) onApply(draft.auto ? NaN : ctx.T - draft.C);
  });
}
