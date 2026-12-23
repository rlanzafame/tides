// Forecasting tab, section 4: forecast quality. CNRFC's Delta Tide Forecast bulletins for a date
// range (Iowa Environmental Mesonet archive) against the observed water level at Mallard Island,
// with the mechanisms at each target time for colouring. Calculations: js/fcquality.js.

import { DAY, HOUR, MINUTE, fmtDateTime, localDateString, addDaysToDateString, zonedToEpoch, wallString } from './time.js';
import { interp, mapSeries, makeSeries } from './tides.js';
import { loadArchiveRows, mergeRows } from './data/archive.js';
import { loadObserved, loadPredicted, loadCovariate } from './data/load.js';
import { fetchText } from './data/net.js';
import { themeColors } from './plot.js';
import { plotlyConfig, enableTapInspect } from './touch.js';
import { bulletinUrl, parseBulletins, matchForecasts, groupTargets, statsByLead, stats, missEpisodes, LEAD_BINS } from './fcquality.js';

const $ = (id) => document.getElementById(id);
const PT = 'America/Los_Angeles';
const DEFAULT_DAYS = 30;
const MAX_DAYS = 120;
const BULLETIN_LEAD = 3 * DAY; // bulletins issued up to 3 days before the period still forecast inside it

let host = null;
let wired = false;
let data = null; // { rows, groups, from, to }
let target = -1; // index into data.groups
let busy = 0;

const ft = (v, d = 2) => (Number.isFinite(v) ? `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d)} ft` : '—');
const mins = (v) => (Number.isFinite(v) ? `${v >= 0 ? '+' : '−'}${Math.round(Math.abs(v))} min` : '—');

/** Mechanism shown as the points' colour: label, units, and how to get it at a target time. */
const COLOURS = {
  nontidal: { label: 'Non-tidal level', units: 'ft', fmt: (v) => ft(v) },
  outflow: { label: 'Delta outflow', units: 'cfs', fmt: (v) => `${Math.round(v).toLocaleString('en-US')} cfs` },
  pressure: { label: 'Air pressure', units: 'mb', fmt: (v) => `${v.toFixed(1)} mb` },
  wind: { label: 'Wind speed', units: '', fmt: (v) => v.toFixed(1) },
};

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

/** Called by forecastpage.js when the section is open (or opened). Loads once. */
export function showQuality(h) {
  host = h;
  wire();
  if (!data && !busy) load();
  else redrawQuality();
}

function wire() {
  if (wired) return;
  wired = true;
  const today = localDateString(Date.now(), PT);
  $('fc-q-to').value = today;
  $('fc-q-from').value = addDaysToDateString(today, -DEFAULT_DAYS);
  $('fc-q-load').addEventListener('click', () => load());
  $('fc-q-colour').addEventListener('change', () => redrawQuality());
  $('fc-q-thr').addEventListener('change', () => data && renderMisses());
  $('fc-q-target').addEventListener('change', (e) => {
    target = Number(e.target.value);
    drawHistory();
  });
}

const dayStart = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return zonedToEpoch(y, m, d, 0, 0, PT);
};

