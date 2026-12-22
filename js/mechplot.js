// Plotly figure for the Mechanisms tab: water level, the anomaly split into mechanisms, the
// split at each high tide (stacked bars), and the drivers, on one shared time axis. Each panel
// has a title row with its own legend (Plotly's multiple legends), so every line is listed next
// to the panel it is drawn in.

import { wallString, fmtDateTime, HOUR, MINUTE } from './time.js';
import { themeColors } from './plot.js';
import { mechanismList } from './mechanisms.js';

/** Colours by mechanism key (CSS custom properties, so they follow the theme). */
export function mechColors() {
  const c = themeColors();
  const cs = getComputedStyle(document.documentElement);
  const v = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
  return { ...c, ocean: c.surge, unexplained: v('--series-unexplained', c.text2), coastal: v('--series-coastal', c.wind) };
}

/** Gap-aware x/y arrays from aligned arrays (NaN → break) or a series ({t, v}). */
function xy(t, v, tz, maxGap = 45 * MINUTE) {
  const x = [];
  const y = [];
  for (let i = 0; i < t.length; i++) {
    if (i > 0 && t[i] - t[i - 1] > maxGap) {
      x.push(wallString(t[i - 1] + 1, tz));
      y.push(null);
    }
    x.push(wallString(t[i], tz));
    y.push(Number.isFinite(v[i]) ? v[i] : null);
  }
  return { x, y };
}

