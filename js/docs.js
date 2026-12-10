// Documentation tab: the parts that depend on the sites and the current view — links to
// the agencies' pages and raw data for the plotted window, with the app's values beside
// them, and a table of every site's sources. Built with DOM APIs and textContent.

import { obsSourceLabel, datumName } from './config.js';
import { fmtDateTime, fmtDate, fmtTime, DAY } from './time.js';
import { signed } from './analysis.js';
import { EVENT_NAMES } from './tides.js';
import * as L from './links.js';

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function a(href, text) {
  const x = el('a', null, text);
  x.href = href;
  x.target = '_blank';
  x.rel = 'noopener';
  return x;
}

const num = (v, dec = 2, units = 'ft') => (Number.isFinite(v) ? `${v.toFixed(dec)} ${units}` : '—');

function item(what, value, links) {
  const li = el('li');
  li.append(el('span', 'verify-what', what));
  if (value) li.append(document.createTextNode(' · '), el('span', 'verify-value', value));
  if (links.length) {
    const row = el('div', 'verify-links');
    for (const [href, text] of links) row.append(a(href, text));
    li.append(row);
  }
  return li;
}

/** The predicted highs and lows in the plotted range: as published, and as aligned when shifted. */
function highsLowsTable(events, m, tz) {
  const aligned = m.offset.value !== 0;
  const datum = datumName(m.site.noaa.datum);
  const cols = [
    ['Tide', ''],
    ['Date', ''],
    ['Time', 'num'],
    [`As published (ft ${datum})`, 'num'],
  ];
  if (aligned) cols.push([`Aligned, ${signed(m.offset.value)} ft (ft)`, 'num']);
  const head = el('tr');
  for (const [label, cls] of cols) {
    const th = el('th', cls || null, label);
    th.scope = 'col';
    head.append(th);
  }
  const thead = el('thead');
  thead.append(head);
  const tbody = el('tbody');
  for (const e of events) {
    const tr = el('tr');
    const th = el('th', null, e.type);
    th.scope = 'row';
    th.title = EVENT_NAMES[e.type] || '';
    tr.append(th, el('td', 'nowrap', fmtDate(e.t, tz)), el('td', 'num', fmtTime(e.t, tz)), el('td', 'num', e.published.toFixed(2)));
    if (aligned) tr.append(el('td', 'num', e.v.toFixed(2)));
    tbody.append(tr);
  }
  const table = el('table', 'data-table compact');
  table.append(thead, tbody);
  const wrap = el('div', 'table-wrap verify-table');
  wrap.append(table);
  return wrap;
}

function covariateItem(c, t0, t1, m) {
  const li = covariateLinks(c, t0, t1);
  // Which water level anomaly is shown (the site's own or the alternative site's), and why.
  if (c.key === 'anomaly' && m.anomaly) li.append(el('p', 'muted small', m.anomaly.why));
  return li;
}

function covariateLinks(c, t0, t1) {
  const d = c.def;
  const dec = d.decimals ?? 1;
  const value = `at the time of interest ${num(c.atT, dec, d.units)}`;
  const what = `${d.label}: ${d.source}${d.fallbackNote ? ` (${d.fallbackNote})` : ''}`;
  switch (d.kind) {
    case 'noaa-met':
    case 'noaa-wind': {
      const product = d.kind === 'noaa-wind' ? 'wind' : d.product;
      return item(what, value, [
        [L.noaaApiCsvUrl(product, d.station, t0, t1), 'raw data for this window (CSV)'],
        [L.noaaStationUrl(d.station), `NOAA ${d.station} station page`],
      ]);
    }
    case 'noaa-surge':
      return item(what, value, [
        [L.noaaWaterLevelsPageUrl(d.station, d.datum, t0, t1), 'NOAA water-level page (observed with predictions)'],
        [L.noaaApiCsvUrl('water_level', d.station, t0, t1, { datum: d.datum }), 'observed (CSV)'],
        [L.noaaApiCsvUrl('predictions', d.station, t0, t1, { datum: d.datum, interval: '6' }), 'predicted (CSV)'],
      ]);
    case 'gauge-anomaly':
      return item(what, `${value}; computed from the observed and predicted series above`, []);
    case 'cdec': {
      const from = d.step ? t0 - 3 * DAY : t0;
      return item(what, value, [
        [L.cdecQueryUrl(d.station, from, Math.min(t1, Date.now())), `CDEC ${d.station} page for this window`],
        [L.cdecCsvUrl(d, from, t1), 'raw data (CSV)'],
      ]);
    }
    case 'cdec-wind':
      return item(what, value, [
        [L.cdecQueryUrl(d.station, t0, Math.min(t1, Date.now())), `CDEC ${d.station} page for this window`],
        [L.cdecCsvUrl({ station: d.station, sensor: d.speedSensor, dur: d.dur }, t0, t1), 'raw wind speed (CSV)'],
      ]);
    default:
      return item(what, value, []);
  }
}

