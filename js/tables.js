// Result tables. Built with DOM APIs and textContent (no HTML string injection).

import { fmtDateTime, fmtTime, fmtDate, fmtInterval, MINUTE } from './time.js';
import { signed, momentLabel, cycleLabel } from './analysis.js';
import { EVENT_NAMES } from './tides.js';
import { compass } from './statement.js';
import { COVARIATE_GROUPS } from './config.js';

const f2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '—');
const s2 = (v) => (Number.isFinite(v) ? signed(v) : '—');

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/**
 * @param {{columns: {label:string, num?:boolean, title?:string}[], rows: any[][], empty?: string, cls?: string}} spec
 * Cells: string | { text, sub, title, cls }. cls 'compact' sizes the table to its content.
 */
function buildTable({ columns, rows, empty = 'No data', cls = '' }) {
  const wrap = el('div', 'table-wrap');
  const table = el('table', `data-table${cls ? ' ' + cls : ''}`);
  const thead = el('thead');
  const hr = el('tr');
  for (const col of columns) {
    const th = el('th', [col.num ? 'num' : '', col.nowrap ? 'nowrap' : ''].join(' ').trim(), col.label);
    th.scope = 'col';
    if (col.title) th.title = col.title;
    hr.append(th);
  }
  thead.append(hr);
  const tbody = el('tbody');
  if (!rows.length) {
    const tr = el('tr');
    const td = el('td', 'empty', empty);
    td.colSpan = columns.length;
    tr.append(td);
    tbody.append(tr);
  }
  for (const row of rows) {
    const tr = el('tr');
    if (row.cls) tr.className = row.cls;
    row.forEach((cell, i) => {
      const col = columns[i] || {};
      const td = el(i === 0 ? 'th' : 'td', [col.num ? 'num' : '', col.nowrap ? 'nowrap' : ''].join(' ').trim());
      if (i === 0) td.scope = 'row';
      else td.dataset.label = col.label || ''; // phone: rows become labelled cards (css/app.css)
      if (cell && typeof cell === 'object') {
        td.append(document.createTextNode(cell.text ?? ''));
        if (cell.flag) {
          const f = el('span', 'flag', cell.flag);
          f.title = cell.flagTitle || '';
          td.append(f);
        }
        if (cell.sub) td.append(el('span', 'sub', cell.sub));
        if (cell.title) td.title = cell.title;
        if (cell.cls) td.classList.add(cell.cls);
      } else td.textContent = cell ?? '';
      tr.append(td);
    });
    tbody.append(tr);
  }
  table.append(thead, tbody);
  wrap.append(table);
  return wrap;
}

const EDGE = { flag: '*', flagTitle: 'At the cycle boundary: the true extreme may lie just outside this cycle.' };
const val = (x, sub) => (x ? { text: f2(x.v), sub, ...(x.edge ? EDGE : {}) } : { text: '—' });

/** Observed vs predicted at the time of interest, the comparison point and the same moment in earlier cycles. */
export function momentsTable(m, view, tz) {
  const rows = m.moments.map((x, i) => {
    const name = momentLabel(m, i);
    const time = fmtDateTime(x.t, tz);
    const len = { text: fmtInterval(m.durations[i]), title: 'Interval from the moment below (the length of the tidal cycle ending here)' };
    if (view === 'abs') return [name, time, f2(x.obs), f2(x.pred), len];
    if (view === 'diff') return [name, time, s2(x.resid), len];
    return [name, time, s2(x.dObs), s2(x.dPred), s2(x.dNonTidal), len];
  });
  if (view === 'abs' && m.moments.length > 1) {
    const a = m.moments[0];
    const r = ['Change since the comparison point', '', s2(a.dObs), s2(a.dPred), ''];
    r.cls = 'total';
    rows.push(r);
  }
  const u = m.units;
  const columns = {
    abs: [{ label: 'Moment' }, { label: 'Time', nowrap: true }, { label: `Observed (${u})`, num: true }, { label: `Tide only (${u})`, num: true }, { label: 'Cycle length', num: true }],
    diff: [{ label: 'Moment' }, { label: 'Time', nowrap: true }, { label: `ΔH: observed − tide only (${u})`, num: true }, { label: 'Cycle length', num: true }],
    change: [
      { label: 'Moment' },
      { label: 'Time', nowrap: true },
      { label: `Observed change (${u})`, num: true, title: 'Change from the moment below (for the time of interest: from the comparison point)' },
      { label: `tide-only change (${u})`, num: true },
      { label: `ΔH Δt (${u})`, num: true, title: 'Change in anomaly: observed change minus tide-only change' },
      { label: 'Cycle length', num: true },
    ],
  }[view];
  return buildTable({ columns, rows });
}

