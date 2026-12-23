// Plotly figure: main water-level panel plus one stacked panel per covariate, all on
// one shared time axis (no dual y-axes). Times are drawn as wall-clock strings in the
// display time zone.

import { wallString, fmtDateTime, fmtTime, fmtShortDate, fmtInterval, HOUR, MINUTE } from './time.js';
import { signed, momentLabel } from './analysis.js';
import { compass } from './statement.js';
import { EVENT_NAMES, interp, lowerBound, upperBound } from './tides.js';
import { moonPhases, moonPhasesAround } from './moon.js';

/** Moon icons: fixed colours (they depict the moon, not a data series), outlined in text ink. */
const MOON_LIT = '#f2efe2';
const MOON_DARK = '#5b5b5b';
const MOON_R = 6;

export function themeColors() {
  const cs = getComputedStyle(document.documentElement);
  const v = (name) => cs.getPropertyValue(name).trim();
  return {
    surface: v('--surface-1'),
    page: v('--surface-0'),
    text: v('--text-primary'),
    text2: v('--text-secondary'),
    grid: v('--grid'),
    axis: v('--axis'),
    obs: v('--series-obs'),
    pred: v('--series-pred'),
    resid: v('--series-resid'),
    pressure: v('--series-pressure'),
    wind: v('--series-wind'),
    surge: v('--series-surge'),
    anomaly: v('--series-anomaly'),
    airtemp: v('--series-airtemp'),
    outflow: v('--series-outflow'),
    band: v('--band'),
    future: v('--future'),
    font: v('--font-sans') || 'system-ui, sans-serif',
  };
}

/** Y-axis titles, by panel key (covariates that share a panel share its title). */
const COV_TITLES = {
  pressure: (d) => `Pressure (${d.units})`,
  wind: (d) => `Wind (${d.units})`,
  anomaly: (d) => `Anomaly (${d.units})`,
  airtemp: (d) => `Air temp (${d.units})`,
  outflow: () => 'Outflow (cfs)',
};

const panelKeyOf = (cv) => cv.def.panel || cv.key;

/** Gap-aware x/y arrays: inserts null where samples are further apart than maxGap. */
function xy(series, tz, maxGap = 45 * MINUTE, t0 = -Infinity, t1 = Infinity) {
  const x = [];
  const y = [];
  const i0 = lowerBound(series.t, t0);
  const i1 = upperBound(series.t, t1);
  for (let i = i0; i < i1; i++) {
    if (i > i0 && series.t[i] - series.t[i - 1] > maxGap) {
      x.push(wallString(series.t[i - 1] + 1, tz));
      y.push(null);
    }
    x.push(wallString(series.t[i], tz));
    y.push(series.v[i]);
  }
  return { x, y };
}

function line(name, data, color, opts = {}) {
  return {
    type: 'scatter',
    mode: 'lines',
    name,
    x: data.x,
    y: data.y,
    line: { color, width: opts.width || 2, dash: opts.dash || 'solid', shape: opts.shape || 'linear' },
    connectgaps: false,
    hovertemplate: opts.hovertemplate || `%{y:.2f} ${opts.units || 'ft'}<extra>${opts.short || name}</extra>`,
    uid: opts.uid,
    legendgroup: opts.legendgroup,
    yaxis: opts.yaxis || 'y',
    visible: opts.visible,
    opacity: opts.opacity,
    showlegend: opts.showlegend,
  };
}

/**
 * Panel geometry (px) for the main panel and n covariate panels, with an optional thin strip
 * (the moon phases) above the main panel.
 */
export function layoutGeometry(nCov, { mainH = 420, covH = 118, gap = 30, top = 34, bottom = 48, strip = 0, stripGap = 6 } = {}) {
  const head = strip ? strip + stripGap : 0;
  const plotH = head + mainH + nCov * (covH + gap);
  const mainTop = 1 - head / plotH;
  const domains = [[mainTop - mainH / plotH, mainTop]];
  let cursor = mainTop - mainH / plotH;
  for (let i = 0; i < nCov; i++) {
    const topY = cursor - gap / plotH;
    const bottomY = topY - covH / plotH;
    domains.push([Math.max(0, bottomY), topY]);
    cursor = bottomY;
  }
  return { height: plotH + top + bottom, domains, top, bottom, strip: strip ? [1 - strip / plotH, 1] : null };
}

/** SVG path (pixels, y up) of the lit half of a quarter moon: the right half at first quarter. */
function halfDisc(r, right) {
  const k = 0.5523 * r;
  const s = right ? 1 : -1;
  const n = (v) => (Math.round(v * 100) / 100).toString();
  return `M0,${n(r)}C${n(s * k)},${n(r)} ${n(s * r)},${n(k)} ${n(s * r)},0C${n(s * r)},${n(-k)} ${n(s * k)},${n(-r)} 0,${n(-r)}Z`;
}

