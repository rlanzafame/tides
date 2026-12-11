import test from 'node:test';
import assert from 'node:assert/strict';
import { HOUR, MINUTE, DAY } from '../js/time.js';
import { makeSeries } from '../js/tides.js';
import { SITES } from '../js/config.js';
import {
  FT_PER_M,
  M3S_PER_CFS,
  P_REF,
  REPORT,
  pressureEffectFt,
  outflowEffectFt,
  mechSiteConfig,
  highWaterLag,
  siteAnomaly,
  reportCoefficients,
  decompose,
  fitCoefficients,
  leastSquares,
  highTideBreakdown,
  mechanismParts,
  windowMeans,
  mechanismList,
  correlation,
  runningMean,
  coastalLevel,
  interpHold,
  valuesAt,
  FIT_AVERAGE,
  COASTAL_AVERAGE,
} from '../js/mechanisms.js';

const site = (id) => SITES.find((s) => s.id === id);
const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b}, got ${a}`);

test('outflow effect follows the report (Table 6.1, January 2017: 0.22 m)', () => {
  // 0.22 m ≈ 3.42e-5·Q + 0.008148 → Q ≈ 6194 m³/s.
  const cfs = 6194 / M3S_PER_CFS;
  close(outflowEffectFt(cfs) / FT_PER_M, 0.22, 0.001);
  assert.equal(outflowEffectFt(500 / M3S_PER_CFS), 0);
  assert.ok(Number.isNaN(outflowEffectFt(NaN)));
});

test('pressure effect: zero at the report reference, about +0.226 m at 1000 mb', () => {
  close(P_REF, 1023.9, 0.05);
  close(pressureEffectFt(P_REF), 0, 1e-9);
  close(pressureEffectFt(1000) / FT_PER_M, 0.226, 0.001);
});

test('site configuration carries the report factors', () => {
  const mal = mechSiteConfig(site('MAL'));
  close(mal.ocean, 0.89 * 0.98, 1e-9);
  assert.equal(mal.pressure, 'sf');
  assert.ok(mal.calibrated && mal.flood);
  close(mal.flood.value, 2.39 * FT_PER_M, 1e-9);
  const sf = mechSiteConfig(site('9414290'));
  assert.equal(sf.ocean, null);
  assert.equal(sf.outflow, 0);
  // The coastal sea level is measured (factor 1) at San Francisco and arrives with the Golden
  // Gate signal elsewhere.
  assert.equal(sf.coastal, 1);
  close(mal.coastal, mal.ocean, 1e-12);
  const rich = mechSiteConfig(site('9414863'));
  assert.equal(rich.ocean, 1);
  assert.equal(rich.coastal, 1);
  assert.equal(rich.calibrated, false);
  assert.equal(reportCoefficients(sf).coastal, 1);
  assert.equal(mechSiteConfig(site('RVB')).calibrated, false);
  // At Delta sites the report's pressure effect is scaled by the propagation factor.
  close(reportCoefficients(mal).pressure, REPORT.pressureSlopeM * FT_PER_M * mal.ocean, 1e-12);
});

test('highWaterLag: median time from the preceding San Francisco high', () => {
  const t0 = Date.UTC(2026, 0, 1);
  const sf = [];
  const st = [];
  for (let k = 0; k < 6; k++) {
    sf.push({ t: t0 + k * 12.42 * HOUR, kind: 'H' }, { t: t0 + (k + 0.5) * 12.42 * HOUR, kind: 'L' });
    st.push({ t: t0 + k * 12.42 * HOUR + 143 * MINUTE + (k % 2 ? 4 : -4) * MINUTE, kind: 'H' });
  }
  close(highWaterLag(st, sf), 143 * MINUTE, 4 * MINUTE + 1);
  assert.ok(Number.isNaN(highWaterLag(st, [])));
});

test('siteAnomaly uses the datum offset, or the window mean when none is known', () => {
  const t0 = Date.UTC(2026, 0, 1);
  const rows = (f) => Array.from({ length: 50 }, (_, i) => [t0 + i * 6 * MINUTE, f(i)]);
  const pred = makeSeries(rows((i) => Math.sin(i / 5)));
  const obs = makeSeries(rows((i) => Math.sin(i / 5) + 1.5 + (i < 25 ? 0.1 : -0.1)));
  const a = siteAnomaly({ obs, pred, t0, t1: t0 + DAY, datumOffset: 1.34 });
  assert.equal(a.mode, 'datum');
  close(a.v[0], 0.26, 1e-9);
  const r = siteAnomaly({ obs, pred, t0, t1: t0 + DAY, datumOffset: null });
  assert.equal(r.mode, 'relative');
  close(r.offset, 1.5, 1e-9);
  close(r.v[0], 0.1, 1e-9);
});

/** Synthetic inputs: anomaly = 0.8·ocean(t − lag) + pressure + outflow + noise-free constant. */
function synthetic({ days = 6, outflowCfs = 300000, constant = 0.05 } = {}) {
  const t0 = Date.UTC(2026, 0, 1);
  const lag = 2 * HOUR;
  const n = Math.round((days * DAY) / (6 * MINUTE));
  const T = Array.from({ length: n }, (_, i) => t0 + i * 6 * MINUTE);
  const ocean = (t) => 0.4 * Math.sin((2 * Math.PI * (t - t0)) / (3.1 * DAY));
  const p = (t) => 1015 + 8 * Math.cos((2 * Math.PI * (t - t0)) / (2.3 * DAY));
  // Daily outflow (a step function, as CDEC publishes it).
  const q = (t) => outflowCfs * (1 + 0.5 * Math.sin((2 * Math.PI * Math.floor((t - t0) / DAY)) / 5));
  const tide = (t) => 2 * Math.sin((2 * Math.PI * (t - t0)) / (12.42 * HOUR));
  const cfg = { ocean: 0.8, pressure: 'local', outflow: 1 };
  const truth = { pressure: -0.03, ocean: 0.8, outflow: 0.0002 };
  const anomaly = (t) => constant + truth.ocean * ocean(t - lag) + truth.pressure * (p(t) - P_REF) + truth.outflow * Math.max(0, q(t) * M3S_PER_CFS - 600);
  const inp = {
    obs: makeSeries(T.map((t) => [t, tide(t) + anomaly(t)])),
    pred: makeSeries(T.map((t) => [t, tide(t)])),
    datumOffset: 0,
    t0,
    t1: t0 + days * DAY,
    pressure: makeSeries(T.map((t) => [t, p(t)])),
    sfOcean: makeSeries([...Array.from({ length: 40 }, (_, i) => t0 - (40 - i) * 6 * MINUTE), ...T].map((t) => [t, ocean(t)])),
    // Daily outflow values (step function), at the start of each day.
    outflow: makeSeries(Array.from({ length: days + 1 }, (_, d) => [t0 + d * DAY, q(t0 + d * DAY)])),
    lag,
  };
  return { inp, cfg, truth, constant, t0, T, ocean, p, q, lag };
}

test('decompose: mechanisms plus the unexplained part equal the anomaly', () => {
  const { inp, cfg } = synthetic();
  const d = decompose(inp, cfg, reportCoefficients({ ...cfg, outflow: 1 }));
  assert.ok(d.t.length > 1000);
  for (let i = 0; i < d.t.length; i += 97) {
    const sum = d.pressure[i] + d.ocean[i] + d.outflow[i] + d.unexplained[i];
    close(sum, d.anomaly[i], 1e-9);
    close(d.predicted[i] + d.anomaly[i], d.observed[i], 1e-9);
  }
  assert.deepEqual(d.missing, { pressure: 0, ocean: 0, coastal: 0, outflow: 0 });
  assert.deepEqual(d.keys, ['pressure', 'ocean', 'outflow']);
});

test('decompose: where a driver has no data, the anomaly is not split', () => {
  const { inp, cfg } = synthetic();
  const d = decompose({ ...inp, outflow: makeSeries([]) }, cfg, { mode: 'fit', pressure: -0.03, ocean: 0.8, outflow: 0.0002, constant: 0 });
  assert.equal(d.missing.outflow, d.t.length);
  assert.ok(Number.isFinite(d.anomaly[10]) && Number.isFinite(d.pressure[10]));
  assert.ok(Number.isNaN(d.outflow[10]) && Number.isNaN(d.unexplained[10]) && Number.isNaN(d.explained[10]));
  assert.equal(windowMeans(d), null);
});

test('fitCoefficients recovers known coefficients', () => {
  const s = synthetic({ outflowCfs: 300000 });
  const f = fitCoefficients(s.inp, s.cfg);
  assert.ok(f.ok, f.reason);
  close(f.coeffs.pressure, s.truth.pressure, 0.002, 'pressure');
  close(f.coeffs.ocean, s.truth.ocean, 0.01, 'ocean');
  close(f.coeffs.outflow, s.truth.outflow, 0.00002, 'outflow');
  assert.ok(f.r2 > 0.95, `r2 ${f.r2}`);
  assert.deepEqual(f.dropped, []);
});

test('fitCoefficients drops outflow when it never exceeds 600 m³/s', () => {
  const s = synthetic({ outflowCfs: 5000 });
  const f = fitCoefficients(s.inp, s.cfg);
  assert.ok(f.ok, f.reason);
  assert.deepEqual(f.dropped, ['outflow']);
  assert.equal(f.coeffs.outflow, 0);
  close(f.coeffs.pressure, s.truth.pressure, 0.001);
  close(f.coeffs.ocean, s.truth.ocean, 0.01);
  close(f.coeffs.constant, s.constant, 0.01);
});

test('fitCoefficients refuses a short window, or one with no driver data', () => {
  const s = synthetic({ days: 1 });
  assert.equal(fitCoefficients(s.inp, s.cfg).ok, false);
  const l = synthetic({ outflowCfs: 5000 });
  const none = fitCoefficients({ ...l.inp, pressure: makeSeries([]), sfOcean: makeSeries([]) }, l.cfg);
  assert.equal(none.ok, false);
  assert.deepEqual(none.dropped.sort(), ['ocean', 'outflow', 'pressure']);
});

test('leastSquares solves a small system and reports singular ones', () => {
  const X = [[1, 0], [1, 1], [1, 2], [1, 3]];
  const b = leastSquares(X, [1, 3, 5, 7]);
  close(b[0], 1, 1e-9);
  close(b[1], 2, 1e-9);
  assert.equal(leastSquares([[1, 2], [2, 4]], [1, 2]), null);
});

test('highTideBreakdown: observed peak, mechanisms at the predicted time, remainder', () => {
  const { inp, cfg, t0 } = synthetic();
  const coeffs = reportCoefficients({ ...cfg, outflow: 1 });
  const d = decompose(inp, cfg, coeffs);
  const events = [
    { t: t0 + 12.42 * HOUR * 2.25, v: 2, kind: 'H', type: 'HHW' },
    { t: t0 + 12.42 * HOUR * 2.75, v: -2, kind: 'L', type: 'LLW' },
  ];
  const rows = highTideBreakdown(d, events, inp.obs, t0, inp.t1);
  assert.equal(rows.length, 1);
  const r = rows[0];
  assert.ok(Number.isFinite(r.anomaly));
  close(r.explained + r.unexplained, r.anomaly, 1e-9);
  close(r.reconstructed + r.unexplained, r.observed, 1e-9);
  assert.match(mechanismParts(r), /^ocean [+−]\d\.\d\d, pressure [+−]\d\.\d\d, outflow [+−]\d\.\d\d, unexplained [+−]\d\.\d\d ft$/);
  assert.doesNotMatch(mechanismParts(r, mechanismList({ ocean: null, coastal: null })), /ocean/);
});

test('windowMeans: the means of the mechanisms add up to the mean anomaly', () => {
  const { inp, cfg } = synthetic();
  const d = decompose(inp, cfg, reportCoefficients({ ...cfg, outflow: 1 }));
  const m = windowMeans(d);
  close(m.ocean + m.pressure + m.outflow + m.unexplained, m.anomaly, 1e-9);
  assert.ok(m.unexplainedSd >= 0 && m.n === d.t.length);
});

test('mechanismList: at San Francisco the remainder is labelled as containing the ocean signal', () => {
  const sf = mechanismList(mechSiteConfig(site('9414290')));
  assert.deepEqual(sf.map((m) => m.key), ['coastal', 'pressure', 'outflow', 'unexplained']);
  assert.match(sf.find((m) => m.key === 'unexplained').label, /ocean/);
  const mal = mechanismList(mechSiteConfig(site('MAL')));
  assert.deepEqual(mal.map((m) => m.key), ['coastal', 'ocean', 'pressure', 'outflow', 'unexplained']);
  // With the coastal sea level split off, the Golden Gate term is the short-term rest.
  assert.match(mal.find((m) => m.key === 'ocean').label, /short-term/);
  // Without coastal data the list is the report's.
  assert.deepEqual(mechanismList({ ...mechSiteConfig(site('MAL')), coastal: null }).map((m) => m.key), ['ocean', 'pressure', 'outflow', 'unexplained']);
  assert.equal(mechanismList({ ...mechSiteConfig(site('MAL')), coastal: null }).find((m) => m.key === 'ocean').label, 'Ocean signal (Golden Gate)');
});

test('decompose without a datum conversion: the unexplained part averages zero', () => {
  const { inp, cfg } = synthetic();
  const d = decompose({ ...inp, datumOffset: null }, cfg, reportCoefficients({ ...cfg, outflow: 1 }));
  assert.equal(d.offsetMode, 'relative');
  const mean = d.unexplained.reduce((a, b) => a + b, 0) / d.unexplained.length;
  close(mean, 0, 1e-9);
  for (let i = 0; i < d.t.length; i += 211) close(d.predicted[i] + d.anomaly[i], d.observed[i], 1e-9);
});

test('highTideBreakdown: a missing mechanism leaves the row unsplit', () => {
  const { inp, cfg, t0 } = synthetic();
  const d = decompose({ ...inp, sfOcean: makeSeries([]) }, cfg, reportCoefficients({ ...cfg, outflow: 1 }));
  const rows = highTideBreakdown(d, [{ t: t0 + 12.42 * HOUR * 2.25, v: 2, kind: 'H', type: 'HHW' }], inp.obs, t0, inp.t1);
  assert.deepEqual(rows[0].missing, ['ocean']);
  assert.ok(Number.isFinite(rows[0].anomaly));
  assert.ok(Number.isNaN(rows[0].unexplained ?? NaN));
});

test('fitCoefficients flags drivers that move together', () => {
  const s = synthetic();
  // Make the ocean signal follow pressure closely.
  const sfOcean = makeSeries([...s.inp.sfOcean.t].map((t) => [t, -0.02 * (s.p(t + s.lag) - 1015) + 0.001 * Math.sin(t / 3.7e6)]));
  const f = fitCoefficients({ ...s.inp, sfOcean }, s.cfg);
  assert.ok(f.ok, f.reason);
  assert.ok(f.collinear.some((c) => c.a === 'pressure' && c.b === 'ocean' && Math.abs(c.r) > 0.9));
  close(correlation([1, 2, 3], [2, 4, 6]), 1, 1e-12);
  assert.ok(Number.isNaN(correlation([1, 1, 1], [1, 2, 3])));
});

test('runningMean: a 25-hour average removes semidiurnal variation and keeps the mean', () => {
  const t0 = Date.UTC(2026, 0, 1);
  const t = Array.from({ length: 1200 }, (_, i) => t0 + i * 6 * MINUTE);
  const v = t.map((x) => 0.3 + Math.sin((2 * Math.PI * (x - t0)) / (12.42 * HOUR)));
  const at = [t0 + 2 * DAY, t0 + 3 * DAY];
  for (const m of runningMean(t, v, at, FIT_AVERAGE)) close(m, 0.3, 0.02);
  // Near the edge the window is mostly empty: no value.
  assert.ok(Number.isNaN(runningMean(t, v, [t0], FIT_AVERAGE)[0]));
});

test('fitCoefficients is not swamped by tidal-period noise in the anomaly', () => {
  const s = synthetic({ days: 10 });
  // Add a ±0.5 ft semidiurnal error to the observed water level (a predicted-tide timing error).
  const obs = makeSeries([...s.inp.obs.t].map((t, i) => [t, s.inp.obs.v[i] + 0.5 * Math.sin((2 * Math.PI * t) / (12.42 * HOUR))]));
  const f = fitCoefficients({ ...s.inp, obs }, s.cfg);
  assert.ok(f.ok, f.reason);
  close(f.coeffs.pressure, s.truth.pressure, 0.004, 'pressure');
  close(f.coeffs.ocean, s.truth.ocean, 0.05, 'ocean');
  assert.ok(f.r2 > 0.9, `r2 ${f.r2}`);
});

/** A Monterey-like record: slow level + tide-period noise + the pressure effect. */
function coastalInputs({ level = (t) => 0.8, t0 = Date.UTC(2026, 0, 1), days = 6 } = {}) {
  const T = Array.from({ length: Math.round((days * DAY) / (6 * MINUTE)) }, (_, i) => t0 + i * 6 * MINUTE);
  const p = (t) => 1012 + 6 * Math.sin((2 * Math.PI * (t - t0)) / (2.7 * DAY));
  const anomaly = makeSeries(T.map((t) => [t, level(t) + pressureEffectFt(p(t)) + 0.3 * Math.sin((2 * Math.PI * (t - t0)) / (12.42 * HOUR))]));
  const pressure = makeSeries(T.filter((_, i) => i % 10 === 0).map((t) => [t, p(t)]));
  return { T, t0, p, anomaly, pressure };
}

test('coastalLevel: the 25-hour average of the pressure-corrected anomaly, from 25 hours of data', () => {
  const { t0, anomaly, pressure } = coastalInputs();
  const c = coastalLevel(anomaly, pressure, t0, t0 + 6 * DAY);
  // Values only once 70% of the 25 hours behind them have data.
  assert.ok(c.t[0] >= t0 + 0.7 * COASTAL_AVERAGE && c.t[0] <= t0 + 0.7 * COASTAL_AVERAGE + HOUR, `first value at +${(c.t[0] - t0) / HOUR} h`);
  for (let i = 30; i < c.length; i += 7) close(c.v[i], 0.8, 0.02);
  assert.equal(coastalLevel(anomaly, makeSeries([]), t0, t0 + DAY).length, 0);
  // Nothing after the last reading: a later average would only repeat older data.
  const later = coastalLevel(anomaly, pressure, t0, t0 + 9 * DAY);
  assert.ok(later.t[later.length - 1] <= anomaly.t[anomaly.length - 1]);
  assert.equal(later.length, c.length);
});

test('interpHold: interpolates, else holds the nearest sample within the limit', () => {
  const t0 = Date.UTC(2026, 0, 1);
  const s = makeSeries([[t0, 1000], [t0 + HOUR, 1002]]);
  close(interpHold(s, t0 + 30 * MINUTE, HOUR, HOUR), 1001, 1e-9);
  // Pressure published a little behind the water level: the latest value is held.
  close(interpHold(s, t0 + HOUR + 40 * MINUTE, HOUR, HOUR), 1002, 1e-9);
  assert.ok(Number.isNaN(interpHold(s, t0 + 2.5 * HOUR, HOUR, HOUR)));
  assert.ok(Number.isNaN(interpHold(makeSeries([]), t0, HOUR, HOUR)));
});

test('runningMean trailing: the window ends at the time of the value', () => {
  const t0 = Date.UTC(2026, 0, 1);
  const t = Array.from({ length: 600 }, (_, i) => t0 + i * 6 * MINUTE);
  const v = t.map((x) => (x < t0 + 30 * HOUR ? 0 : 1));
  const [before, during, after] = runningMean(t, v, [t0 + 29 * HOUR, t0 + 42.5 * HOUR, t0 + 56 * HOUR], 25 * HOUR, 0.7, 'trailing');
  close(before, 0, 1e-12);
  close(during, 0.5, 0.01);
  close(after, 1, 1e-12);
});

test('decompose with the coastal sea level: it and the short-term rest make up the Golden Gate signal', () => {
  const s = synthetic();
  const coastal = makeSeries(Array.from({ length: 24 * 7 }, (_, h) => [s.t0 - DAY + h * HOUR, 0.3 + 0.01 * h]));
  const cfg = { ...s.cfg, coastal: s.cfg.ocean };
  const d = decompose({ ...s.inp, coastal }, cfg, reportCoefficients(cfg));
  assert.deepEqual(d.keys, ['pressure', 'ocean', 'coastal', 'outflow']);
  const plain = decompose(s.inp, s.cfg, reportCoefficients(s.cfg));
  for (let i = 50; i < d.t.length; i += 113) {
    close(d.coastal[i] + d.ocean[i], plain.ocean[i], 1e-9);
    close(d.coastal[i], 0.8 * (0.3 + (0.01 * (d.t[i] - s.lag - (s.t0 - DAY))) / HOUR), 1e-9);
    close(d.unexplained[i], plain.unexplained[i], 1e-9);
  }
});

test('decompose at San Francisco: the coastal sea level is split off with factor 1', () => {
  const s = synthetic();
  const coastal = makeSeries(Array.from({ length: 24 * 7 }, (_, h) => [s.t0 + h * HOUR, 0.5]));
  const cfg = mechSiteConfig(site('9414290'));
  const d = decompose({ ...s.inp, coastal }, cfg, reportCoefficients(cfg));
  assert.deepEqual(d.keys, ['pressure', 'coastal', 'outflow']);
  const i = 500;
  close(d.coastal[i], 0.5, 1e-12);
  close(d.pressure[i] + d.coastal[i] + d.outflow[i] + d.unexplained[i], d.anomaly[i], 1e-9);
  assert.ok(Number.isNaN(d.ocean[i]));
});

test('fitCoefficients at San Francisco keeps the coastal sea level at 1 and fits the rest', () => {
  const s = synthetic({ days: 8 });
  const level = (t) => 0.6 + 0.2 * Math.sin((2 * Math.PI * (t - s.t0)) / (6 * DAY));
  const coastal = makeSeries(Array.from({ length: 24 * 9 }, (_, h) => [s.t0 + h * HOUR, level(s.t0 + h * HOUR)]));
  const obs = makeSeries([...s.inp.obs.t].map((t) => [t, 2 * Math.sin((2 * Math.PI * (t - s.t0)) / (12.42 * HOUR)) + level(t) - 0.03 * (s.p(t) - P_REF) + 0.05]));
  const cfg = mechSiteConfig(site('9414290'));
  const f = fitCoefficients({ ...s.inp, obs, coastal }, cfg);
  assert.ok(f.ok, f.reason);
  assert.equal(f.coastalFixed, true);
  assert.equal(f.coeffs.coastal, 1);
  close(f.coeffs.pressure, -0.03, 0.002, 'pressure');
  close(f.coeffs.constant, 0.05, 0.01, 'constant');
  // Elsewhere the coastal sea level takes the fitted Golden Gate coefficient.
  const g = fitCoefficients({ ...s.inp, coastal }, { ...s.cfg, coastal: s.cfg.ocean });
  assert.ok(g.ok, g.reason);
  assert.equal(g.coastalFixed, false);
  close(g.coeffs.coastal, g.coeffs.ocean, 1e-12);
});

test('valuesAt: the split at the nearest sample, or null when none is close', () => {
  const { inp, cfg, t0 } = synthetic();
  const d = decompose(inp, cfg, reportCoefficients({ ...cfg, outflow: 1 }));
  const v = valuesAt(d, t0 + DAY + 2 * MINUTE);
  assert.equal(v.t, t0 + DAY);
  assert.deepEqual(v.missing, []);
  close(v.pressure + v.ocean + v.outflow + v.unexplained, v.anomaly, 1e-9);
  assert.match(mechanismParts(v, mechanismList(cfg)), /^ocean .* unexplained [+−]\d\.\d\d ft$/);
  assert.equal(valuesAt(d, t0 - DAY), null);
});
