// Forecasting tab: the calculations, with no page or network code (tests/forecast.test.mjs).
//
// Three parts, for Van Sickle Island (the Mallard Island gauge) first:
//  1. Water level: the CNRFC forecast for the gauge (NWS NWPS), compared with NOAA's predicted
//     tide and the flooding level.
//  2. Weather: lows over the North Pacific in a 5° grid of sea-level pressure forecasts
//     (Open-Meteo, GFS and ECMWF), and whether high pressure sits between a low and the site.
//  3. Reservoirs: releases below the main dams (CDEC), moved forward by their travel time to
//     the Delta, as shares of the net Delta outflow and of its effect on the water level; what
//     the releases do not account for is "unexplained".

import { DAY, HOUR, localDateString } from './time.js';
import { REPORT, FT_PER_M, M3S_PER_CFS, outflowEffectFt, pressureEffectFt } from './mechanisms.js';

/** The site the tab covers, and how the report's coefficients carry over to it. */
export const VAN_SICKLE = {
  siteId: 'MAL',
  nwps: 'MLIC1',
  name: 'Van Sickle Island',
  gauge: 'Mallard Island',
  lat: 38.059,
  lon: -121.878,
  // Mechanisms tab, Mallard Island: San Francisco pressure × 0.89 × 0.98; outflow × 0.98.
  pressureFactor: REPORT.factorSfToPc * REPORT.factorPcToMal,
  outflowFactor: REPORT.factorPcToMal,
  floodFt: REPORT.floodObservedNavd88M * FT_PER_M,
};

/** Status levels shared by the whole tab: colour and word. */
export const LEVELS = [
  { key: 'low', word: 'Low' },
  { key: 'elevated', word: 'Elevated' },
  { key: 'high', word: 'High' },
];

/** A forecast high water this close below the flooding level (ft) is "elevated". */
export const FLOOD_MARGIN_FT = 0.5;

// ---------------------------------------------------------------------------
// Reservoirs
// ---------------------------------------------------------------------------

/**
 * The main reservoirs upstream of the Delta. `release` is the CDEC series just below the dam
 * complex, i.e. the water sent down the river (not the dam's own outflow where that goes into a
 * forebay or canals). `lagDays`: rounded flood-wave travel time from that gauge to where the
 * river enters the Delta (Freeport, Vernalis, or the Mokelumne at the Delta), from the FloodSafe
 * California travel-time map (DWR 2016) and Lawniczak (2020); about ±1 day, shorter at high flow.
 */
export const RESERVOIRS = [
  { key: 'SHA', name: 'Shasta', river: 'Sacramento', capacityAf: 4552000, release: { station: 'KES', sensor: 23, dur: 'D', name: 'Keswick Reservoir outflow' }, lagDays: 3, enters: 'Freeport' },
  { key: 'ORO', name: 'Oroville', river: 'Feather', capacityAf: 3537577, release: { station: 'GRL', sensor: 20, dur: 'H', name: 'Feather River near Gridley' }, lagDays: 1, enters: 'Freeport' },
  {
    key: 'BUL',
    name: 'New Bullards Bar',
    river: 'Yuba',
    capacityAf: 966103,
    release: { station: 'MRY', sensor: 20, dur: 'E', name: 'Yuba River near Marysville' },
    lagDays: 1,
    enters: 'Freeport',
    note: 'The gauge also carries the Yuba’s uncontrolled tributaries below the dam.',
  },
  { key: 'FOL', name: 'Folsom', river: 'American', capacityAf: 977000, release: { station: 'NAT', sensor: 23, dur: 'D', name: 'Lake Natoma (Nimbus Dam) outflow' }, lagDays: 0.5, enters: 'Freeport' },
  { key: 'CMN', name: 'Camanche', river: 'Mokelumne', capacityAf: 417120, release: { station: 'CMN', sensor: 23, dur: 'D', name: 'Camanche Reservoir outflow' }, lagDays: 1, enters: 'the eastern Delta' },
  { key: 'NML', name: 'New Melones', river: 'Stanislaus', capacityAf: 2400000, release: { station: 'OBB', sensor: 20, dur: 'H', name: 'Stanislaus River at Orange Blossom Bridge' }, lagDays: 1, enters: 'Vernalis' },
  {
    key: 'DNP',
    name: 'Don Pedro',
    river: 'Tuolumne',
    capacityAf: 2030000,
    release: { station: 'MOD', sensor: 20, dur: 'H', name: 'Tuolumne River at Modesto' },
    lagDays: 1,
    enters: 'Vernalis',
    note: 'The gauge also carries Dry Creek, which joins at Modesto.',
  },
  { key: 'EXC', name: 'McClure (Exchequer)', river: 'Merced', capacityAf: 1024600, release: { station: 'MST', sensor: 20, dur: 'H', name: 'Merced River near Stevinson' }, lagDays: 2, enters: 'Vernalis' },
  { key: 'MIL', name: 'Millerton (Friant)', river: 'San Joaquin', capacityAf: 520500, release: { station: 'SJF', sensor: 20, dur: 'E', name: 'San Joaquin River below Friant' }, lagDays: 7, enters: 'Vernalis' },
];

