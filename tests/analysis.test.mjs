import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, momentLabel, cycleLabel, plotRange } from '../js/analysis.js';
import { buildStatement, buildHeadline } from '../js/statement.js';
import { makeSeries, createCycleMapper, emptySeries, eventsFromSeries, classifyEvents, LUNAR_DAY } from '../js/tides.js';
import { HOUR, MINUTE } from '../js/time.js';

const T = Date.parse('2026-12-10T12:00:00Z');
const CYCLE = 24 * HOUR + 50 * MINUTE;
const tide = (t) => 2 * Math.cos((2 * Math.PI * (t - T)) / (12.42 * HOUR));
const ramp = (t) => (0.1 * (t - T)) / CYCLE; // +0.10 ft per tidal cycle, zero at T

/** Rows [t, f(t)] ending exactly at `end`. */
function rows(f, end, n, step) {
  const r = [];
  for (let k = n; k >= 0; k--) r.push([end - k * step, f(end - k * step)]);
  return r;
}

const PRED = makeSeries(rows(tide, T + 12 * HOUR, 1370, 6 * MINUTE));
// Observed = tide + datum offset (1.34) + a non-tidal level (0.40) that rises 0.10 ft a cycle.
const OBS = makeSeries(rows((t) => tide(t) + 1.34 + 0.4 + ramp(t), T, 400, 15 * MINUTE));
const ANOMALY = { key: 'anomaly', def: { kind: 'gauge-anomaly', units: 'ft', decimals: 2, maxGapMin: 45 }, series: emptySeries() };

function model({
  datumOffset = { value: 1.34, label: 'test conversion' },
  obsSource = { source: 'cdec', station: 'TST', label: 'STAGE', units: 'ft', datum: 'NAVD88' },
  obs = OBS,
  covariates = obsSource ? [ANOMALY] : [],
  siteCovariates = {},
} = {}) {
  const site = { id: 'TST', name: 'Test', obs: obsSource, noaa: { station: '1234567', name: 'Test', datum: 'MLLW' }, datumOffset, covariates: siteCovariates };
  return analyze({
    site,
    T,
    range: { before: 2, after: 0.25, anchor: 'toi' },
    mapper: createCycleMapper({ lag: CYCLE }),
    obs,
    pred: PRED,
    events: [],
    alignMode: 'auto',
    customOffset: 0,
    latestObsT: obs.length ? obs.t[obs.length - 1] : NaN,
    covariates,
  });
}

const meanOver = (s, t0, t1) => {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    if (s.t[i] < t0 || s.t[i] > t1) continue;
    sum += s.v[i];
    n++;
  }
  return sum / n;
};

test('gauge anomaly uses the datum conversion and keeps its level', () => {
  const m = model();
  const a = m.covariates.find((c) => c.key === 'anomaly');
  assert.equal(m.anomalyOffset.mode, 'datum');
  assert.equal(m.anomalyOffset.value, 1.34);
  assert.ok(Math.abs(a.atT - 0.4) < 0.005, `anomaly at T ${a.atT}`);
  assert.ok(Math.abs(a.atPrev - 0.3) < 0.005, `anomaly one cycle earlier ${a.atPrev}`);
  // The default alignment ("match observed mean") removes the level from the residual...
  assert.ok(Math.abs(meanOver(m.residual, m.windowStart, T)) < 1e-9);
  // ...but not from the anomaly.
  assert.ok(meanOver(a.series, m.windowStart, T) > 0.25);
});

test('gauge anomaly change over a cycle equals the non-tidal change', () => {
  const m = model();
  const a = m.covariates.find((c) => c.key === 'anomaly');
  assert.ok(Math.abs(a.change - 0.1) < 0.005, `change ${a.change}`);
  assert.ok(Math.abs(a.change - m.moments[0].dNonTidal) < 1e-9);
});

test('without a datum conversion the gauge anomaly is relative to the plotted cycles', () => {
  const m = model({ datumOffset: null });
  const a = m.covariates.find((c) => c.key === 'anomaly');
  assert.equal(m.anomalyOffset.mode, 'relative');
  assert.ok(Math.abs(meanOver(a.series, m.windowStart, T)) < 1e-9);
  assert.ok(Math.abs(a.change - 0.1) < 0.005);
});

test('statement for a NOAA gauge names NOAA as the source', () => {
  const m = model({ datumOffset: { value: 0, label: 'Same datum' }, obsSource: { source: 'noaa', station: '1234567', label: 'Water level', units: 'ft', datum: 'MLLW' } });
  const text = buildStatement(m, 'America/Los_Angeles')
    .map((p) => p.map((s) => (typeof s === 'string' ? s : s.b ?? s.muted)).join(''))
    .join('\n');
  assert.match(text, /reading at the Test gauge \(NOAA 1234567\) is 3\.74 feet \(MLLW\)/);
});