/** Min / max of each tidal cycle. */
export function cycleTable(m, view, tz) {
  const t = (x) => (x ? fmtDateTime(x.t, tz) : '');
  const rows = m.cycleSummary.map((c) => {
    const name = cycleLabel(m, c.i);
    const spanCell = { text: `${fmtDateTime(c.start, tz)} → ${fmtTime(c.end, tz)}`, sub: fmtInterval(c.duration) };
    if (view === 'abs') {
      return [name, spanCell, val(c.obsMax, t(c.obsMax)), val(c.obsMin, t(c.obsMin)), f2(c.obsRange), val(c.predMax, t(c.predMax)), val(c.predMin, t(c.predMin)), f2(c.predRange)];
    }
    if (view === 'diff') {
      const hi = c.obsMax && c.predMax ? c.obsMax.v - c.predMax.v : NaN;
      const lo = c.obsMin && c.predMin ? c.obsMin.v - c.predMin.v : NaN;
      return [name, spanCell, s2(hi), s2(lo), s2(c.residMean), s2(c.residMax), s2(c.residMin)];
    }
    return [name, spanCell, s2(c.dObsMax), s2(c.dObsMin), s2(c.dPredMax), s2(c.dPredMin)];
  });
  const u = m.units;
  const columns = {
    abs: [
      { label: 'Cycle' },
      { label: 'Span', nowrap: true },
      { label: `Observed high (${u})`, num: true },
      { label: `Observed low (${u})`, num: true },
      { label: 'Range', num: true },
      { label: `Tide-only high (${u})`, num: true },
      { label: `Tide-only low (${u})`, num: true },
      { label: 'Range', num: true },
    ],
    diff: [
      { label: 'Cycle' },
      { label: 'Span', nowrap: true },
      { label: 'High: obs − pred', num: true },
      { label: 'Low: obs − pred', num: true },
      { label: 'Mean obs − pred', num: true },
      { label: 'Max obs − pred', num: true },
      { label: 'Min obs − pred', num: true },
    ],
    change: [
      { label: 'Cycle' },
      { label: 'Span', nowrap: true },
      { label: 'Observed high change', num: true, title: 'Versus the cycle before' },
      { label: 'Observed low change', num: true },
      { label: 'Tide-only high change', num: true },
      { label: 'Tide-only low change', num: true },
    ],
  }[view];
  return buildTable({ columns, rows, empty: 'Widen the plot range to summarise cycles.' });
}

/** Column header for a covariate in the high/low table. */
function covHeader(c) {
  const g = COVARIATE_GROUPS.find((x) => x.key === c.key);
  return `${c.def.short || (g && g.short) || c.def.label} (${c.def.units})`;
}

/** Non-tidal (observed minus tide) time of a tide, in signed minutes: "+13", "−5", "0". */
const minutesLate = (ms) => signed(Math.round(ms / MINUTE), 0);

/** A covariate at time t (with wind direction), or its change from time t0 to t. */
function covCell(c, t, t0) {
  const dec = c.def.decimals ?? 1;
  const v = c.valueAt ? c.valueAt(t) : NaN;
  if (t0 != null) {
    const d = v - (c.valueAt ? c.valueAt(t0) : NaN);
    return Number.isFinite(d) ? signed(d, dec) : '—';
  }
  if (!Number.isFinite(v)) return '—';
  if (c.key === 'wind') {
    const dir = c.dirAt ? compass(c.dirAt(t)) : '';
    return `${Math.round(v)}${dir ? ' ' + dir : ''}`;
  }
  return v.toFixed(dec);
}

/**
 * Predicted high/low tides in the window, matched with the observed extremes, with the
 * selected covariates at the tide time of each tide.
 */