/** Water from the Delta inflow points reaches Van Sickle Island in about this much more time. */
export const DELTA_TO_SITE_DAYS = 0.5;

/** Delta outflow below which the report finds no effect on the water level (600 m³/s). */
export const OUTFLOW_THRESHOLD_CFS = REPORT.outflowThreshold / M3S_PER_CFS;

export const DELTA_OUTFLOW = { station: 'DTO', sensor: 23, dur: 'D', name: 'Net Delta outflow index' };
export const STORAGE_SENSOR = 15;
export const TOC_SENSOR = 94; // top of conservation: the storage allowed under the flood-control rules

/** Every CDEC series the tab reads (the static site's snapshot includes them). */
export function forecastCdecSeries() {
  const list = [{ station: DELTA_OUTFLOW.station, sensor: DELTA_OUTFLOW.sensor, dur: 'D' }];
  for (const r of RESERVOIRS) {
    list.push({ station: r.key, sensor: STORAGE_SENSOR, dur: 'D' });
    list.push({ station: r.key, sensor: TOC_SENSOR, dur: 'D' });
    list.push({ station: r.release.station, sensor: r.release.sensor, dur: r.release.dur });
  }
  return list;
}

/** Calendar date "2026-12-15" → whole days since 1970-01-01 (a day number). */
export function dayNumber(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY;
}

export function dateOfDayNumber(n) {
  return new Date(Math.round(n) * DAY).toISOString().slice(0, 10);
}

/**
 * Daily means of a series by calendar date in time zone tz. Days with fewer than `minCount`
 * values are left out (a partly reported day of 15-minute data, for example).
 * @returns {{dn: number[], v: number[]}} sorted by day number
 */
export function dailyMeans(series, tz, minCount = 1) {
  const acc = new Map();
  for (let i = 0; i < series.length; i++) {
    const v = series.v[i];
    if (!Number.isFinite(v)) continue;
    const dn = dayNumber(localDateString(series.t[i], tz));
    const a = acc.get(dn) || [0, 0];
    a[0] += v;
    a[1]++;
    acc.set(dn, a);
  }
  const dn = [...acc.keys()].filter((k) => acc.get(k)[1] >= minCount).sort((a, b) => a - b);
  return { dn, v: dn.map((k) => acc.get(k)[0] / acc.get(k)[1]) };
}

/** Minimum number of values for a usable day, by CDEC duration code. */
export function minPerDay(dur) {
  return dur === 'E' ? 48 : dur === 'H' ? 12 : 1;
}

/**
 * Value of a daily series at a (fractional) day number, linear between days. Past the last
 * day the last value is held and `assumed` is set; before the first day, NaN.
 */
export function dailyAt(d, x) {
  const n = d.dn.length;
  if (!n || !Number.isFinite(x)) return { v: NaN, assumed: false };
  if (x > d.dn[n - 1]) return { v: d.v[n - 1], assumed: true };
  if (x < d.dn[0]) return { v: NaN, assumed: false };
  let i = 0;
  while (i < n - 1 && d.dn[i + 1] < x) i++;
  if (d.dn[i] === x || i === n - 1) return { v: d.v[i], assumed: false };
  const x0 = d.dn[i];
  const x1 = d.dn[i + 1];
  // A gap of more than 3 days is not bridged.
  if (x1 - x0 > 3) return { v: NaN, assumed: false };
  return { v: d.v[i] + ((d.v[i + 1] - d.v[i]) * (x - x0)) / (x1 - x0), assumed: false };
}

/** The value of a daily series on day dn, or on the latest day before it (within `back` days). */
export function dailyOnOrBefore(d, dn, back = 3) {
  for (let i = d.dn.length - 1; i >= 0; i--) {
    if (d.dn[i] <= dn && d.dn[i] >= dn - back) return { dn: d.dn[i], v: d.v[i] };
    if (d.dn[i] < dn - back) break;
  }
  return { dn: NaN, v: NaN };
}