test('a site without observed data shows tide only', () => {
  const m = model({ obsSource: null, datumOffset: null, obs: emptySeries() });
  assert.equal(m.hasObsSource, false);
  assert.equal(m.anomalyOffset, null);
  assert.equal(m.obsDatum, 'MLLW');
  const first = buildStatement(m, 'America/Los_Angeles')[0]
    .map((s) => (typeof s === 'string' ? s : s.b))
    .join('');
  assert.match(first, /^Test has no observed data source, so the values shown for .* are NOAA tide only\.$/);
});

const NOAA_OBS = { source: 'noaa', station: '1234567', label: 'Water level', units: 'ft', datum: 'MLLW' };
const firstParagraph = (m) =>
  buildStatement(m, 'America/Los_Angeles')[0]
    .map((x) => (typeof x === 'string' ? x : x.b))
    .join('');

test('an observed source that returns nothing is reported as such', () => {
  const m = model({ obsSource: NOAA_OBS, datumOffset: { value: 0, label: 'Same datum' }, obs: emptySeries() });
  assert.match(firstParagraph(m), /: NOAA 1234567 has no readings for the plotted period, so the values shown are tide only\.$/);
});

test('a covariate reading up to 12 minutes old stands in for the value at the time of interest', () => {
  const pressure = (end) => ({ key: 'pressure', def: { kind: 'noaa-met', units: 'mb', decimals: 1, maxGapMin: 60 }, series: makeSeries(rows(() => 1020, end, 600, 6 * MINUTE)) });
  const fresh = model({ covariates: [pressure(T - 6 * MINUTE)] }).covariates[0];
  assert.equal(fresh.atT, 1020);
  const stale = model({ covariates: [pressure(T - 30 * MINUTE)] }).covariates[0];
  assert.ok(Number.isNaN(stale.atT));
  assert.equal(stale.atPrev, 1020);
});

const flat = (segs) => segs.map((x) => (typeof x === 'string' ? x : x.b ?? x.muted)).join('');

test('the headline gives the reading, the change since the comparison point and its non-tidal part', () => {
  const m = model();
  const h = flat(buildHeadline(m, 'America/Los_Angeles'));
  assert.match(h, /^3\.74 ft at .* · \+0\.10 ft since the comparison point, yesterday at .* · ΔH Δt \+0\.10 ft \(Δt 01 00:50\)$/);
  const p = flat(buildHeadline(model({ obsSource: null, datumOffset: null, obs: emptySeries() }), 'America/Los_Angeles'));
  assert.match(p, /^Tide only 2\.00 ft at .* \(tide only\)/);
});

test('the statement names a chosen comparison point and its tidal phase', () => {
  const m = model();
  assert.equal(m.method.key, 'manual');
  const bullets = buildStatement(m, 'America/Los_Angeles').map(flat);
  assert.match(bullets[0], /At .* the water level .* At the comparison point yesterday .* ΔH Δt = /);
  assert.match(bullets[2], /^Comparison point \(your choice\): yesterday at /);
  assert.match(bullets[bullets.length - 1], /^You chose the comparison point, 24 h 50 min before the time of interest\./);
});

test('moments and cycles are named for the comparison mode', () => {
  const manual = { method: { key: 'manual', lag: 30 * HOUR } };
  const phase = { method: { key: 'phase', lag: NaN } };
  assert.equal(momentLabel(manual, 0), 'Time of interest');
  assert.equal(momentLabel(manual, 1), 'Comparison point');
  assert.equal(momentLabel(manual, 2), '2 × 1 d 6 h earlier');
  assert.equal(momentLabel(phase, 3), '3 cycles earlier');
  assert.equal(cycleLabel(manual, 0), 'Comparison point to time of interest');
  assert.equal(cycleLabel(manual, 1), '1 d 6 h earlier');
  assert.equal(cycleLabel(manual, 2), '2 × 1 d 6 h earlier');
  assert.equal(cycleLabel(phase, 0), 'Current cycle');
  assert.equal(cycleLabel(phase, 1), '1 cycle earlier');
});

const EVENTS = classifyEvents(eventsFromSeries(PRED));
const site = { id: 'TST', name: 'Test', obs: { source: 'cdec', station: 'TST', label: 'STAGE', units: 'ft', datum: 'NAVD88' }, noaa: { station: '1234567', name: 'Test', datum: 'MLLW' }, datumOffset: { value: 1.34, label: 'test' } };
const withEvents = ({ lag, obs = OBS, range = { before: 2, after: 0.25 }, alignMode = 'auto' }) =>
  analyze({ site, T, range, mapper: createCycleMapper({ events: EVENTS, lag }), obs, pred: PRED, events: EVENTS, alignMode, customOffset: 0, latestObsT: obs.t[obs.length - 1], covariates: [] });