async function load() {
  const token = ++busy;
  const sum = $('fc-quality-summary');
  let from = $('fc-q-from').value;
  let to = $('fc-q-to').value;
  if (!from || !to || from > to) {
    sum.replaceChildren(el('p', 'error', 'Pick a start date before the end date.'));
    busy = 0;
    return;
  }
  if ((dayStart(to) - dayStart(from)) / DAY > MAX_DAYS) {
    from = addDaysToDateString(to, -MAX_DAYS);
    $('fc-q-from').value = from;
  }
  sum.replaceChildren(el('p', 'muted', 'Loading the bulletins and the observed water level…'));
  try {
    await host.ready;
    const site = host.sites().find((s) => s.id === 'MAL');
    if (!site) throw new Error('the Mallard Island site is missing');
    const t0 = dayStart(from);
    const t1 = Math.min(dayStart(addDaysToDateString(to, 1)), Date.now());
    const issue0 = localDateString(t0 - BULLETIN_LEAD, 'UTC');
    const issue1 = addDaysToDateString(localDateString(t1, 'UTC'), 1);
    const [text, obs, pred, covs] = await Promise.all([
      fetchText(bulletinUrl(issue0, issue1), { label: 'CNRFC Delta Tide Forecast bulletins (Iowa Environmental Mesonet)', timeoutMs: 60000 }),
      loadObservedLong(site, t0 - 3 * HOUR, t1 + 3 * HOUR),
      loadPredicted(site, t0 - 3 * HOUR, t1 + 3 * HOUR).catch(() => null),
      loadCovariates(site, t0, t1),
    ]);
    if (token !== busy) return;
    const bulletins = parseBulletins(text, 'MLIC1');
    if (!bulletins.length) throw new Error('no bulletins with Mallard Island for these dates');
    if (!obs.series.length) throw new Error(`no observed water level for these dates${obs.error ? ` (${obs.error.message})` : ''}`);
    const rows = matchForecasts(bulletins, obs.series).filter((r) => r.obsT >= t0 && r.obsT < t1);
    // The mechanisms at each observed high/low.
    const offset = site.datumOffset ? site.datumOffset.value : 0;
    const tide = pred ? mapSeries(pred.curve, (_t, v) => v + offset) : null;
    for (const r of rows) {
      r.nontidal = tide ? interp(obs.series, r.obsT, 30 * MINUTE) - interp(tide, r.obsT, 30 * MINUTE) : NaN;
      r.outflow = covs.outflow ? interp(covs.outflow, r.obsT, 2 * DAY) : NaN;
      r.pressure = covs.pressure ? interp(covs.pressure, r.obsT, 3 * HOUR) : NaN;
      r.wind = covs.wind ? interp(covs.wind, r.obsT, 3 * HOUR) : NaN;
    }
    data = { rows, groups: groupTargets(rows), bulletins: bulletins.length, from, to, windUnits: covs.windUnits };
    target = data.groups.length ? pickDefaultTarget(data.groups) : -1;
    renderQuality();
  } catch (e) {
    if (token !== busy) return;
    console.error(e);
    data = null;
    sum.replaceChildren(el('p', 'error', `Could not load the forecast quality: ${e.message}`));
  } finally {
    if (token === busy) busy = 0;
  }
}

/** Observed water level: the archive repo for anything older than ARCHIVE_BEFORE, the live
 *  source (CDEC or the Pages snapshot) for the rest. */
const ARCHIVE_BEFORE = 40 * DAY;
async function loadObservedLong(site, t0, t1) {
  const cut = Date.now() - ARCHIVE_BEFORE;
  if (t0 >= cut || !site.obs || site.obs.source === 'noaa') return loadObserved(site, t0, t1);
  const [arc, live] = await Promise.all([
    loadArchiveRows(site.obs.station, site.obs.sensor, t0, t1),
    t1 > cut ? loadObserved(site, cut, t1) : null,
  ]);
  const liveRows = live ? Array.from(live.series.t, (t, i) => [t, live.series.v[i]]) : [];
  const error = arc.failed ? { message: `${arc.failed} of ${arc.months} months of archived readings did not load` } : live && live.error;
  return { series: makeSeries(mergeRows(liveRows, arc.rows)), error };
}

/** Mechanism series for the period; a missing one just leaves its colouring empty. */
async function loadCovariates(site, t0, t1) {
  const out = {};
  const c = site.covariates || {};
  await Promise.all(
    ['outflow', 'pressure', 'wind'].map(async (k) => {
      if (!c[k]) return;
      try {
        const r = await loadCovariate(c[k], t0 - DAY, t1 + DAY);
        if (r.series && r.series.length) out[k] = r.series;
        if (k === 'wind') out.windUnits = (r.def || c[k]).units || '';
      } catch (e) {
        console.warn(k, e);
      }
    })
  );
  return out;
}

/** The latest target with the most forecasts: the one with the longest history to show. */
function pickDefaultTarget(groups) {
  let best = groups.length - 1;
  for (let i = groups.length - 1; i >= Math.max(0, groups.length - 12); i--) if (groups[i].rows.length > groups[best].rows.length) best = i;
  return best;
}