/** Release of each reservoir as it reaches the Delta on day dn: the release lagDays earlier. */
export function routedRelease(res, daily, dn) {
  return dailyAt(daily, dn - res.lagDays);
}

/**
 * The water level effect of the Delta outflow Q (cfs) at the site, split in proportion to where
 * the water comes from. `parts` maps a key to cfs; what they do not account for is
 * "unexplained" (it can be negative: exports and diversions take water out).
 */
export function splitOutflowEffect(qCfs, parts, factor = VAN_SICKLE.outflowFactor) {
  const total = outflowEffectFt(qCfs) * factor;
  const known = Object.values(parts).filter(Number.isFinite);
  const sum = known.reduce((a, b) => a + b, 0);
  const out = { q: qCfs, total, sum, unexplained: qCfs - sum, shares: {}, effects: {} };
  for (const [k, v] of Object.entries(parts)) {
    out.shares[k] = Number.isFinite(v) && qCfs > 0 ? v / qCfs : NaN;
    out.effects[k] = Number.isFinite(v) && qCfs > 0 ? (total * v) / qCfs : NaN;
  }
  out.shares.unexplained = qCfs > 0 ? out.unexplained / qCfs : NaN;
  out.effects.unexplained = qCfs > 0 ? (total * out.unexplained) / qCfs : NaN;
  return out;
}

/**
 * Delta outflow ahead of the latest DTO day, by the change in the forecast inflows:
 * Q(d) = DTO(ref) + Σ [F(d) − F₀] over the inflow points (Freeport, Vernalis). F is the daily
 * mean of CNRFC's forecast and F₀ its mean over the forecast's first 24 hours, so only the
 * forecast's own change is used: observed flows at these tidal gauges are not on the same
 * footing as the (tidally averaged) forecast. Days between the latest DTO and the first forecast
 * day keep DTO(ref). Each inflow: {daily: {dn, v}, base: F₀}. NaN where an inflow has no value.
 */
export function outflowOutlook(dto, inflows, dns) {
  const ref = dto.dn.length ? dto.dn[dto.dn.length - 1] : NaN;
  const q0 = dto.dn.length ? dto.v[dto.v.length - 1] : NaN;
  return dns.map((dn) => {
    if (!Number.isFinite(ref)) return { dn, q: NaN, fromDto: false };
    if (dn <= ref) {
      const v = dailyOnOrBefore(dto, dn, 0);
      return { dn, q: v.v, fromDto: true };
    }
    if (!inflows.length) return { dn, q: NaN, fromDto: false };
    let q = q0;
    for (const f of inflows) {
      const first = f.daily.dn.length ? f.daily.dn[0] : NaN;
      if (dn < first) continue; // before the forecast starts: no change
      q += exactDay(f.daily, dn) - f.base;
    }
    return { dn, q: Number.isFinite(q) ? Math.max(0, q) : NaN, fromDto: false };
  });
}

/** Mean of rows [t, v] in the first `span` ms. */
export function firstSpanMean(rows, span = DAY) {
  if (!rows.length) return NaN;
  const t0 = rows[0][0];
  let s = 0;
  let n = 0;
  for (const [t, v] of rows) {
    if (t >= t0 + span) break;
    s += v;
    n++;
  }
  return n ? s / n : NaN;
}

function exactDay(d, dn) {
  const i = d.dn.indexOf(dn);
  return i >= 0 ? d.v[i] : NaN;
}

/** Storage status: share of the flood-control limit (top of conservation) in use. */
export function storageLevel(storageAf, tocAf) {
  const frac = storageAf / tocAf;
  if (!Number.isFinite(frac)) return { frac: NaN, level: -1 };
  return { frac, level: frac >= 1 ? 2 : frac >= 0.95 ? 1 : 0 };
}

/** Release trend: change over the past 3 days; "elevated" when up by more than half (and 1000 cfs). */
export function releaseTrend(now, before) {
  if (!Number.isFinite(now) || !Number.isFinite(before)) return { change: NaN, level: -1 };
  const change = now - before;
  return { change, level: change > 1000 && change > 0.5 * Math.max(before, 1) ? 1 : 0 };
}

// ---------------------------------------------------------------------------
// NWS NWPS (CNRFC forecasts)
// ---------------------------------------------------------------------------

