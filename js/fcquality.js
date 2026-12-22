// Forecast quality: CNRFC's Delta Tide Forecast bulletin (RVFSAC) against the observed water level.
//
// The bulletin lists, for each Delta point, the times and heights of the forecast highs and lows
// for about 2.5 days. Every bulletin since 2015 (at least) is kept by the Iowa Environmental
// Mesonet, which a web page can read. For each forecast high/low we find the observed one near it
// and work out the error in height and time, against the lead time (target − issue time).
// Page-free; the Forecasting tab draws the results (js/forecastpage.js).

import { HOUR, MINUTE, zonedToEpoch } from './time.js';
import { lowerBound, upperBound } from './tides.js';

export const BULLETIN_PIL = 'RVFSAC';
export const BULLETIN_TZ = 'America/Los_Angeles';
export const MATCH_WINDOW = 2 * HOUR; // observed extreme searched within ± this of the forecast time
export const SMOOTH_HALF = 30 * MINUTE; // observed series smoothed over ± this before taking extremes
export const LEAD_BINS = [
  [0, 12],
  [12, 24],
  [24, 36],
  [36, 48],
  [48, 72],
];

const MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
const to24 = (h, ap) => (h % 12) + (ap === 'PM' ? 12 : 0);

/** Iowa Environmental Mesonet URL for all RVFSAC bulletins issued from day0 to day1 (YYYY-MM-DD, end exclusive). */
export function bulletinUrl(day0, day1) {
  const q = new URLSearchParams({ pil: BULLETIN_PIL, sdate: day0, edate: day1, limit: '9999', fmt: 'text' });
  return `https://mesonet.agron.iastate.edu/cgi-bin/afos/retrieve.py?${q}`;
}

/**
 * Parse one or more RVFSAC bulletins (as served by the IEM, concatenated) and return the forecast
 * highs and lows for one point: [{ issued, extremes: [{ t, v, kind: 'H'|'L' }] }], sorted by issue
 * time, one entry per issue time.
 */
export function parseBulletins(text, id = 'MLIC1') {
  const byIssue = new Map();
  for (const prod of String(text).split(/(?=^FGUS\d\d KRSA )/m)) {
    const lines = prod.split(/\r?\n/);
    const iss = lines.map((l) => l.match(/^(\d{3,4}) (AM|PM) P[A-Z]T \w{3} (\w{3}) (\d{1,2}) (\d{4})/)).find(Boolean);
    if (!iss) continue;
    const [, hm, ap, mon, day, year] = iss;
    const issued = zonedToEpoch(+year, MON[mon], +day, to24(Number(hm.slice(0, -2)), ap), Number(hm.slice(-2)), BULLETIN_TZ);
    const start = lines.findIndex((l) => l.includes(`[${id}]`));
    if (start < 0 || !Number.isFinite(issued)) continue;
    const right = lines[start].indexOf(`[${id}]`) >= 20; // two columns per block
    const pts = [];
    let date = null;
    for (let i = start + 1; i < lines.length; i++) {
      const l = lines[i];
      if (!l.trim() || l.includes('[')) break;
      const half = right ? l.slice(28) : l.slice(0, 28);
      const dm = half.match(/^\s*[A-Z]{3} (\d{2})\/(\d{2})/);
      if (dm) {
        const m = +dm[1];
        const y = m < MON[mon] - 6 ? +year + 1 : m > MON[mon] + 6 ? +year - 1 : +year; // year turns over
        date = [y, m, +dm[2]];
        continue;
      }
      const vm = half.match(/^\s*(\d{1,2})\s+(\d{2})\s+(AM|PM)\s+(-?\d+\.\d+)/);
      if (vm && date) pts.push({ t: zonedToEpoch(date[0], date[1], date[2], to24(+vm[1], vm[3]), +vm[2], BULLETIN_TZ), v: +vm[4] });
    }
    if (!pts.length) continue;
    pts.sort((a, b) => a.t - b.t);
    pts.forEach((p, k) => {
      const nb = pts[k + 1] || pts[k - 1];
      p.kind = !nb || p.v >= nb.v ? 'H' : 'L';
    });
    byIssue.set(issued, { issued, extremes: pts }); // a corrected bulletin replaces the first
  }
  return [...byIssue.values()].sort((a, b) => a.issued - b.issued);
}

/** Mean of the series over [t − half, t + half]; NaN without samples. */
function smoothAt(s, t, half) {
  const i0 = lowerBound(s.t, t - half);
  const i1 = upperBound(s.t, t + half);
  let sum = 0;
  for (let i = i0; i < i1; i++) sum += s.v[i];
  return i1 > i0 ? sum / (i1 - i0) : NaN;
}