function renderQuality() {
  const tz = host.tz();
  const { rows } = data;
  const all = stats(rows);
  const hi = stats(rows.filter((r) => r.kind === 'H'));
  const lo = stats(rows.filter((r) => r.kind === 'L'));
  const p = el(
    'p',
    '',
    rows.length
      ? `${data.bulletins} bulletins, ${rows.length} forecast highs and lows matched with the observed ones (${data.groups.length} highs and lows). ` +
          `On average the forecast highs were ${ft(hi.bias)} from what happened (mean absolute error ${ft(hi.mae).replace('+', '')}), the lows ${ft(lo.bias)} (${ft(lo.mae).replace('+', '')}); ` +
          `the times were off by ${Math.round(all.dtMae)} minutes on average. The largest miss was ${ft(all.worst.err)} (${all.worst.kind === 'H' ? 'high' : 'low'} of ${fmtDateTime(all.worst.obsT, tz)}, forecast ${Math.round(all.worst.lead)} h ahead). Positive: forecast too high or too late.`
      : 'No forecast highs or lows could be matched with the observed water level for these dates.'
  );
  $('fc-quality-summary').replaceChildren(p);
  renderMisses();
  // Bins table.
  const cols = ['Lead time', 'Highs', 'Bias', 'Mean abs. error', 'Max error', 'Timing bias', 'Lows', 'Bias', 'Mean abs. error', 'Max error', 'Timing bias'];
  const t = el('table', 'data-table compact');
  const hr = el('tr');
  cols.forEach((c, i) => {
    const th = el('th', i ? 'num' : '', c);
    th.scope = 'col';
    hr.append(th);
  });
  const thead = el('thead');
  thead.append(hr);
  const tbody = el('tbody');
  for (const b of statsByLead(rows, LEAD_BINS)) {
    const tr = el('tr');
    const th = el('th', '', `${b.bin[0]}–${b.bin[1]} h`);
    th.scope = 'row';
    tr.append(th);
    for (const [k, s] of [['Highs', b.H], ['Lows', b.L]]) {
      for (const [i, v] of [String(s.n), ft(s.bias), ft(s.mae).replace('+', ''), s.worst ? ft(s.worst.err) : '—', mins(s.dtBias)].entries()) {
        const td = el('td', 'num', s.n || i === 0 ? v : '—');
        td.dataset.label = i === 0 ? `${k} (count)` : `${k}: ${cols[1 + i].toLowerCase()}`;
        tr.append(td);
      }
    }
    tbody.append(tr);
  }
  t.append(thead, tbody);
  const wrap = el('div', 'table-wrap');
  wrap.append(t);
  $('fc-q-table').replaceChildren(wrap, el('p', 'table-note', 'Lead time: from the bulletin’s issue to the forecast time. Bias: mean of forecast − observed; mean abs. error: mean of its size; max error: the largest single miss. Observed highs and lows: the highest or lowest of the half-hour mean within 2 hours of the forecast time.'));
  // Target picker.
  const sel = $('fc-q-target');
  sel.replaceChildren(
    ...data.groups
      .map((g, i) => {
        const o = el('option', '', `${g.kind === 'H' ? 'High' : 'Low'} ${fmtDateTime(g.obsT, tz)} · ${g.obs.toFixed(2)} ft · ${g.rows.length} forecasts`);
        o.value = String(i);
        return o;
      })
      .reverse()
  );
  if (target >= 0) sel.value = String(target);
  redrawQuality();
}

/** The largest single misses, and the longest stretches when the latest forecasts stayed off. */
function renderMisses() {
  const tz = host.tz();
  const thr = Number($('fc-q-thr').value) || 0.3;
  const box = $('fc-q-misses');
  if (!data.rows.length) {
    box.replaceChildren();
    return;
  }
  const worst = [...data.rows].sort((a, b) => Math.abs(b.err) - Math.abs(a.err));
  const seen = new Set();
  const top = [];
  for (const r of worst) {
    const g = data.groups.findIndex((x) => x.rows.includes(r));
    if (seen.has(g)) continue; // one row per high/low
    seen.add(g);
    top.push(r);
    if (top.length === 5) break;
  }
  const word = (r) => (r.kind === 'H' ? 'High' : 'Low');
  const t1 = mkTable(
    ['High or low', 'Observed', 'Forecast', 'Error', 'Made', 'Issued'],
    top.map((r) => [`${word(r)} ${fmtDateTime(r.obsT, tz)}`, `${r.obs.toFixed(2)} ft`, `${r.fc.toFixed(2)} ft`, ft(r.err), `${Math.round(r.lead)} h ahead`, fmtDateTime(r.issued, tz)])
  );
  const eps = missEpisodes(data.groups, thr).slice(0, 5);
  const dur = (e) => (e.n === 1 ? 'one high or low' : `${Math.round(e.hours)} h (${e.n} highs and lows)`);
  const t2 = eps.length
    ? mkTable(
        ['From', 'To', 'Lasted', 'Forecast was', 'Largest', 'Mean'],
        eps.map((e) => [fmtDateTime(e.start, tz), fmtDateTime(e.end, tz), dur(e), e.sign > 0 ? 'too high' : 'too low', ft(e.maxErr), ft(e.meanErr)])
      )
    : el('p', 'muted', `The latest forecast was never off by ${thr} ft or more in these dates.`);
  box.replaceChildren(
    el('h4', '', 'Largest single misses'),
    t1,
    el('h4', '', `Longest stretches with the latest forecast off by ${thr} ft or more`),
    t2,
    el('p', 'table-note', 'A stretch: consecutive observed highs and lows whose latest forecast (the bulletin just before) missed by at least the chosen amount in the same direction. Its length runs from the first to the last of them.')
  );
}