/** Shapes drawing a moon icon of the given phase, centred at (x, y) in the given references. */
export function moonIcon(phase, x, y, xref, yref, c, R = MOON_R) {
  const base = { xref, yref, xsizemode: 'pixel', ysizemode: 'pixel', xanchor: x, yanchor: y };
  const out = [
    { ...base, type: 'circle', x0: -R, x1: R, y0: -R, y1: R, fillcolor: phase === 2 ? MOON_LIT : MOON_DARK, line: { width: 0 } },
  ];
  if (phase === 1 || phase === 3) out.push({ ...base, type: 'path', path: halfDisc(R, phase === 1), fillcolor: MOON_LIT, line: { width: 0 } });
  out.push({ ...base, type: 'circle', x0: -R, x1: R, y0: -R, y1: R, line: { color: c.text2, width: R < 5 ? 0.75 : 1 } });
  return out;
}

/**
 * @param {object} m analysis model
 * @param {object} o { view, tz, covariates: [{key, def, series, dir}], colors, visibility, narrow, width }
 */
export function buildFigure(m, o) {
  const { view, tz, colors: c, visibility = {}, narrow = false, touch = false } = o;
  const covs = o.covariates || [];
  // One panel per panel key (covariates with the same `panel` would share one y-axis).
  const panelKeys = [...new Set(covs.map(panelKeyOf))];
  const geo = layoutGeometry(panelKeys.length, { mainH: narrow ? 340 : 420, covH: narrow ? 100 : 118, strip: o.moon ? 22 : 0 });
  const traces = [];
  const xs = (t) => wallString(t, tz);
  const T = m.T;
  const unitsLabel = m.units;
  const obsName = `Observed — ${m.obsLabel}`;
  const predName = `Tide only — NOAA ${m.site.noaa.station}${m.hiloOnly ? ' (from highs/lows)' : ''}`;
  const momentsLabel = (i) => momentLabel(m, i);
  // A comparison point chosen by the user is a fixed interval; otherwise one tidal cycle.
  const manual = !!(m.method && m.method.key === 'manual');
  const lagText = manual ? fmtInterval(m.method.lag) : '';
  // Overlays of an earlier time are moved forward in time only, never up or down.
  const prevName = manual ? `${lagText} earlier (shifted in time)` : 'previous cycle (shifted in time)';
  const prevShort = manual ? `${lagText} earlier` : 'prev. cycle';
  const changeName = manual ? `over ${lagText}` : 'since previous cycle';
  const eachName = manual ? `At ${lagText} intervals` : 'Same moment, each cycle';
  const vis = (uid, dflt = true) => (uid in visibility ? visibility[uid] : dflt);
  const hasObs = m.obsWin.length > 0;

  const markerRing = { color: c.surface, width: 2 };

  if (view === 'abs') {
    if (hasObs) traces.push(line(obsName, xy(m.obsWin, tz), c.obs, { uid: 'obs', short: 'Observed', visible: vis('obs') }));
    traces.push(line(predName, xy(m.predWin, tz, 2 * HOUR), c.pred, { uid: 'pred', short: 'Tide only', visible: vis('pred') }));
    if (hasObs) {
      traces.push(
        line(`Observed, ${prevName}`, xy(m.obsPrev, tz), c.obs, {
          uid: 'obsPrev',
          dash: 'dot',
          width: 1.6,
          short: `Obs. ${prevShort}`,
          visible: vis('obsPrev'),
        }),
      );
    }
    traces.push(
      line(`Tide only, ${prevName}`, xy(m.predPrev, tz, 2 * HOUR), c.pred, {
        uid: 'predPrev',
        dash: 'dot',
        width: 1.6,
        short: `Pred. ${prevShort}`,
        visible: vis('predPrev', 'legendonly'),
      }),
    );
    // Predicted high/low events, labelled by type.
    const ev = m.tideEvents;
    if (ev.length) {
      traces.push({
        type: 'scatter',
        mode: 'markers+text',
        name: 'High & low tides',
        uid: 'events',
        x: ev.map((e) => xs(e.t)),
        y: ev.map((e) => e.v),
        // A blank line between label and marker keeps the label clear of the curves.
        text: ev.map((e) => (e.kind === 'H' ? `${e.type}<br> ` : ` <br>${e.type}`)),
        textposition: ev.map((e) => (e.kind === 'H' ? 'top center' : 'bottom center')),
        textfont: { color: c.text2, size: 11 },
        marker: { symbol: ev.map((e) => (e.kind === 'H' ? 'triangle-up' : 'triangle-down')), size: 10, color: c.pred, line: markerRing },
        customdata: ev.map((e) => [EVENT_NAMES[e.type], fmtTime(e.t, tz)]),
        hovertemplate: `%{customdata[0]} %{customdata[1]}: %{y:.2f} ${unitsLabel}<extra>Tide only</extra>`,
        cliponaxis: false,
        visible: vis('events'),
      });
      const matched = ev.filter((e) => e.obs);
      if (matched.length) {
        traces.push({
          type: 'scatter',
          mode: 'markers',
          name: 'Observed highs & lows',
          uid: 'obsEvents',
          x: matched.map((e) => xs(e.obs.t)),
          y: matched.map((e) => e.obs.v),
          marker: { symbol: 'circle', size: 9, color: c.obs, line: markerRing },
          customdata: matched.map((e) => [e.type, fmtTime(e.obs.t, tz), signed(e.dv), Math.round(e.dt / MINUTE)]),
          hovertemplate: `Observed %{customdata[0]} %{customdata[1]}: %{y:.2f} ${unitsLabel} (%{customdata[2]} ft vs tide only, %{customdata[3]} min)<extra>Observed</extra>`,
          visible: vis('obsEvents'),
        });
      }
    }
    // Same moment in each cycle.
    const mo = m.moments.filter((x) => Number.isFinite(x.obs));
    if (mo.length) {
      traces.push({
        type: 'scatter',
        mode: 'markers',
        name: `${eachName} (observed)`,
        uid: 'momentsObs',
        x: mo.map((x) => xs(x.t)),
        y: mo.map((x) => x.obs),
        marker: { symbol: 'diamond', size: 12, color: c.obs, line: markerRing },
        customdata: mo.map((x) => [momentsLabel(x.i), fmtDateTime(x.t, tz)]),
        hovertemplate: `%{customdata[0]} (%{customdata[1]}): %{y:.2f} ${unitsLabel}<extra>Observed</extra>`,
        visible: vis('momentsObs'),
      });
    }
    const mp = m.moments.filter((x) => Number.isFinite(x.pred));
    traces.push({
      type: 'scatter',
      mode: 'markers',
      name: `${eachName} (tide only)`,
      uid: 'momentsPred',
      x: mp.map((x) => xs(x.t)),
      y: mp.map((x) => x.pred),
      marker: { symbol: 'diamond', size: 12, color: c.pred, line: markerRing },
      customdata: mp.map((x) => [momentsLabel(x.i), fmtDateTime(x.t, tz)]),
      hovertemplate: `%{customdata[0]} (%{customdata[1]}): %{y:.2f} ${unitsLabel}<extra>Tide only</extra>`,
      visible: vis('momentsPred'),
    });
  } else if (view === 'diff') {
    // Averaged ΔH (js/smoothing.js) over a faint raw line.
    if (m.avg && m.avg !== 'raw') traces.push({ ...line('ΔH raw', xy(m.residualRaw, tz), c.resid, { uid: 'residRaw', short: 'ΔH raw', width: 1, visible: vis('resid') }), opacity: 0.3, showlegend: false, hoverinfo: 'skip' });
    traces.push(line('ΔH: anomaly (observed − tide only)', xy(m.residual, tz), c.resid, { uid: 'resid', short: 'ΔH', visible: vis('resid') }));
    if (m.residPrev && m.residPrev.length) {
      traces.push(
        line(`ΔH, ${prevName}`, xy(m.residPrev, tz), c.resid, {
          uid: 'residPrev',
          dash: 'dot',
          width: 1.6,
          short: `ΔH ${prevShort}`,
          visible: vis('residPrev'),
        }),
      );
    }
    const mo = m.moments.filter((x) => Number.isFinite(x.resid));
    traces.push({
      type: 'scatter',
      mode: 'markers',
      name: eachName,
      uid: 'momentsResid',
      x: mo.map((x) => xs(x.t)),
      y: mo.map((x) => x.resid),
      marker: { symbol: 'diamond', size: 12, color: c.resid, line: markerRing },
      customdata: mo.map((x) => [momentsLabel(x.i), fmtDateTime(x.t, tz)]),
      hovertemplate: `%{customdata[0]} (%{customdata[1]}): %{y:+.2f} ft<extra>Non-tidal</extra>`,
      visible: vis('momentsResid'),
    });
  } else {
    traces.push(line(`Observed change ${changeName}`, xy(m.dObs, tz), c.obs, { uid: 'dObs', short: 'Obs. change', visible: vis('dObs'), hovertemplate: '%{y:+.2f} ft<extra>Obs. change</extra>' }));
    if (m.avg && m.avg !== 'raw') traces.push({ ...line('ΔH Δt raw', xy(m.dNonTidalRaw, tz), c.resid, { uid: 'dNonTidalRaw', short: 'ΔH Δt raw', width: 1, visible: vis('dNonTidal'), hovertemplate: '%{y:+.2f} ft<extra>ΔH Δt raw</extra>' }), opacity: 0.3, showlegend: false, hoverinfo: 'skip' });
    traces.push(line(`ΔH Δt: change in anomaly ${changeName}`, xy(m.dNonTidal, tz), c.resid, { uid: 'dNonTidal', short: 'ΔH Δt', visible: vis('dNonTidal'), hovertemplate: '%{y:+.2f} ft<extra>ΔH Δt</extra>' }));
    const mo = m.moments.filter((x) => Number.isFinite(x.dObs));
    if (mo.length) {
      traces.push({
        type: 'scatter',
        mode: 'markers',
        name: eachName,
        uid: 'momentsChange',
        x: mo.map((x) => xs(x.t)),
        y: mo.map((x) => x.dObs),
        marker: { symbol: 'diamond', size: 12, color: c.obs, line: markerRing },
        customdata: mo.map((x) => [momentsLabel(x.i), fmtDateTime(x.t, tz)]),
        hovertemplate: `%{customdata[0]} (%{customdata[1]}): %{y:+.2f} ft<extra>Obs. change</extra>`,
        visible: vis('momentsChange'),
      });
    }
  }

  // Covariate panels.
  const panelHasData = panelKeys.map(() => false);
  covs.forEach((cv) => {
    const p = panelKeys.indexOf(panelKeyOf(cv));
    const yaxis = 'y' + (p + 2);
    const d = cv.def;
    // The alternative site's anomaly has its own colour (a different place).
    const color = c[d.colorKey || cv.key] || c.text2;
    const gap = d.step ? 3 * 24 * HOUR : (d.maxGapMin || 60) * MINUTE;
    const pad = d.step ? 2 * 24 * HOUR : 0;
    let data = xy(cv.series || { t: [], v: [], length: 0 }, tz, gap, m.windowStart - pad, m.windowEnd + HOUR);
    if (!data.y.some((v) => v != null)) {
      // Plotly hides zero-length traces, which would leave the panel without a subplot (and
      // the shared time axis anchored to nothing). Keep one empty point and label the panel.
      data = { x: [xs(m.windowStart)], y: [null] };
    } else {
      panelHasData[p] = true;
    }
    const fmt = `%{y:.${d.decimals ?? 1}f}`;
    const tr = line(d.legend || `${d.label} — ${d.source}`, data, color, {
      uid: 'cov-' + cv.key,
      legendgroup: 'cov-' + cv.key,
      yaxis,
      units: d.units,
      short: d.short || d.label,
      shape: d.step ? 'hv' : 'linear',
      hovertemplate: `${fmt} ${d.units}<extra>${d.short || d.label}</extra>`,
      visible: vis('cov-' + cv.key),
    });
    // Room at the top of the panel for the line's label (see the anomaly label below).
    if (d.lineLabel) tr.meta = 'labelled';
    traces.push(tr);
    if (cv.key === 'wind' && cv.dir && cv.dir.length && cv.series && cv.series.length) {
      // Hourly arrows pointing where the wind blows to (direction + 180°).
      const ax = [];
      const ay = [];
      const ang = [];
      const cd = [];
      const start = Math.ceil((m.windowStart - 30 * MINUTE) / HOUR) * HOUR;
      for (let t = start; t <= Math.min(m.windowEnd, cv.series.t[cv.series.length - 1]); t += HOUR) {
        const sp = interp(cv.series, t, 40 * MINUTE);
        const dir = interp(cv.dir, t, 8 * MINUTE);
        if (!Number.isFinite(sp) || !Number.isFinite(dir)) continue;
        ax.push(xs(t));
        ay.push(sp);
        ang.push((dir + 180) % 360);
        cd.push([compass(dir), Math.round(dir)]);
      }
      if (ax.length) {
        traces.push({
          type: 'scatter',
          mode: 'markers',
          name: 'Wind direction (arrows point downwind)',
          uid: 'cov-wind-dir',
          x: ax,
          y: ay,
          yaxis,
          marker: { symbol: 'arrow', angle: ang, size: 11, color, line: { color: c.surface, width: 1 } },
          customdata: cd,
          hovertemplate: 'from %{customdata[0]} (%{customdata[1]}°)<extra>Wind direction</extra>',
          visible: vis('cov-wind-dir'),
        });
      }
    }
  });
  // Shapes and annotations.
  const shapes = [];
  const annotations = [];
  const mainDom = geo.domains[0];
  const yPaperTop = 1;
  // The plotted time range; moments outside it (the comparison point before a short range, or
  // the time of interest after a range measured from the comparison point) are marked at the edge.
  const r0 = m.windowStart - 20 * MINUTE;
  const r1 = m.windowEnd + 20 * MINUTE;
  const span = (x0, x1, fill) => ({ type: 'rect', xref: 'x', yref: 'paper', x0: xs(x0), x1: xs(x1), y0: 0, y1: 1, fillcolor: fill, line: { width: 0 }, layer: 'below' });
  for (let i = 0; i < m.cycles; i++) {
    const a = Math.max(m.bounds[i + 1], r0);
    const b = Math.min(m.bounds[i], r1);
    if (i % 2 === 1 && b > a) shapes.push(span(a, b, c.band));
  }
  if (Number.isFinite(m.latestObsT) && m.latestObsT < m.windowEnd && hasObs) {
    const f0 = Math.max(m.latestObsT, m.windowStart);
    shapes.push(span(f0, m.windowEnd, c.future));
    const narrowRegion = (m.windowEnd - f0) / (m.windowEnd - m.windowStart) < 0.2;
    annotations.push({
      xref: 'x',
      yref: 'paper',
      x: xs(f0 + (m.windowEnd - f0) / 2),
      // Vertical text sits in the headroom at the top, clear of the tide curve.
      y: narrowRegion ? mainDom[1] - 0.01 : mainDom[0],
      yanchor: narrowRegion ? 'top' : 'bottom',
      textangle: narrowRegion ? -90 : 0,
      text: 'no observations yet',
      showarrow: false,
      font: { size: 11, color: c.text2 },
    });
  }
  // Labels above the lines for the time of interest, the comparison point and earlier
  // moments: shortened when neighbouring lines are too close for the full text, and as a
  // last resort only "Comparison point", inside the panel.
  const plotW = Math.max(160, (o.width || (narrow ? 360 : 1000)) - (narrow ? 90 : 320));
  const pxPerMs = plotW / Math.max(r1 - r0, HOUR);
  const nB = m.cycles + 1;
  const inRange = (i) => m.bounds[i] >= r0 && m.bounds[i] <= r1;
  const shown = [...Array(nB).keys()].filter(inRange);
  const fullText = (i) => {
    const at = fmtTime(m.bounds[i], tz);
    if (i === 0) return `<b>Time of interest</b> · ${at}`;
    if (i === 1) return `Comparison point · ${at}`;
    return manual ? `−${i} × ${lagText} · ${at}` : `−${i} cycles · ${at}`;
  };
  const shortText = (i) => (i === 0 ? '<b>Time of interest</b>' : i === 1 ? 'Comparison' : `−${i}`);
  const textW = (s) => s.replace(/<[^>]+>/g, '').length * 6.4 + 6;
  const extent = (i, s) => (i === 0 && narrow ? { left: textW(s), right: 0 } : { left: textW(s) / 2, right: textW(s) / 2 });
  const fits = (texts) => {
    for (let k = 1; k < shown.length; k++) {
      const a = shown[k - 1];
      const b = shown[k];
      const gap = (m.bounds[a] - m.bounds[b]) * pxPerMs;
      if (extent(a, texts[a]).left + extent(b, texts[b]).right + 8 > gap) return false;
    }
    return true;
  };
  const idx = [...Array(nB).keys()];
  const tiers = [idx.map(fullText), idx.map((i) => (i === 0 ? fullText(0) : shortText(i))), idx.map(shortText)];
  let boundLabels = tiers.find(fits);
  const cmpInside = !boundLabels;
  if (cmpInside) boundLabels = idx.map((i) => (i === 0 ? shortText(0) : null));
  for (const i of [0, 1]) {
    if (inRange(i)) continue;
    const before = m.bounds[i] < r0;
    annotations.push({
      xref: 'paper',
      yref: 'paper',
      x: before ? 0 : 1,
      xanchor: before ? 'left' : 'right',
      y: mainDom[1],
      yanchor: 'top',
      text: before ? `← ${momentsLabel(i)} · ${fmtDateTime(m.bounds[i], tz)}` : `${momentsLabel(i)} · ${fmtDateTime(m.bounds[i], tz)} →`,
      hovertext: `${momentsLabel(i)} is ${before ? 'before' : 'after'} the plotted range; change the plot range to show it`,
      showarrow: false,
      bgcolor: c.surface,
      borderpad: 2,
      font: { size: 11, color: i === 0 ? c.text : c.text2 },
    });
  }
  m.bounds.slice(0, nB).forEach((t, i) => {
    if (!inRange(i)) return;
    shapes.push({
      type: 'line',
      xref: 'x',
      yref: 'paper',
      x0: xs(t),
      x1: xs(t),
      y0: 0,
      y1: yPaperTop,
      line: { color: i === 0 ? c.text : c.text2, width: i === 0 ? 1.5 : 1, dash: i === 0 ? 'solid' : 'dot' },
    });
    if (i === 1 && cmpInside) {
      // Inside the top of the water-level panel (below the moon strip, when shown).
      annotations.push({ xref: 'x', yref: 'paper', x: xs(t), y: mainDom[1], yanchor: 'top', xanchor: 'right', text: 'Comparison point', showarrow: false, bgcolor: c.surface, font: { size: 11, color: c.text2 } });
      return;
    }
    if (!boundLabels[i]) return;
    annotations.push({
      xref: 'x',
      yref: 'paper',
      x: xs(t),
      y: yPaperTop,
      yanchor: 'bottom',
      text: boundLabels[i],
      xanchor: narrow && i === 0 ? 'right' : 'center',
      showarrow: false,
      font: { size: 11, color: i === 0 ? c.text : c.text2 },
    });
  });
  const moonAxis = o.moon ? 'y' + (panelKeys.length + 2) : null;
  if (moonAxis) addMoon({ m, tz, xs, c, r0, r1, pxPerMs, plotW, axis: moonAxis, dom: geo.strip, traces, shapes, annotations });
  if (view !== 'abs') {
    shapes.push({ type: 'line', xref: 'paper', yref: 'y', x0: 0, x1: 1, y0: 0, y1: 0, line: { color: c.axis, width: 1 } });
  }
  panelKeys.forEach((key, p) => {
    const dom = geo.domains[p + 1];
    // The water level anomaly is labelled in the top left of its panel ("Water level anomaly",
    // or "… (alternative site)"); hovering over the label says which is shown and why.
    const why = key === 'anomaly' && m.anomaly ? wrapText(m.anomaly.why) : '';
    if (key === 'anomaly' && panelHasData[p]) shapes.push({ type: 'line', xref: 'paper', yref: 'y' + (p + 2), x0: 0, x1: 1, y0: 0, y1: 0, line: { color: c.axis, width: 1 } });
    if (why) {
      const d = covs.find((cv) => panelKeyOf(cv) === key).def;
      annotations.push({
        xref: 'paper',
        yref: 'paper',
        x: 0,
        xanchor: 'left',
        xshift: 4,
        y: dom[1],
        yanchor: 'top',
        text: `${d.lineLabel || d.label} ⓘ`,
        hovertext: why,
        showarrow: false,
        font: { size: 11, color: c.text2 },
      });
    }
    if (!panelHasData[p]) {
      annotations.push({ xref: 'paper', yref: 'paper', x: 0.5, y: (dom[0] + dom[1]) / 2, text: 'No data for this period', hovertext: why || undefined, showarrow: false, font: { size: 11, color: c.text2 } });
    }
  });
  if (!hasObs && view !== 'abs') {
    annotations.push({ xref: 'paper', yref: 'paper', x: 0.5, y: (mainDom[0] + mainDom[1]) / 2, text: 'No observed data for this period', showarrow: false, font: { size: 14, color: c.text2 } });
  }

  const axisCommon = {
    gridcolor: c.grid,
    linecolor: c.axis,
    zerolinecolor: c.axis,
    tickfont: { color: c.text2, size: 11 },
    title: { font: { color: c.text2, size: 12 } },
    automargin: true,
  };
  const mainTitle = {
    abs: `Water level (${unitsLabel}${m.obsDatum ? ' ' + m.obsDatum : ''})`,
    diff: `ΔH: observed − tide only (${unitsLabel})`,
    change: manual ? `Change over ${lagText} (${unitsLabel})` : `Change from previous cycle (${unitsLabel})`,
  }[view];
  const layout = {
    height: geo.height,
    margin: { l: narrow ? 52 : 70, r: narrow ? 8 : 16, t: geo.top, b: geo.bottom },
    paper_bgcolor: c.surface,
    plot_bgcolor: c.surface,
    font: { family: c.font, color: c.text2, size: 12 },
    hovermode: 'x unified',
    // One tooltip lists every panel's value at the hovered time (stacked subplots share x).
    hoversubplots: 'axis',
    hoverlabel: { bgcolor: c.surface, bordercolor: c.axis, font: { color: c.text, size: 12 } },
    showlegend: true,
    legend: narrow
      ? { orientation: 'h', x: 0, xanchor: 'left', y: -0.02, yanchor: 'top', font: { size: 10, color: c.text2 }, itemheight: 16, tracegroupgap: 0 }
      : { orientation: 'v', x: 1.01, xanchor: 'left', y: 1, yanchor: 'top', font: { size: 11, color: c.text2 }, tracegroupgap: 4 },
    xaxis: {
      ...axisCommon,
      type: 'date',
      anchor: panelKeys.length ? 'y' + (panelKeys.length + 1) : 'y',
      range: [xs(m.windowStart - 20 * MINUTE), xs(m.windowEnd + 20 * MINUTE)],
      hoverformat: '%a %b %-d, %-I:%M %p',
      showspikes: true,
      spikemode: 'across',
      spikesnap: 'cursor',
      spikethickness: 1,
      spikedash: 'solid',
      spikecolor: c.text2,
      tickformatstops: [
        { dtickrange: [null, 4 * HOUR], value: '%-I:%M %p\n%a %b %-d' },
        { dtickrange: [4 * HOUR, 24 * HOUR], value: '%-I %p\n%a %b %-d' },
        { dtickrange: [24 * HOUR, null], value: '%a %b %-d' },
      ],
    },
    yaxis: { ...axisCommon, domain: geo.domains[0], title: { ...axisCommon.title, text: mainTitle }, zeroline: false },
    shapes,
    annotations,
    uirevision: o.uirevision,
  };
  if (moonAxis) {
    // A lane for the moon icons: no scale, ticks or grid.
    layout['yaxis' + moonAxis.slice(1)] = { domain: geo.strip, range: [0, 1], fixedrange: true, visible: false };
  }
  panelKeys.forEach((key, p) => {
    const first = covs.find((cv) => panelKeyOf(cv) === key);
    layout['yaxis' + (p + 2)] = {
      ...axisCommon,
      domain: geo.domains[p + 1],
      title: { ...axisCommon.title, text: (COV_TITLES[key] || ((d) => d.label))(first.def) },
      zeroline: false,
      nticks: 4,
      showticklabels: panelHasData[p],
    };
  });
  if (narrow) {
    // The legend sits below the plot, one entry per row: make room for all of it without
    // squeezing the panels.
    // Plotly wraps a horizontal legend onto as many rows as it needs: estimate them from the
    // entry widths (symbol + text at 10 px) so the space fits on phones and tablets alike.
    const avail = Math.max(200, (o.width || 360) - 60);
    let rows = 0;
    let used = avail;
    for (const t of traces) {
      if (t.showlegend === false) continue;
      const w = 50 + 5.6 * String(t.name || '').length;
      if (used + w > avail) { rows++; used = 0; }
      used += w;
    }
    const legendH = 19 * rows + 12;
    const tickRoom = 34; // the two-line date labels under the time axis
    layout.margin.b = geo.bottom + legendH + tickRoom;
    layout.height = geo.height + legendH + tickRoom;
    const plotAreaH = layout.height - layout.margin.t - layout.margin.b;
    layout.legend.y = -tickRoom / plotAreaH;
  }
  if (touch) {
    // Touch screens: a drag pans sideways only (vertical swipes scroll the page) and nothing
    // zooms by gesture; the zoom buttons above the plot set the range instead.
    layout.dragmode = 'pan';
    for (const k of Object.keys(layout)) if (k.startsWith('yaxis')) layout[k].fixedrange = true;
  }
  // Plotly's autorange ignores marker text, so the HHW/LLW labels at the extremes would spill
  // outside their panel, and the anomaly's label would cover its line. Set those ranges
  // ourselves.
  const ext = dataExtents(traces, layout.xaxis.range[0], layout.xaxis.range[1]);
  const mainExt = ext.y;
  if (mainExt) {
    // Difference views keep their zero line in sight.
    if (view !== 'abs') Object.assign(mainExt, { lo: Math.min(mainExt.lo, 0), hi: Math.max(mainExt.hi, 0) });
    layout.yaxis.range = paddedRange(mainExt);
  }
  panelKeys.forEach((key, p) => {
    const e = ext['y' + (p + 2)];
    if (e && (e.text || e.labelled)) layout['yaxis' + (p + 2)].range = paddedRange(e);
  });
  return { traces, layout };
}