function line(name, d, color, o = {}) {
  return {
    type: 'scatter',
    mode: 'lines',
    uid: o.uid,
    name,
    x: d.x,
    y: d.y,
    line: { color, width: o.width || 1.6, dash: o.dash || 'solid', shape: o.shape || 'linear' },
    connectgaps: false,
    hovertemplate: `%{y:.${o.decimals ?? 2}f} ${o.units || 'ft'}<extra>${o.short || name}</extra>`,
  };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// How Plotly lays out a horizontal legend (font size 11): each entry is a 40 px symbol column
// plus its text, entries 5 px apart; rows are 19 px, and the first row's centre is 14.5 px
// below the legend's top. When the entries do not fit on one row, every entry takes the width
// of the widest.
const LEGEND_FONT = 11;
const TITLE_FONT = 12;
const ITEM_GAP = 5;
const SYMBOL_W = 40;
const ROW_H = 19;
const FIRST_ROW = 14.5;

let measureCtx = null;
/** Rendered width (px) of text in the figure's font. */
function textWidth(text, size, family, weight = 400) {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  measureCtx.font = `${weight} ${size}px ${family}`;
  return measureCtx.measureText(String(text).replace(/<[^>]+>/g, '')).width;
}

/** Rows and width of a horizontal legend within maxW px (widths rounded up, to be safe). */
function legendSize(names, maxW, family) {
  const w = names.map((n) => SYMBOL_W + Math.ceil(textWidth(n, LEGEND_FONT, family) * 1.04) + 2);
  const oneRow = w.reduce((a, b) => a + b, 0) + ITEM_GAP * (w.length - 1);
  if (oneRow < maxW) return { rows: 1, width: oneRow };
  const col = Math.max(...w) + ITEM_GAP;
  let rows = 1;
  let x = 0;
  for (let i = 0; i < w.length; i++) {
    if (x > 0 && x + col - ITEM_GAP >= maxW) {
      rows++;
      x = 0;
    }
    x += col;
  }
  return { rows, width: maxW };
}

/**
 * @param {object} r page model: { dec, rows, cfg, flood, t0, t1, T, latest, predCurve,
 *   datumLabel, drivers: [{ key, title, short, unit, series, color, decimals, shape, maxGap,
 *   name }] }
 * @param {object} o { tz, width, narrow, uirevision, legendRevision }
 */
/** +0.12 / −0.05 / 0.00, for hover labels. */
const signed2 = (v) => (Number.isFinite(v) ? (v > 0.005 ? '+' : v < -0.005 ? '−' : '') + Math.abs(v).toFixed(2) : 'no data');

export function buildMechFigure(r, o) {
  const c = mechColors();
  const { tz } = o;
  const family = c.font;
  const { dec, rows, cfg } = r;
  const mechs = mechanismList(cfg);
  const width = Math.max(320, o.width || 1000);
  const margin = { l: 58, r: 14, t: 26, b: 44 };
  const plotW = width - margin.l - margin.r;
  const maxW = plotW - 16; // leaves room for the axes' automatic margins
  const xs = (t) => wallString(t, tz);
  const shapes = [];
  const annotations = [];

  // Panels, top to bottom: { key, height, title, short, unit, traces, legend, empty }.
  const panels = [];

  // 1. Water level. The tide only is drawn over the whole window, past the latest reading.
  const recon = dec.predicted.map((p, i) => p + dec.explained[i]);
  const pred = r.predCurve && r.predCurve.length ? xy(r.predCurve.t, r.predCurve.v, tz) : xy(dec.t, dec.predicted, tz);
  panels.push({
    key: 'level',
    height: 280,
    title: `Water level (ft${r.datumLabel ? ' ' + r.datumLabel : ''})`,
    unit: 'ft',
    legend: true,
    traces: [
      line('Observed', xy(dec.t, dec.observed, tz), c.obs, { width: 2.2, uid: 'level-obs' }),
      line('Tide only', pred, c.pred, { short: 'Tide only', uid: 'level-pred' }),
      line('Tide only + mechanisms', xy(dec.t, recon, tz), c.text, { dash: 'dash', width: 1.4, short: 'Tide + mech.', uid: 'level-recon' }),
    ],
  });

  // 2. Non-tidal (observed − tide) and its parts.
  panels.push({
    key: 'anomaly',
    height: 240,
    title: 'Non-tidal (observed − tide), split into mechanisms (ft)',
    short: 'Non-tidal (observed − tide), split (ft)',
    unit: 'ft',
    legend: true,
    traces: [
      line('Non-tidal (observed − tide)', xy(dec.t, dec.anomaly, tz), c.anomaly, { width: 2.4, short: 'Anomaly', uid: 'anom-total' }),
      ...mechs.map((m) =>
        line(m.legend, xy(dec.t, dec[m.key], tz), c[m.key], {
          short: m.short,
          width: m.key === 'unexplained' ? 1.2 : 1.8,
          dash: m.key === 'unexplained' ? 'dot' : 'solid',
          uid: 'anom-' + m.key,
        }),
      ),
      line('Sum of mechanisms', xy(dec.t, dec.explained, tz), c.text, { dash: 'dash', width: 1.4, short: 'Sum', uid: 'anom-sum' }),
    ],
  });

  // 3. Stacked bars per high tide where the split is complete; the observed anomaly at the peak
  // wherever there is an observed peak. The stacking order keeps colours that are hard to tell
  // apart (checked for colour-vision deficiency in both themes) off each other's edges; the
  // legend keeps the order of the lines above.
  const bars = rows.filter((row) => Number.isFinite(row.unexplained));
  const peaks = rows.filter((row) => Number.isFinite(row.anomaly));
  const bx = bars.map((row) => xs(row.t));
  // A surface-coloured gap between stacked segments; thinner when the bars are narrow.
  const barPx = (plotW * 3 * HOUR) / Math.max(1, r.t1 - r.t0);
  const gap = barPx < 8 ? 0.5 : 1;
  const rank = Object.fromEntries(mechs.map((m, i) => [m.key, i + 2]));
  const barTraces = ['coastal', 'pressure', 'ocean', 'unexplained', 'outflow']
    .filter((k) => rank[k])
    .map((k) => {
      const m = mechs.find((x) => x.key === k);
      return {
        type: 'bar',
        uid: 'bars-' + k,
        name: m.legend,
        x: bx,
        y: bars.map((row) => (Number.isFinite(row[k]) ? row[k] : 0)),
        marker: { color: c[k], opacity: k === 'unexplained' ? 0.6 : 0.9, line: { color: c.surface, width: gap } },
        width: 3 * HOUR,
        legendrank: rank[k],
        // Pre-formatted: Plotly's unified hover label ignores a signed (+.2f) format.
        customdata: bars.map((row) => signed2(row[k])),
        hovertemplate: `%{customdata} ft<extra>${m.short}</extra>`,
      };
    });
  barTraces.push({
    type: 'scatter',
    mode: 'markers',
    uid: 'bars-peak',
    name: 'Non-tidal (observed − tide) at the peak',
    x: peaks.map((row) => xs(row.t)),
    y: peaks.map((row) => row.anomaly),
    marker: { symbol: 'diamond', size: 8, color: c.anomaly, line: { color: c.text, width: 1 } },
    legendrank: 1,
    customdata: peaks.map((row) => signed2(row.anomaly)),
    hovertemplate: '%{customdata} ft<extra>Peak anomaly</extra>',
  });
  panels.push({ key: 'bars', height: 200, title: 'Split at each high tide (ft)', unit: 'ft', legend: true, traces: barTraces });

  // 4+. The drivers, one panel each, named by its title.
  for (const d of r.drivers) {
    const s = d.series;
    const has = !!(s && s.length);
    panels.push({
      key: 'driver-' + d.key,
      height: 100,
      title: d.title,
      short: d.short,
      unit: d.unit,
      legend: false,
      empty: !has,
      traces: [
        line(d.name, has ? xy(s.t, s.v, tz, d.maxGap || 90 * MINUTE) : { x: [], y: [] }, c[d.color], {
          units: d.unit,
          decimals: d.decimals,
          shape: d.shape,
          uid: 'driver-' + d.key,
        }),
      ],
    });
  }

  // Vertical layout in px from the top of the plot area: each panel's header (its title, with
  // the legend beside it when both fit on one row, else on rows below), then the panel.
  const PANEL_GAP = 14;
  let y = 0;
  const geo = panels.map((p, i) => {
    const top = y + (i ? PANEL_GAP : 0);
    let title = p.title;
    let titleW = textWidth(title, TITLE_FONT, family, 700);
    if (titleW > maxW && p.short) {
      title = p.short;
      titleW = textWidth(title, TITLE_FONT, family, 700);
    }
    const g = { top, title, titleW, rowEnd: titleW };
    if (p.legend) {
      const names = [...p.traces].sort((a, b) => (a.legendrank || 0) - (b.legendrank || 0)).map((t) => t.name);
      const size = legendSize(names, maxW, family);
      if (size.rows === 1 && titleW + 18 + size.width <= maxW) {
        g.header = 24;
        g.titleY = top + 12;
        g.legend = { x: titleW + 18, top: g.titleY - FIRST_ROW };
        g.rowEnd = titleW + 18 + size.width;
      } else {
        g.header = 22 + size.rows * ROW_H + 2;
        g.titleY = top + 11;
        g.legend = { x: 0, top: top + 22 + ROW_H / 2 - FIRST_ROW };
      }
    } else {
      g.header = 22;
      g.titleY = top + 11;
    }
    g.bodyTop = top + g.header;
    g.bodyBottom = g.bodyTop + p.height;
    y = g.bodyBottom;
    return g;
  });

  // The time of interest's label: in the first header row when it fits beside the title and
  // legend, else in a row of its own above.
  const span = Math.max(1, r.t1 - r.t0);
  const showT = Number.isFinite(r.T) && r.T >= r.t0 && r.T <= r.t1;
  let tLabel = null;
  let shift = 0;
  if (showT) {
    const xT = (plotW * (r.T - r.t0)) / span;
    const text = o.narrow ? '<b>Time of interest</b>' : `<b>Time of interest</b> · ${fmtDateTime(r.T, tz)}`;
    const w = textWidth(text, 11, family, 600) + 8;
    const right = xT > plotW / 2;
    const x0 = right ? xT - w : xT;
    const x1 = right ? xT : xT + w;
    const inHeader = x0 >= geo[0].rowEnd + 12 && x0 >= 0 && x1 <= plotW;
    if (!inHeader) shift = 20;
    tLabel = { text, right, y: inHeader ? geo[0].titleY : -10 };
  }
  for (const g of geo) for (const k of ['top', 'titleY', 'bodyTop', 'bodyBottom']) g[k] += shift;
  for (const g of geo) if (g.legend) g.legend.top += shift;
  if (tLabel) tLabel.y += shift;
  const H = geo[geo.length - 1].bodyBottom;
  const py = (px) => 1 - px / H;

  const axisCommon = {
    gridcolor: c.grid,
    linecolor: c.axis,
    zerolinecolor: c.axis,
    tickfont: { color: c.text2, size: 11 },
    title: { font: { color: c.text2, size: 11 }, standoff: 6 },
    automargin: true,
    zeroline: false,
  };
  const layout = {
    height: H + margin.t + margin.b,
    margin,
    paper_bgcolor: c.surface,
    plot_bgcolor: c.surface,
    font: { family, color: c.text2, size: 12 },
    hovermode: 'x unified',
    hoversubplots: 'axis',
    hoverlabel: { bgcolor: c.surface, bordercolor: c.axis, font: { color: c.text, size: 12 } },
    barmode: 'relative',
    bargap: 0,
    showlegend: true,
    xaxis: {
      ...axisCommon,
      type: 'date',
      anchor: panels.length > 1 ? 'y' + panels.length : 'y',
      range: [xs(r.t0), xs(r.t1)],
      hoverformat: '%a %b %-d, %-I:%M %p',
      showspikes: true,
      spikemode: 'across',
      spikesnap: 'cursor',
      spikethickness: 1,
      spikecolor: c.text2,
      tickformatstops: [
        { dtickrange: [null, 4 * HOUR], value: '%-I:%M %p\n%a %b %-d' },
        { dtickrange: [4 * HOUR, 24 * HOUR], value: '%-I %p\n%a %b %-d' },
        { dtickrange: [24 * HOUR, null], value: '%a %b %-d' },
      ],
    },
    shapes,
    annotations,
    uirevision: o.uirevision,
  };

  const traces = [];
  let legends = 0;
  panels.forEach((p, i) => {
    const g = geo[i];
    const axis = i === 0 ? 'y' : 'y' + (i + 1);
    const dom = [py(g.bodyBottom), py(g.bodyTop)];
    const legendId = p.legend ? (legends++ ? 'legend' + legends : 'legend') : null;
    for (const t of p.traces) {
      t.yaxis = axis;
      t.showlegend = !!legendId;
      if (legendId) t.legend = legendId;
      traces.push(t);
    }
    layout[i === 0 ? 'yaxis' : 'yaxis' + (i + 1)] = {
      ...axisCommon,
      domain: dom,
      title: { ...axisCommon.title, text: p.unit },
      nticks: i < 3 ? 6 : 4,
      showticklabels: !p.empty,
    };
    annotations.push({
      xref: 'paper',
      yref: 'paper',
      x: 0,
      xanchor: 'left',
      y: py(g.titleY),
      yanchor: 'middle',
      text: `<b>${esc(g.title)}</b>`,
      showarrow: false,
      font: { size: TITLE_FONT, color: c.text },
    });
    if (legendId) {
      layout[legendId] = {
        orientation: 'h',
        x: g.legend.x / plotW,
        xanchor: 'left',
        y: py(g.legend.top),
        yanchor: 'top',
        bgcolor: 'rgba(0,0,0,0)',
        borderwidth: 0,
        font: { size: LEGEND_FONT, color: c.text2 },
        uirevision: o.legendRevision,
      };
    }
    if (p.empty) {
      annotations.push({ xref: 'paper', yref: 'paper', x: 0.5, y: (dom[0] + dom[1]) / 2, text: 'No data for this period', showarrow: false, font: { size: 11, color: c.text2 } });
    }
    // After the latest reading: shaded, as in the Explorer.
    if (Number.isFinite(r.latest) && r.latest < r.t1) {
      shapes.push({ type: 'rect', xref: 'x', yref: 'paper', x0: xs(Math.max(r.latest, r.t0)), x1: xs(r.t1), y0: dom[0], y1: dom[1], fillcolor: c.future, line: { width: 0 }, layer: 'below' });
    }
    if (showT) {
      shapes.push({ type: 'line', xref: 'x', yref: 'paper', x0: xs(r.T), x1: xs(r.T), y0: dom[0], y1: dom[1], line: { color: c.text, width: 1.5 } });
    }
  });

  const axisOf = (key) => {
    const i = panels.findIndex((p) => p.key === key);
    return i === 0 ? 'y' : 'y' + (i + 1);
  };
  for (const key of ['anomaly', 'bars']) {
    shapes.push({ type: 'line', xref: 'paper', x0: 0, x1: 1, yref: axisOf(key), y0: 0, y1: 0, line: { color: c.axis, width: 1 } });
  }
  if (Number.isFinite(r.flood && r.flood.value)) {
    shapes.push({ type: 'line', xref: 'paper', x0: 0, x1: 1, yref: 'y', y0: r.flood.value, y1: r.flood.value, line: { color: c.surge, width: 1.2, dash: 'dot' } });
    annotations.push({
      xref: 'paper', x: 0, xanchor: 'left', yref: 'y', y: r.flood.value, yanchor: 'bottom',
      text: `${esc(r.flood.label || 'Flood level')} ${r.flood.value.toFixed(2)} ft`, showarrow: false, font: { size: 11, color: c.text2 },
    });
  }
  if (tLabel) {
    annotations.push({
      xref: 'x',
      x: xs(r.T),
      xanchor: tLabel.right ? 'right' : 'left',
      xshift: tLabel.right ? -3 : 3,
      yref: 'paper',
      y: py(tLabel.y),
      yanchor: 'middle',
      text: tLabel.text,
      showarrow: false,
      font: { size: 11, color: c.text },
    });
  }
  if (Number.isFinite(r.latest) && r.latest < r.t1) {
    const regionPx = (plotW * (r.t1 - Math.max(r.latest, r.t0))) / span;
    const narrowRegion = regionPx < 130;
    annotations.push({
      xref: 'x',
      x: xs((Math.max(r.latest, r.t0) + r.t1) / 2),
      xanchor: 'center',
      yref: 'paper',
      y: py(geo[0].bodyTop + 6),
      yanchor: 'top',
      textangle: narrowRegion ? -90 : 0,
      text: 'no observations yet',
      showarrow: false,
      font: { size: 10, color: c.text2 },
    });
  }
  return { traces, layout };
}