export function eventsTable(m, view, tz) {
  const covs = m.covariates;
  const rows = m.tideEvents.map((e) => {
    const name = { text: e.type, title: EVENT_NAMES[e.type] };
    const when = { text: fmtTime(e.t, tz), sub: fmtDate(e.t, tz) };
    const pending = e.pending ? 'not yet observed' : e.gap ? { text: 'gap in record', title: 'The observed record has a gap near this tide, so its peak may be missing' } : '—';
    let base;
    if (view === 'abs') {
      base = [
        name,
        when,
        f2(e.v),
        e.obs ? { text: fmtTime(e.obs.t, tz), sub: fmtDate(e.obs.t, tz) } : pending,
        e.obs ? f2(e.obs.v) : '—',
        e.obs ? s2(e.dv) : '—',
        e.obs ? minutesLate(e.dt) : '—',
      ];
    } else if (view === 'diff') {
      base = [name, when, e.obs ? s2(e.dv) : pending, e.obs ? `${minutesLate(e.dt)} min` : '—'];
    } else {
      base = [name, when, s2(e.dObsPrev), s2(e.dPredPrev)];
    }
    const prevT = e.prevPredicted ? e.prevPredicted.t : NaN;
    return base.concat(covs.map((c) => (view === 'change' ? (Number.isFinite(prevT) ? covCell(c, e.t, prevT) : '—') : covCell(c, e.t))));
  });
  const u = m.units;
  const columns = {
    abs: [
      { label: 'Tide' },
      { label: 'Tide time' },
      { label: `Tide only (${u})`, num: true },
      { label: 'Observed time' },
      { label: `Observed (${u})`, num: true },
      { label: `Non-tidal (${u})`, num: true, title: 'Non-tidal height (observed minus tide) of the tide' },
      { label: 'Non-tidal (min)', num: true, title: 'Observed minus tide-only time of the tide: positive when the observed high tide came later than expected' },
    ],
    diff: [{ label: 'Tide' }, { label: 'Tide time' }, { label: `Height: non-tidal (${u})`, num: true }, { label: 'Timing: non-tidal', num: true }],
    change: [
      { label: 'Tide' },
      { label: 'Tide time' },
      { label: `Observed change (${u})`, num: true, title: 'From the same tide one tidal day earlier (about 24 h 50 min)' },
      { label: `tide-only change (${u})`, num: true, title: 'From the same tide one tidal day earlier (about 24 h 50 min)' },
    ],
  }[view].concat(
    covs.map((c) => ({
      label: covHeader(c),
      num: true,
      title: view === 'change' ? 'Change from the same tide one tidal day earlier, at the tide times' : 'At the tide time of the tide',
    })),
  );
  return buildTable({ columns, rows, empty: 'No high or low tides in this window.', cls: 'compact' });
}

/** Covariates at the time of interest and at the comparison point. */
export function covariatesTable(m, tz) {
  const rows = m.covariates.map((c) => {
    const d = c.def;
    const dec = d.decimals ?? 1;
    const fmt = (v) => (Number.isFinite(v) ? v.toFixed(dec) : '—');
    let note = '';
    if (c.key === 'pressure' && Number.isFinite(c.ibEffect)) note = `inverse-barometer effect ≈ ${signed(c.ibEffect)} ft`;
    if (c.key === 'wind') {
      const a = Number.isFinite(c.dirAtT) ? `from ${compass(c.dirAtT)} now` : '';
      const b = Number.isFinite(c.dirAtPrev) ? `${compass(c.dirAtPrev)} at the comparison point` : '';
      note = [a, b].filter(Boolean).join(', ');
      if (Number.isFinite(c.cycleMax)) note += `${note ? '; ' : ''}max ${c.cycleMax.toFixed(0)} ${d.units} since the comparison point`;
    }
    // The anomaly: the site's own, or the alternative site's when the site has none; its row
    // explains which on hover.
    const an = c.key === 'anomaly' ? m.anomaly : null;
    if (an && an.source === 'site' && !(m.anomalyOffset && m.anomalyOffset.mode === 'datum')) note = 'relative to the plotted range (no datum conversion known)';
    if (an && an.source === 'alternative') note = `at ${an.place}: ${an.reason}`;
    if (an && an.source === 'none') note = d.alternative ? `${an.reason}, and no data at ${an.place} either` : an.reason;
    if (c.key === 'outflow') note = 'daily value (published with a lag)';
    const chg = Number.isFinite(c.change) ? signed(c.change, dec) : '—';
    const name = { text: d.label, sub: d.fallbackNote ? `${d.source} (${d.fallbackNote})` : d.source, title: an ? an.why : '' };
    return [name, `${fmt(c.atT)} ${d.units}`, `${fmt(c.atPrev)} ${d.units}`, chg, note];
  });
  const columns = [{ label: 'Covariate' }, { label: 'At time of interest', num: true }, { label: 'At comparison point', num: true }, { label: 'Change', num: true }, { label: 'Note' }];
  return buildTable({ columns, rows, empty: 'Select covariates above the figure to compare them here.' });
}