/**
 * "Check this view": the sources of everything in the current plot, for its window, with
 * the app's values at the time of interest.
 */
export function renderVerify(box, m, tz) {
  box.replaceChildren();
  if (!m) {
    box.append(el('p', 'muted', 'Load a site in the Explorer first.'));
    return;
  }
  const site = m.site;
  const t0 = m.windowStart;
  const t1 = m.windowEnd;
  const lastObs = Math.min(t1, Date.now());
  const now = m.moments[0];
  const published = now.pred - m.offset.value;

  const intro = el('p');
  intro.append(
    `${site.name}: the plotted window runs from ${fmtDateTime(t0, tz)} to ${fmtDateTime(t1, tz)}; the time of interest is ${fmtDateTime(m.T, tz)}. ` +
      'Agency pages show Pacific time (PST/PDT). The raw-data links ask the same services for the same window and return CSV.',
  );
  box.append(intro);

  const ul = el('ul', 'verify-list');
  const o = site.obs;
  const obsValue = Number.isFinite(m.obsAtT) ? `at the time of interest ${num(m.obsAtT)}` : 'no reading at the time of interest';
  if (o && o.source === 'cdec') {
    ul.append(
      item(`Observed: CDEC ${o.station} ${o.label} (sensor ${o.sensor}, ${o.datum})`, obsValue, [
        [L.cdecQueryUrl(o.station, t0, lastObs), `CDEC ${o.station} page for this window`],
        [L.cdecStationUrl(o.station), 'station information'],
        [L.cdecCsvUrl(o, t0, t1), 'raw data (the CSV the app requests)'],
      ]),
    );
  } else if (o && o.source === 'noaa') {
    ul.append(
      item(`Observed: NOAA ${o.station} water level (${datumName(o.datum)})`, obsValue, [
        [L.noaaWaterLevelsPageUrl(o.station, o.datum, t0, t1), 'NOAA water-level page for these dates'],
        [L.noaaApiCsvUrl('water_level', o.station, t0, t1, { datum: o.datum }), 'raw 6-minute data (CSV)'],
        [L.noaaStationUrl(o.station), 'station page'],
      ]),
    );
  } else {
    ul.append(item('Observed', 'none: this site shows predictions only', []));
  }

  const p = site.noaa;
  let predValue = `at the time of interest ${num(published)} as published`;
  if (m.offset.value !== 0) predValue += `, ${num(now.pred)} after the ${signed(m.offset.value)} ft alignment`;
  const predLinks = [[L.noaaPredictionsPageUrl(p.station, p.datum, t0, t1), 'NOAA predictions page for these dates']];
  if (!m.hiloOnly) predLinks.push([L.noaaApiCsvUrl('predictions', p.station, t0, t1, { datum: p.datum, interval: '6' }), 'raw 6-minute predictions (CSV)']);
  predLinks.push([L.noaaApiCsvUrl('predictions', p.station, t0, t1, { datum: p.datum, interval: 'hilo' }), 'raw highs and lows (CSV)']);
  predLinks.push([L.noaaDatumsUrl(p.station), 'datums']);
  ul.append(item(`Predicted: NOAA ${p.station}${p.name ? ' ' + p.name : ''} (${datumName(p.datum)})${m.hiloOnly ? ', highs and lows only' : ''}`, predValue, predLinks));

  const events = m.tideEvents.filter((e) => Number.isFinite(e.published));
  if (events.length) {
    const li = item('Predicted highs and lows in the plotted range', m.offset.value !== 0 ? 'as published by NOAA, and after the alignment' : 'as published by NOAA', []);
    li.append(highsLowsTable(events, m, tz));
    ul.append(li);
  }

  const datumLinks = (site.datumOffset && site.datumOffset.stations ? site.datumOffset.stations : [p.station]).map((id) => [L.noaaDatumsUrl(id), `NOAA ${id} datums`]);
  ul.append(item('Alignment', `predictions ${m.offset.label}${m.offset.note ? '. ' + m.offset.note : ''}`, datumLinks));

  for (const c of m.covariates) ul.append(covariateItem(c, t0, lastObs, m));
  box.append(ul);
}