/** Observed high (kind 'H') or low near time t: the extreme of the smoothed series within ± window. */
export function observedExtreme(obs, t, kind, { window = MATCH_WINDOW, half = SMOOTH_HALF } = {}) {
  const i0 = lowerBound(obs.t, t - window);
  const i1 = upperBound(obs.t, t + window);
  if (i1 - i0 < 3) return null;
  // The extreme must lie inside the window, not on its edge (else the real one is outside it).
  let best = null;
  for (let i = i0; i < i1; i++) {
    const v = smoothAt(obs, obs.t[i], half);
    if (!Number.isFinite(v)) continue;
    if (!best || (kind === 'H' ? v > best.v : v < best.v)) best = { t: obs.t[i], v, i };
  }
  if (!best || best.i === i0 || best.i === i1 - 1) return null;
  return { t: best.t, v: best.v };
}

/**
 * Every forecast high/low matched with the observed one. Returns rows
 * { issued, kind, fcT, fc, obsT, obs, err (ft, forecast − observed), dtMin (forecast − observed
 * time, minutes), lead (hours, forecast time − issue time) }; forecasts without an observed match
 * (in the future, or a gap in the data) are left out.
 */
export function matchForecasts(bulletins, obs, opts = {}) {
  const rows = [];
  for (const b of bulletins) {
    for (const e of b.extremes) {
      const o = observedExtreme(obs, e.t, e.kind, opts);
      if (!o) continue;
      rows.push({ issued: b.issued, kind: e.kind, fcT: e.t, fc: e.v, obsT: o.t, obs: o.v, err: e.v - o.v, dtMin: (e.t - o.t) / MINUTE, lead: (e.t - b.issued) / HOUR });
    }
  }
  return rows;
}

/**
 * Group matched rows by the observed high/low they forecast (same kind, observed times within an
 * hour): [{ kind, obsT, obs, rows (by issue time) }], sorted by time. This is each target's
 * forecast history.
 */
export function groupTargets(rows) {
  const groups = [];
  for (const r of [...rows].sort((a, b) => a.obsT - b.obsT)) {
    const g = groups.find((x) => x.kind === r.kind && Math.abs(x.obsT - r.obsT) <= HOUR);
    if (g) g.rows.push(r);
    else groups.push({ kind: r.kind, obsT: r.obsT, obs: r.obs, rows: [r] });
  }
  for (const g of groups) g.rows.sort((a, b) => a.issued - b.issued);
  return groups.sort((a, b) => a.obsT - b.obsT);
}

/** Count, bias (mean error) and mean absolute error of height and timing errors for a set of rows. */
export function stats(rows) {
  const n = rows.length;
  if (!n) return { n: 0, bias: NaN, mae: NaN, dtBias: NaN, dtMae: NaN, maxAbs: NaN, worst: null };
  let s = 0, a = 0, ds = 0, da = 0;
  let worst = rows[0];
  for (const r of rows) {
    if (Math.abs(r.err) > Math.abs(worst.err)) worst = r;
    s += r.err;
    a += Math.abs(r.err);
    ds += r.dtMin;
    da += Math.abs(r.dtMin);
  }
  return { n, bias: s / n, mae: a / n, dtBias: ds / n, dtMae: da / n, maxAbs: Math.abs(worst.err), worst };
}

/**
 * Stretches when the forecast stayed off: walking through the observed highs and lows in time
 * and taking for each the latest forecast made for it (shortest lead), a run of consecutive ones
 * all off by at least `threshold` ft in the same direction. Returns
 * [{ start, end, hours, n, sign (+1 too high, −1 too low), maxErr, meanErr }], longest first.
 */
export function missEpisodes(groups, threshold = 0.3) {
  const pts = groups
    .map((g) => {
      const r = g.rows.reduce((a, b) => (b.lead < a.lead ? b : a));
      return { t: g.obsT, err: r.err };
    })
    .sort((a, b) => a.t - b.t);
  const out = [];
  let run = null;
  const close = () => {
    if (run) {
      const errs = run.errs;
      out.push({ start: run.start, end: run.end, hours: (run.end - run.start) / HOUR, n: errs.length, sign: run.sign, maxErr: errs.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a)), meanErr: errs.reduce((a, b) => a + b, 0) / errs.length });
    }
    run = null;
  };
  for (const p of pts) {
    const sign = p.err >= threshold ? 1 : p.err <= -threshold ? -1 : 0;
    // A gap of more than 14 h (a missing high or low) also ends a run.
    if (run && (sign !== run.sign || p.t - run.end > 14 * HOUR)) close();
    if (!sign) continue;
    if (!run) run = { start: p.t, end: p.t, sign, errs: [] };
    run.end = p.t;
    run.errs.push(p.err);
  }
  close();
  return out.sort((a, b) => b.hours - a.hours || Math.abs(b.maxErr) - Math.abs(a.maxErr));
}

/** Statistics per lead-time bin, for highs and lows apart: [{ bin: [h0, h1], H: stats, L: stats }]. */
export function statsByLead(rows, bins = LEAD_BINS) {
  return bins.map(([h0, h1]) => {
    const inBin = rows.filter((r) => r.lead >= h0 && r.lead < h1);
    return { bin: [h0, h1], H: stats(inBin.filter((r) => r.kind === 'H')), L: stats(inBin.filter((r) => r.kind === 'L')) };
  });
}