test('high and low tides are compared with the same tide one tidal day earlier, whatever the comparison interval', () => {
  const m = withEvents({ lag: 5 * HOUR, range: { before: 1, after: 0.25 } });
  assert.equal(m.method.key, 'manual');
  const observed = m.tideEvents.filter((e) => e.obs);
  assert.ok(observed.length >= 1, 'some tides observed');
  for (const e of m.tideEvents) {
    assert.ok(e.prevPredicted, `tide at ${new Date(e.t).toISOString()} has a counterpart`);
    assert.equal(e.prevPredicted.kind, e.kind);
    assert.ok(Math.abs(e.t - e.prevPredicted.t - 24.84 * HOUR) < 15 * MINUTE);
  }
  // The observed level rises 0.10 ft per tidal day; the astronomical tide repeats.
  for (const e of observed) assert.ok(Math.abs(e.dObsPrev - 0.1) < 0.02, `observed change ${e.dObsPrev}`);
});

test('an observed high next to a gap in the record is not used', () => {
  const peak = EVENTS.filter((e) => e.kind === 'H').reduce((b, e) => (Math.abs(e.t - (T - 12.42 * HOUR)) < Math.abs(b.t - (T - 12.42 * HOUR)) ? e : b));
  const rowsKept = [];
  for (let i = 0; i < OBS.length; i++) if (OBS.t[i] < peak.t - 10 * MINUTE || OBS.t[i] > peak.t + 50 * MINUTE) rowsKept.push([OBS.t[i], OBS.v[i]]);
  const m = withEvents({ lag: NaN, obs: makeSeries(rowsKept) });
  const ev = m.tideEvents.find((e) => Math.abs(e.t - peak.t) < MINUTE);
  assert.ok(ev, 'the high is in the window');
  assert.equal(ev.gap, true);
  assert.equal(ev.obs, undefined);
  // The other observed highs are still matched.
  assert.ok(m.tideEvents.some((e) => e.kind === 'H' && e.obs));
});

test('the plotted range is measured in tidal cycles from the time of interest by default', () => {
  const r = plotRange(T, createCycleMapper({ lag: LUNAR_DAY }), { before: 2, after: 0.5, anchor: 'toi' });
  assert.equal(r.windowStart, T - 2 * LUNAR_DAY);
  assert.equal(r.windowEnd, T + 0.5 * LUNAR_DAY);
  assert.equal(r.n, 3);
  assert.deepEqual(r.bounds, [T, T - LUNAR_DAY, T - 2 * LUNAR_DAY, T - 3 * LUNAR_DAY]);
});

test('a short range keeps the comparison point as a moment without widening the plot', () => {
  const r = plotRange(T, createCycleMapper({ lag: LUNAR_DAY }), { before: 0.5, after: 0, anchor: 'toi' });
  assert.equal(r.n, 2);
  assert.equal(r.windowStart, T - 0.5 * LUNAR_DAY);
  assert.equal(r.windowEnd, T);
});

test('the range can be measured from the comparison point', () => {
  const lag = 3 * 24 * HOUR;
  const r = plotRange(T, createCycleMapper({ lag }), { before: 1, after: 0.5, anchor: 'cmp' });
  assert.equal(r.anchorT, T - lag);
  assert.equal(r.windowStart, T - lag - LUNAR_DAY);
  assert.equal(r.windowEnd, T - lag + 0.5 * LUNAR_DAY);
  // The time of interest is after the plotted range; it is still the first moment.
  assert.equal(r.n, 2);
  assert.equal(r.bounds[0], T);
});

test('earlier moments are at most one per tidal cycle of the range', () => {
  const r = plotRange(T, createCycleMapper({ lag: HOUR }), { before: 2, after: 0.5, anchor: 'toi' });
  assert.deepEqual(r.bounds.slice(0, r.n), [T, T - HOUR, T - 2 * HOUR]);
  // An earlier moment just before the range counts, and the plot starts there.
  const s = plotRange(T, createCycleMapper({ lag: 25 * HOUR }), { before: 2, after: 0.5, anchor: 'toi' });
  assert.equal(s.n, 3);
  assert.equal(s.windowStart, T - 50 * HOUR);
});