function stationLinks(site) {
  const seen = new Map();
  const add = (d) => {
    if (!d) return;
    if (d.kind === 'cdec' || d.kind === 'cdec-wind') seen.set('CDEC ' + d.station, L.cdecQueryUrl(d.station));
    else if (d.station) seen.set('NOAA ' + d.station, L.noaaStationUrl(d.station));
    add(d.fallback);
  };
  for (const d of Object.values(site.covariates || {})) if (d.kind !== 'gauge-anomaly') add(d);
  return [...seen.entries()];
}

/** Every site with links to its observed source, prediction station and covariate stations. */
export function renderSites(box, sites) {
  const wrap = el('div', 'table-wrap');
  const table = el('table', 'data-table');
  const head = el('tr');
  for (const h of ['Site', 'Observed', 'Predictions', 'Datum conversion', 'Covariate stations']) {
    const th = el('th', null, h);
    th.scope = 'col';
    head.append(th);
  }
  const thead = el('thead');
  thead.append(head);
  const tbody = el('tbody');
  for (const s of sites) {
    const tr = el('tr');
    const name = el('th', null, s.name);
    name.scope = 'row';
    name.append(el('span', 'sub', s.longName));
    const obs = el('td');
    if (s.obs && s.obs.source === 'cdec') {
      obs.append(a(L.cdecQueryUrl(s.obs.station), `CDEC ${s.obs.station}`), document.createTextNode(` ${s.obs.label} · `), a(L.cdecStationUrl(s.obs.station), 'info'));
    } else if (s.obs && s.obs.source === 'noaa') {
      obs.append(a(L.noaaWaterLevelsPageUrl(s.obs.station, s.obs.datum), obsSourceLabel(s)), document.createTextNode(` water level (${datumName(s.obs.datum)})`));
    } else obs.textContent = 'none (predictions only)';
    const pred = el('td');
    pred.append(
      a(L.noaaPredictionsPageUrl(s.noaa.station, s.noaa.datum), `NOAA ${s.noaa.station}`),
      document.createTextNode(`${s.noaa.name ? ' ' + s.noaa.name : ''} (${datumName(s.noaa.datum)}) · `),
      a(L.noaaDatumsUrl(s.noaa.station), 'datums'),
    );
    const datum = el('td', null, s.datumOffset ? s.datumOffset.label : 'none known: “match observed mean”');
    const covs = el('td');
    stationLinks(s).forEach(([label, href], i) => {
      if (i) covs.append(document.createTextNode(', '));
      covs.append(a(href, label));
    });
    tr.append(name, obs, pred, datum, covs);
    tbody.append(tr);
  }
  table.append(thead, tbody);
  wrap.append(table);
  box.replaceChildren(wrap);
}