function mkTable(cols, rows) {
  const t = el('table', 'data-table compact');
  const hr = el('tr');
  cols.forEach((c) => {
    const th = el('th', '', c);
    th.scope = 'col';
    hr.append(th);
  });
  const thead = el('thead');
  thead.append(hr);
  const tbody = el('tbody');
  for (const r of rows) {
    const tr = el('tr');
    r.forEach((v, i) => {
      const cell = el(i ? 'td' : 'th', '', v);
      if (i) cell.dataset.label = cols[i];
      else cell.scope = 'row';
      tr.append(cell);
    });
    tbody.append(tr);
  }
  t.append(thead, tbody);
  const w = el('div', 'table-wrap');
  w.append(t);
  return w;
}

/** Redraw the plots (theme, resize, colour choice). */
export function redrawQuality() {
  if (!data || !host || (matchMedia('(max-width: 700px)').matches && $('fc-quality').classList.contains('folded'))) return;
  drawScatter('fc-q-height', 'err', 'Forecast − observed (ft)', 300);
  drawScatter('fc-q-timing', 'dtMin', 'Forecast − observed (min)', 240);
  drawHistory();
}

function baseLayout(c, height) {
  return {
    height,
    margin: { l: 56, r: 14, t: 10, b: 44 },
    paper_bgcolor: c.surface,
    plot_bgcolor: c.surface,
    font: { family: c.font, color: c.text2, size: 12 },
    hovermode: 'closest',
    hoverlabel: { bgcolor: c.surface, bordercolor: c.axis, font: { color: c.text, size: 12 } },
    showlegend: true,
    legend: { orientation: 'h', x: 0, y: 1.02, yanchor: 'bottom', font: { size: 11, color: c.text2 } },
    xaxis: { gridcolor: c.grid, linecolor: c.axis, tickfont: { size: 11, color: c.text2 }, title: { font: { size: 11, color: c.text2 } }, zeroline: false },
    yaxis: { gridcolor: c.grid, linecolor: c.axis, zeroline: true, zerolinecolor: c.axis, tickfont: { size: 11, color: c.text2 }, title: { font: { size: 11, color: c.text2 } }, automargin: true },
    shapes: [],
    annotations: [],
  };
}

function plot(id, traces, layout) {
  const node = $(id);
  if (!window.Plotly || !node) return null;
  window.Plotly.react(node, traces, layout, plotlyConfig({ responsive: true, displaylogo: false, modeBarButtonsToRemove: ['select2d', 'lasso2d'] }));
  enableTapInspect(node);
  return node;
}

function drawScatter(id, key, title, height) {
  const c = themeColors();
  const tz = host.tz();
  const colourBy = $('fc-q-colour').value;
  const col = COLOURS[colourBy];
  const hover = (r) =>
    `${r.kind === 'H' ? 'High' : 'Low'} ${fmtDateTime(r.obsT, tz)}<br>issued ${fmtDateTime(r.issued, tz)} (${r.lead.toFixed(0)} h ahead)<br>` +
    `forecast ${r.fc.toFixed(2)} ft, observed ${r.obs.toFixed(2)} ft (${ft(r.err)}, ${mins(r.dtMin)})` +
    (col && Number.isFinite(r[colourBy]) ? `<br>${col.label}: ${col.fmt(r[colourBy])}` : '');
  const traces = [];
  for (const kind of ['H', 'L']) {
    const rs = data.rows.filter((r) => r.kind === kind);
    const marker = { size: 7, symbol: kind === 'H' ? 'circle' : 'triangle-down', opacity: 0.8 };
    if (col) {
      marker.color = rs.map((r) => (Number.isFinite(r[colourBy]) ? r[colourBy] : null));
      marker.colorscale = 'Viridis';
      const vals = data.rows.map((r) => r[colourBy]).filter(Number.isFinite);
      if (vals.length) {
        marker.cmin = Math.min(...vals);
        marker.cmax = Math.max(...vals);
      }
      if (kind === 'H') marker.colorbar = { title: { text: col.units || (colourBy === 'wind' ? data.windUnits : ''), side: 'right', font: { size: 11, color: c.text2 } }, thickness: 10, len: 0.9, tickfont: { size: 10, color: c.text2 } };
    } else marker.color = kind === 'H' ? c.obs : c.pred;
    traces.push({
      name: kind === 'H' ? 'Highs' : 'Lows',
      x: rs.map((r) => r.lead),
      y: rs.map((r) => r[key]),
      customdata: rs.map((r) => data.groups.findIndex((g) => g.rows.includes(r))),
      text: rs.map(hover),
      hovertemplate: '%{text}<extra></extra>',
      mode: 'markers',
      type: 'scatter',
      marker,
    });
  }
  // Bias per lead bin as a line, highs and lows apart.
  for (const kind of ['H', 'L']) {
    const bins = statsByLead(data.rows, LEAD_BINS).filter((b) => b[kind].n >= 3);
    traces.push({
      name: `${kind === 'H' ? 'Highs' : 'Lows'}: bias`,
      x: bins.map((b) => (b.bin[0] + b.bin[1]) / 2),
      y: bins.map((b) => (key === 'err' ? b[kind].bias : b[kind].dtBias)),
      mode: 'lines+markers',
      line: { color: kind === 'H' ? c.obs : c.pred, width: 2, dash: kind === 'H' ? 'solid' : 'dash' },
      marker: { size: 5 },
      hovertemplate: key === 'err' ? '%{y:.2f} ft<extra>bias</extra>' : '%{y:.0f} min<extra>bias</extra>',
    });
  }
  const layout = baseLayout(c, height);
  layout.xaxis.title.text = 'Lead time (hours ahead)';
  layout.xaxis.range = [0, Math.max(60, ...data.rows.map((r) => r.lead)) + 2];
  layout.yaxis.title.text = title;
  if (col) layout.margin.r = 60;
  const node = plot(id, traces, layout);
  if (node && !node.dataset.qClick) {
    node.dataset.qClick = '1';
    node.on('plotly_click', (ev) => {
      const g = ev && ev.points && ev.points[0] && ev.points[0].customdata;
      if (Number.isInteger(g) && g >= 0) {
        target = g;
        $('fc-q-target').value = String(g);
        drawHistory();
      }
    });
  }
}