/**
 * Parse /nwps/v1/gauges/{lid}/stageflow. Each part has a primary and a secondary value; which
 * is stage and which is flow differs between gauges, so they are told apart by their units.
 * Flow is returned in cfs. Missing values (−999, −9999) are left out.
 * @returns {{observed: {issued: number, stage: number[][], flow: number[][]}, forecast: {issued: number, stage: number[][], flow: number[][]}}}
 */
export function parseNwps(json) {
  const part = (p) => {
    const out = { issued: NaN, stage: [], flow: [] };
    if (!p || !Array.isArray(p.data)) return out;
    out.issued = Date.parse(p.issuedTime);
    const role = (units) => {
      const u = String(units || '').toLowerCase();
      if (u.includes('cfs')) return { key: 'flow', scale: u.startsWith('k') ? 1000 : 1 };
      if (u === 'ft' || u === 'feet') return { key: 'stage', scale: 1 };
      return null;
    };
    const roles = [
      ['primary', role(p.primaryUnits)],
      ['secondary', role(p.secondaryUnits)],
    ];
    for (const r of p.data) {
      const t = Date.parse(r.validTime);
      if (!Number.isFinite(t)) continue;
      for (const [field, ro] of roles) {
        if (!ro) continue;
        const v = r[field];
        if (typeof v !== 'number' || v <= -998) continue;
        out[ro.key].push([t, v * ro.scale]);
      }
    }
    return out;
  };
  return { observed: part(json && json.observed), forecast: part(json && json.forecast) };
}

/**
 * The forecast water level against the predicted tide and the flooding level.
 * @param fc rows [t, ft] of the forecast (same datum as the flood level)
 * @param pred series {t, v, length} of the predicted tide, in the same datum
 * @param highs predicted high waters [{t, v, kind}] in the same datum
 */
export function waterLevelOutlook({ fc, pred, highs, flood = VAN_SICKLE.floodFt, margin = FLOOD_MARGIN_FT, interpPred }) {
  let peak = null;
  for (const [t, v] of fc) if (!peak || v > peak.v) peak = { t, v };
  const t0 = fc.length ? fc[0][0] : NaN;
  const t1 = fc.length ? fc[fc.length - 1][0] : NaN;
  const rows = [];
  for (const h of highs) {
    if (!(h.t >= t0 - HOUR && h.t <= t1 + HOUR)) continue;
    // The forecast is hourly: its highest value within 1.5 h of the predicted high water.
    let best = null;
    for (const [t, v] of fc) if (Math.abs(t - h.t) <= 1.5 * HOUR && (!best || v > best.v)) best = { t, v };
    if (!best) continue;
    rows.push({ t: h.t, kind: h.kind, pred: h.v, fc: best.v, fcT: best.t, nonTidal: best.v - h.v, margin: flood - best.v, level: levelFor(best.v, flood, margin) });
  }
  let sum = 0;
  let n = 0;
  for (const [t, v] of fc) {
    const p = interpPred ? interpPred(pred, t) : NaN;
    if (Number.isFinite(p)) {
      sum += v - p;
      n++;
    }
  }
  return { peak, highs: rows, nonTidalMean: n ? sum / n : NaN, level: peak ? levelFor(peak.v, flood, margin) : -1, flood, t0, t1 };
}

export function levelFor(v, flood, margin = FLOOD_MARGIN_FT) {
  if (!Number.isFinite(v) || !Number.isFinite(flood)) return -1;
  return v >= flood ? 2 : v >= flood - margin ? 1 : 0;
}

// ---------------------------------------------------------------------------
// Weather: lows over the North Pacific
// ---------------------------------------------------------------------------

/** 5° grid over the North-East Pacific, 30–60° N, 175–120° W (latitudes × longitudes). */
export const PRESSURE_GRID = {
  lats: [30, 35, 40, 45, 50, 55, 60],
  lons: [-175, -170, -165, -160, -155, -150, -145, -140, -135, -130, -125, -120],
};

/** Thresholds of the weather outlook (mb, km). */
export const WEATHER_RULES = {
  deepLow: 960, // a low this deep or deeper: "high"
  low: 980, // a low this deep or deeper: "elevated"
  ridge: 1020, // high pressure this strong between the low and the site lowers the level one step
  farKm: 3000, // a low farther than this from the site lowers the level one step
  agreeMb: 8, // the models agree when their lows are within this many mb …
  agreeKm: 1000, // … and this many km of each other
};