test('matching at the comparison point makes non-tidal (observed − tide) the non-tidal change', () => {
  const m = withEvents({ lag: NaN, alignMode: 'cmp' });
  assert.equal(m.offset.mode, 'cmp');
  const now = m.moments[0];
  const prev = m.moments[1];
  assert.ok(Math.abs(prev.resid) < 1e-9, `residual at the comparison point ${prev.resid}`);
  assert.ok(Math.abs(now.resid - now.dNonTidal) < 1e-9);
  // Without a reading at the comparison point, the observed mean is used instead.
  const rowsKept = [];
  for (let i = 0; i < OBS.length; i++) if (Math.abs(OBS.t[i] - m.C) > 2 * HOUR) rowsKept.push([OBS.t[i], OBS.v[i]]);
  const g = withEvents({ lag: NaN, alignMode: 'cmp', obs: makeSeries(rowsKept) });
  assert.equal(g.offset.mode, 'auto');
  assert.match(g.offset.note, /^No observed reading at the comparison point to match, so the observed mean over the plotted range is used\.$/);
});

// The anomaly at the alternative site (a NOAA station nearby), as config.js defines it.
const ALT = { kind: 'noaa-surge', alternative: true, station: '9415144', place: 'Port Chicago', label: 'Water level anomaly (alternative site)', units: 'ft', decimals: 2, maxGapMin: 60 };
const altLoaded = (v) => ({ key: 'anomaly', def: ALT, series: makeSeries(rows(() => v, T, 500, 6 * MINUTE)) });

test('the site’s own anomaly is shown when the site has observed data, and says so', () => {
  const m = model({ siteCovariates: { anomalyAlt: ALT } });
  assert.equal(m.anomaly.source, 'site');
  assert.equal(m.anomaly.reason, '');
  assert.equal(
    m.anomaly.why,
    'Non-tidal water level (observed minus tide) at Test itself (CDEC TST − NOAA 1234567, tide-only curve shifted +1.34 ft for the datum conversion). Shown because Test has observed data for this period.',
  );
  assert.equal(model({ covariates: [] }).anomaly, null);
});

test('without observed data the alternative site’s anomaly is shown, with why', () => {
  // First pass: the site's own anomaly has no data, so the caller loads the alternative site's.
  const first = model({ obs: emptySeries(), siteCovariates: { anomalyAlt: ALT } });
  assert.equal(first.anomaly.source, 'none');
  assert.equal(first.anomaly.reason, 'Test has no observed data for this period');
  const m = model({ obs: emptySeries(), siteCovariates: { anomalyAlt: ALT }, covariates: [altLoaded(0.2)] });
  assert.equal(m.anomaly.source, 'alternative');
  assert.equal(m.anomaly.place, 'Port Chicago');
  assert.match(m.anomaly.why, /^Test has no observed data for this period \(gap in the CDEC record\), so this is the anomaly at Port Chicago \(NOAA 9415144\), the alternative site: /);
  const a = m.covariates.find((c) => c.key === 'anomaly');
  assert.equal(a.atT, 0.2);
  // The summary gives the values and the same explanation.
  const text = buildStatement(m, 'America/Los_Angeles').map(flat).join('\n');
  assert.match(text, /\nWater level anomaly at Port Chicago \(alternative site\): \+0\.20 ft at the time of interest and \+0\.20 ft at the comparison point\. Test has no observed data/);
});

test('a site with tide only uses the alternative site; with neither, the summary says why', () => {
  const p = model({ obsSource: null, datumOffset: null, obs: emptySeries(), siteCovariates: { anomalyAlt: ALT }, covariates: [altLoaded(-0.1)] });
  assert.equal(p.anomaly.source, 'alternative');
  assert.match(p.anomaly.why, /^Test has no observed water level, so this is the anomaly at Port Chicago/);
  // A NOAA gauge with a gap and no alternative site (San Francisco's case).
  const g = model({ obsSource: NOAA_OBS, datumOffset: { value: 0, label: 'Same datum' }, obs: emptySeries() });
  assert.equal(g.anomaly.source, 'none');
  assert.equal(g.anomaly.why, 'Test has no observed data for this period (gap in the NOAA record), and there is no alternative site for it.');
  const text = buildStatement(g, 'America/Los_Angeles').map(flat).join('\n');
  assert.match(text, /\nWater level anomaly: not available for this period\. Test has no observed data/);
  // The alternative site loaded but empty too.
  const e = model({ obs: emptySeries(), siteCovariates: { anomalyAlt: ALT }, covariates: [{ key: 'anomaly', def: ALT, series: emptySeries() }] });
  assert.equal(e.anomaly.source, 'none');
  assert.match(e.anomaly.why, /, and the alternative site, Port Chicago \(NOAA 9415144\), has no data for this period either\.$/);
});