function drawHistory() {
  if (!data || target < 0 || !data.groups[target]) {
    $('fc-q-history').replaceChildren(el('p', 'muted', 'No high or low to show.'));
    return;
  }
  const c = themeColors();
  const tz = host.tz();
  const g = data.groups[target];
  const x = g.rows.map((r) => wallString(r.issued, tz));
  const traces = [
    {
      name: 'Forecast height',
      x,
      y: g.rows.map((r) => r.fc),
      text: g.rows.map((r) => `issued ${fmtDateTime(r.issued, tz)}, ${r.lead.toFixed(0)} h ahead<br>${r.fc.toFixed(2)} ft at ${fmtDateTime(r.fcT, tz)} (${ft(r.err)}, ${mins(r.dtMin)})`),
      hovertemplate: '%{text}<extra></extra>',
      mode: 'lines+markers',
      line: { color: c.obs, width: 2, dash: 'dash' },
      marker: { size: 7 },
    },
    {
      name: 'Timing error',
      x,
      y: g.rows.map((r) => r.dtMin),
      yaxis: 'y2',
      hovertemplate: '%{y:.0f} min<extra>timing</extra>',
      mode: 'markers',
      marker: { size: 7, symbol: 'diamond-open', color: c.text2 },
    },
  ];
  const layout = baseLayout(c, 260);
  layout.hovermode = 'x unified';
  layout.xaxis.type = 'date';
  layout.xaxis.title.text = 'Bulletin issued';
  layout.yaxis.title.text = 'ft NAVD88';
  layout.yaxis.zeroline = false;
  const ys = [...g.rows.map((r) => r.fc), g.obs];
  layout.yaxis.range = [Math.min(...ys) - 0.3, Math.max(...ys) + 0.3];
  const dtMax = Math.max(30, ...g.rows.map((r) => Math.abs(r.dtMin))) + 10;
  layout.yaxis2 = { range: [-dtMax, dtMax], overlaying: 'y', side: 'right', title: { text: 'min', font: { size: 11, color: c.text2 } }, tickfont: { size: 10, color: c.text2 }, showgrid: false, zeroline: false };
  layout.margin.r = 44;
  layout.shapes.push({ type: 'line', xref: 'paper', x0: 0, x1: 1, y0: g.obs, y1: g.obs, line: { color: c.obs, width: 2 } });
  layout.annotations.push({ xref: 'paper', x: 0, y: g.obs, yanchor: 'bottom', xanchor: 'left', showarrow: false, text: `Observed ${g.kind === 'H' ? 'high' : 'low'} ${g.obs.toFixed(2)} ft, ${fmtDateTime(g.obsT, tz)}`, font: { size: 11, color: c.text2 } });
  const node = $('fc-q-history');
  if (node.firstChild && node.firstChild.tagName === 'P') node.replaceChildren();
  plot('fc-q-history', traces, layout);
}