export function gridPoints(grid = PRESSURE_GRID) {
  const pts = [];
  for (const lat of grid.lats) for (const lon of grid.lons) pts.push({ lat, lon });
  return pts;
}

/** Great-circle distance in km. */
export function distanceKm(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Bilinear interpolation in a field p[iLat][iLon] on the grid; NaN outside it. */
export function gridValue(grid, field, lat, lon) {
  const { lats, lons } = grid;
  const fi = ((lat - lats[0]) / (lats[lats.length - 1] - lats[0])) * (lats.length - 1);
  const fj = ((lon - lons[0]) / (lons[lons.length - 1] - lons[0])) * (lons.length - 1);
  if (!(fi >= 0 && fi <= lats.length - 1 && fj >= 0 && fj <= lons.length - 1)) return NaN;
  const i = Math.min(Math.floor(fi), lats.length - 2);
  const j = Math.min(Math.floor(fj), lons.length - 2);
  const di = fi - i;
  const dj = fj - j;
  const p = (a, b) => field[a][b];
  return (1 - di) * ((1 - dj) * p(i, j) + dj * p(i, j + 1)) + di * ((1 - dj) * p(i + 1, j) + dj * p(i + 1, j + 1));
}

/** Vertex of a parabola through (−1, a), (0, b), (1, c): offset and value (b is the minimum). */
function parabola(a, b, c) {
  const den = a - 2 * b + c;
  if (!Number.isFinite(den) || den <= 0) return { d: 0, v: b };
  const d = Math.max(-0.5, Math.min(0.5, (a - c) / (2 * den)));
  return { d, v: b - ((a - c) * (a - c)) / (8 * den) };
}

/**
 * Local minima of one pressure field (lower than every neighbour on the grid). The centre and
 * its pressure are refined with a parabola through the neighbours along each axis; a 5° grid
 * still tends to underestimate how deep a compact low is. Minima on the edge of the grid are
 * flagged: the low may lie outside it and be deeper.
 */
export function findLows(grid, field) {
  const { lats, lons } = grid;
  const lows = [];
  for (let i = 0; i < lats.length; i++) {
    for (let j = 0; j < lons.length; j++) {
      const p = field[i][j];
      if (!Number.isFinite(p)) continue;
      let isMin = true;
      for (let di = -1; di <= 1 && isMin; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          if (!di && !dj) continue;
          const q = field[i + di] && field[i + di][j + dj];
          // Equal values: only the first in grid order counts as the minimum.
          if (Number.isFinite(q) && (q < p || (q === p && (di < 0 || (di === 0 && dj < 0))))) {
            isMin = false;
            break;
          }
        }
      }
      if (!isMin) continue;
      const edge = i === 0 || j === 0 || i === lats.length - 1 || j === lons.length - 1;
      let lat = lats[i];
      let lon = lons[j];
      let v = p;
      if (!edge) {
        const a = parabola(field[i - 1][j], p, field[i + 1][j]);
        const b = parabola(field[i][j - 1], p, field[i][j + 1]);
        lat += a.d * (lats[1] - lats[0]);
        lon += b.d * (lons[1] - lons[0]);
        v = p + (a.v - p) + (b.v - p);
      }
      lows.push({ p: v, gridP: p, lat, lon, edge });
    }
  }
  // Minima closer than one grid step (about 550 km) are one low: keep the deeper.
  lows.sort((a, b) => a.p - b.p);
  const kept = [];
  for (const l of lows) if (!kept.some((k) => distanceKm(k.lat, k.lon, l.lat, l.lon) < 600)) kept.push(l);
  return kept;
}

/**
 * Highest pressure on the way from the site to a low: sampled along the great circle, from the
 * site to two thirds of the way to the low's centre. `nearSite` when it is within the first fifth
 * of the way (high pressure over California rather than offshore).
 */
export function ridgeBetween(grid, field, site, low, homeP = NaN, n = 24) {
  let best = { p: Number.isFinite(homeP) ? homeP : -Infinity, lat: site.lat, lon: site.lon, frac: 0 };
  for (let k = 1; k <= n; k++) {
    const f = (k / n) * (2 / 3);
    const lat = site.lat + f * (low.lat - site.lat);
    const lon = site.lon + f * (low.lon - site.lon);
    const p = gridValue(grid, field, lat, lon);
    if (Number.isFinite(p) && p > best.p) best = { p, lat, lon, frac: f };
  }
  if (!Number.isFinite(best.p)) return { p: NaN, lat: NaN, lon: NaN, nearSite: false };
  return { ...best, nearSite: best.frac <= 0.2 };
}