/** Line breaks (Plotly's <br>) so a hover explanation stays narrow. */
function wrapText(s, width = 64) {
  const lines = [];
  let cur = '';
  for (const w of String(s).split(/\s+/)) {
    if (cur && cur.length + 1 + w.length > width) {
      lines.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) lines.push(cur);
  return lines.join('<br>');
}

/**
 * Moon phases in a strip above the main panel: an icon at each new moon, first quarter, full
 * moon and last quarter in the plotted range, a dashed line down through the panels, and the
 * name and time on hover. With none in the range, the quarters either side are named at the
 * strip's ends.
 */
function addMoon({ m, tz, xs, c, r0, r1, pxPerMs, plotW, axis, dom, traces, shapes, annotations }) {
  const quarters = moonPhases(r0, r1);
  const hover = (q) => `${q.name} · ${fmtDateTime(q.t, tz)}<br>${q.tides[0].toUpperCase()}${q.tides.slice(1)}`;
  const mid = (dom[0] + dom[1]) / 2;
  annotations.push({ xref: 'paper', yref: 'paper', x: 0, xanchor: 'right', xshift: -6, y: mid, yanchor: 'middle', text: 'Moon', showarrow: false, font: { size: 11, color: c.text2 } });
  traces.push({
    type: 'scatter',
    mode: 'markers',
    name: 'Moon phase',
    uid: 'moon',
    x: quarters.length ? quarters.map((q) => xs(q.t)) : [xs(m.windowStart)],
    y: quarters.length ? quarters.map(() => 0.5) : [null],
    yaxis: axis,
    marker: { size: 2 * MOON_R + 6, color: 'rgba(0,0,0,0)' },
    customdata: quarters.map(hover),
    hovertemplate: '%{customdata}<extra></extra>',
    hoverinfo: quarters.length ? undefined : 'skip',
    showlegend: false,
  });
  // Names beside the icons when they have room.
  const room = quarters.every((q, i) => i === 0 || (q.t - quarters[i - 1].t) * pxPerMs > 130);
  for (const q of quarters) {
    shapes.push({ type: 'line', xref: 'x', yref: 'paper', x0: xs(q.t), x1: xs(q.t), y0: 0, y1: dom[0], line: { color: c.text2, width: 1, dash: 'dash' }, opacity: 0.45, layer: 'below' });
    shapes.push(...moonIcon(q.phase, xs(q.t), 0.5, 'x', axis, c));
    if (!room) continue;
    const right = (r1 - q.t) * pxPerMs > 95;
    annotations.push({
      xref: 'x',
      yref: axis,
      x: xs(q.t),
      y: 0.5,
      xanchor: right ? 'left' : 'right',
      xshift: right ? MOON_R + 4 : -(MOON_R + 4),
      yanchor: 'middle',
      text: q.name,
      hovertext: hover(q),
      showarrow: false,
      font: { size: 10, color: c.text2 },
    });
  }
  if (quarters.length) return;
  const { prev } = moonPhasesAround(r0);
  const { next } = moonPhasesAround(r1);
  const ends = [
    [prev, 0, 'left'],
    [next, 1, 'right'],
  ];
  for (const [q, x, side] of ends) {
    if (!q) continue;
    const left = side === 'left';
    shapes.push(...moonIcon(q.phase, x, 0.5, 'paper', axis, c).map((sh) => ({ ...sh, x0: sh.x0 + (left ? MOON_R + 1 : -MOON_R - 1), x1: sh.x1 + (left ? MOON_R + 1 : -MOON_R - 1), ...(sh.path ? { path: shiftPath(sh.path, left ? MOON_R + 1 : -MOON_R - 1) } : {}) })));
    annotations.push({
      xref: 'paper',
      yref: axis,
      x,
      y: 0.5,
      xanchor: side,
      xshift: left ? 2 * MOON_R + 6 : -(2 * MOON_R + 6),
      yanchor: 'middle',
      text: `${q.name}, ${plotW < 600 ? fmtShortDate(q.t, tz) : fmtDateTime(q.t, tz)}`,
      hovertext: `${left ? 'Before' : 'After'} the plotted range: ${hover(q)}`,
      showarrow: false,
      font: { size: 10, color: c.text2 },
    });
  }
}

/** Move every x coordinate of a pixel-mode path by dx. */
function shiftPath(path, dx) {
  return path.replace(/(-?[\d.]+),(-?[\d.]+)/g, (_, x, y) => `${Math.round((Number(x) + dx) * 100) / 100},${y}`);
}

/**
 * Data extent of the shown traces on each y-axis between wall strings x0 and x1
 * (compared as text). `text` notes an axis carrying text labels on its markers, `labelled`
 * one with a label in its top left corner.
 */
function dataExtents(traces, x0, x1) {
  const ext = {};
  for (const tr of traces) {
    if (tr.visible === false || tr.visible === 'legendonly' || !tr.x || !tr.y || tr.uid === 'moon') continue;
    const ax = tr.yaxis || 'y';
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < tr.x.length; i++) {
      const x = tr.x[i];
      const y = tr.y[i];
      if (y == null || !Number.isFinite(y) || x < x0 || x > x1) continue;
      if (y < lo) lo = y;
      if (y > hi) hi = y;
    }
    if (lo > hi) continue;
    const e = ext[ax] || { lo: Infinity, hi: -Infinity, text: false, labelled: false };
    e.lo = Math.min(e.lo, lo);
    e.hi = Math.max(e.hi, hi);
    if (String(tr.mode || '').includes('text')) e.text = true;
    if (tr.meta === 'labelled') e.labelled = true;
    ext[ax] = e;
  }
  return ext;
}

/**
 * Padded axis range: extra room above and below when markers carry labels (HHW, LLW…), and
 * above for a panel label (about a fifth of the panel, clear of the line).
 */
function paddedRange({ lo, hi, text, labelled }) {
  const span = Math.max(hi - lo, 0.1);
  if (labelled) return [lo - span * 0.1, hi + span * 0.32];
  return text ? [lo - span * 0.16, hi + span * 0.2] : [lo - span * 0.1, hi + span * 0.1];
}

/** Plotly relayout update: y-ranges for all axes that fit the data between x0 and x1. */
export function fitYRanges(gd, x0, x1) {
  const out = {};
  for (const [ax, e] of Object.entries(dataExtents(gd.data, x0, x1))) {
    const key = ax === 'y' ? 'yaxis' : 'yaxis' + ax.slice(1);
    out[key + '.range'] = paddedRange(e);
  }
  return out;
}