/** The level of one low: by depth, one step lower with a ridge in between or when far away. */
export function lowLevel(low, ridgeP, distKm, rules = WEATHER_RULES) {
  let lvl = low.p <= rules.deepLow ? 2 : low.p <= rules.low ? 1 : 0;
  if (lvl && ridgeP >= rules.ridge) lvl--;
  if (lvl && distKm > rules.farKm) lvl--;
  return lvl;
}

/**
 * The most threatening low at each time of a model run.
 * @param run {times: number[], p: number[][][]} p[k][iLat][iLon] in mb at times[k]
 * @param site {lat, lon}; homeP(t) optional pressure at the site
 * @returns [{t, low, ridge, distKm, level}] (low null when there is none)
 */
export function analyzeRun(run, site, { grid = PRESSURE_GRID, rules = WEATHER_RULES, homeP = () => NaN } = {}) {
  return run.times.map((t, k) => {
    const field = run.p[k];
    const cands = findLows(grid, field).map((low) => {
      const ridge = ridgeBetween(grid, field, site, low, homeP(t));
      const distKm = distanceKm(site.lat, site.lon, low.lat, low.lon);
      return { low, ridge, distKm, level: lowLevel(low, ridge.p, distKm, rules) };
    });
    cands.sort((a, b) => b.level - a.level || a.low.p - b.low.p);
    return { t, ...(cands[0] || { low: null, ridge: null, distKm: NaN, level: 0 }) };
  });
}

/** Per calendar day (tz): the step with the highest level, then the deepest low. */
export function dailyWorst(steps, tz) {
  const byDay = new Map();
  for (const s of steps) {
    const d = localDateString(s.t, tz);
    const cur = byDay.get(d);
    if (!cur || s.level > cur.level || (s.level === cur.level && s.low && (!cur.low || s.low.p < cur.low.p))) byDay.set(d, s);
  }
  return [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, s]) => ({ date, ...s }));
}

/** Whether two models' lows agree in depth and position. */
export function modelsAgree(a, b, rules = WEATHER_RULES) {
  if (!a || !b || !a.low || !b.low) return null;
  return Math.abs(a.low.p - b.low.p) <= rules.agreeMb && distanceKm(a.low.lat, a.low.lon, b.low.lat, b.low.lon) <= rules.agreeKm;
}

/**
 * Open-Meteo's answer for many points (an array, one entry per point, in the order asked) →
 * {times, p[k][iLat][iLon]}, keeping every `stepHours`-th hour.
 */
export function gridFromOpenMeteo(json, grid = PRESSURE_GRID, stepHours = 6) {
  const list = Array.isArray(json) ? json : [json];
  const nLon = grid.lons.length;
  if (list.length !== grid.lats.length * nLon) throw new Error(`expected ${grid.lats.length * nLon} points, got ${list.length}`);
  const times = list[0].hourly.time.map((s) => Date.parse(s + 'Z'));
  const keep = [];
  for (let k = 0; k < times.length; k++) if (new Date(times[k]).getUTCHours() % stepHours === 0) keep.push(k);
  const p = keep.map((k) => grid.lats.map((_, i) => grid.lons.map((__, j) => num(list[i * nLon + j].hourly.pressure_msl[k]))));
  return { times: keep.map((k) => times[k]), p };
}

const num = (v) => (typeof v === 'number' ? v : NaN);

/** Pressure effect on the water level at the site (ft), as in the Mechanisms tab. */
export function pressureEffectAtSite(pMb, factor = VAN_SICKLE.pressureFactor) {
  return pressureEffectFt(pMb) * factor;
}

/** "50° N 150° W" */
export function fmtLatLon(lat, lon) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return '—';
  return `${Math.round(Math.abs(lat))}° ${lat >= 0 ? 'N' : 'S'} ${Math.round(Math.abs(lon))}° ${lon < 0 ? 'W' : 'E'}`;
}

// ---------------------------------------------------------------------------
// NWS text
// ---------------------------------------------------------------------------

/** The key messages (or else the synopsis) of an area forecast discussion, as plain lines. */
export function afdSummary(text) {
  if (!text) return '';
  const m = /\.KEY MESSAGES\.\.\.([\s\S]*?)(?:\n&&|\n\.[A-Z])/.exec(text) || /\.SYNOPSIS\.\.\.([\s\S]*?)(?:\n&&|\n\.[A-Z])/.exec(text);
  if (!m) return '';
  return m[1]
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}
