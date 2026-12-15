import test from 'node:test';
import assert from 'node:assert/strict';
import { HOUR, DAY, zonedToEpoch } from '../js/time.js';
import { makeSeries } from '../js/tides.js';
import { FT_PER_M, M3S_PER_CFS, REPORT } from '../js/mechanisms.js';
import {
  VAN_SICKLE,
  RESERVOIRS,
  forecastCdecSeries,
  dayNumber,
  dateOfDayNumber,
  dailyMeans,
  dailyAt,
  dailyOnOrBefore,
  routedRelease,
  splitOutflowEffect,
  outflowOutlook,
  firstSpanMean,
  storageLevel,
  releaseTrend,
  parseNwps,
  waterLevelOutlook,
  levelFor,
  PRESSURE_GRID,
  gridPoints,
  distanceKm,
  gridValue,
  findLows,
  ridgeBetween,
  lowLevel,
  analyzeRun,
  dailyWorst,
  modelsAgree,
  gridFromOpenMeteo,
  pressureEffectAtSite,
  fmtLatLon,
  afdSummary,
} from '../js/forecast.js';

const TZ = 'America/Los_Angeles';
const daily = (pairs) => ({ dn: pairs.map((p) => dayNumber(p[0])), v: pairs.map((p) => p[1]) });

test('day numbers round-trip', () => {
  assert.equal(dayNumber('1970-01-02'), 1);
  assert.equal(dateOfDayNumber(dayNumber('2026-12-15')), '2026-12-15');
});

test('reservoir list: every release has a CDEC series and a travel time', () => {
  for (const r of RESERVOIRS) {
    assert.ok(r.release.station && r.release.sensor && r.release.dur, r.key);
    assert.ok(r.lagDays > 0 && r.lagDays <= 8, r.key);
    assert.ok(r.capacityAf > 1e5, r.key);
  }
  const keys = forecastCdecSeries().map((s) => `${s.station}_${s.sensor}_${s.dur}`);
  assert.equal(new Set(keys).size, keys.length, 'no duplicates');
  assert.ok(keys.includes('DTO_23_D'));
  assert.ok(keys.includes('KES_23_D'));
  assert.ok(keys.includes('SHA_94_D'));
});

test('dailyMeans groups by Pacific date and drops thin days', () => {
  const t0 = zonedToEpoch(2026, 12, 14, 0, 0, TZ);
  const rows = [];
  for (let h = 0; h < 24; h++) rows.push([t0 + h * HOUR, 100 + h]);
  rows.push([t0 + 24 * HOUR, 999]); // one value on the 15th
  const d = dailyMeans(makeSeries(rows), TZ, 12);
  assert.deepEqual(d.dn, [dayNumber('2026-12-14')]);
  assert.equal(d.v[0], 111.5);
  assert.equal(dailyMeans(makeSeries(rows), TZ, 1).dn.length, 2);
});

test('dailyAt interpolates, holds the last value, and refuses long gaps', () => {
  const d = daily([['2026-12-01', 100], ['2026-12-02', 200], ['2026-12-10', 50]]);
  assert.equal(dailyAt(d, dayNumber('2026-12-01') + 0.5).v, 150);
  assert.ok(Number.isNaN(dailyAt(d, dayNumber('2026-12-05')).v));
  const late = dailyAt(d, dayNumber('2026-12-12'));
  assert.deepEqual(late, { v: 50, assumed: true });
  assert.ok(Number.isNaN(dailyAt(d, dayNumber('2026-11-30')).v));
  assert.equal(dailyOnOrBefore(d, dayNumber('2026-12-11')).v, 50);
  assert.ok(Number.isNaN(dailyOnOrBefore(d, dayNumber('2026-12-20')).v));
});

test('routed release is the release lagDays earlier', () => {
  const shasta = RESERVOIRS.find((r) => r.key === 'SHA');
  const d = daily([['2026-12-01', 4000], ['2026-12-02', 4000], ['2026-12-03', 10000], ['2026-12-04', 10000]]);
  assert.equal(routedRelease(shasta, d, dayNumber('2026-12-05')).v, 4000);
  assert.equal(routedRelease(shasta, d, dayNumber('2026-12-06')).v, 10000);
  assert.equal(routedRelease(shasta, d, dayNumber('2026-12-09')).assumed, true);
});

test('splitOutflowEffect: shares add up to the report effect, rest is unexplained', () => {
  const q = 283187; // DTO on 12 Jan 2017
  const s = splitOutflowEffect(q, { SHA: 32098, ORO: 20000 });
  const expected = (REPORT.outflowSlopeM * q * M3S_PER_CFS + REPORT.outflowInterceptM) * FT_PER_M * REPORT.factorPcToMal;
  assert.ok(Math.abs(s.total - expected) < 1e-9);
  assert.ok(Math.abs(s.effects.SHA + s.effects.ORO + s.effects.unexplained - s.total) < 1e-9);
  assert.equal(s.unexplained, q - 52098);
  // Below 600 m³/s the relation gives no effect.
  assert.equal(splitOutflowEffect(15000, { SHA: 5000 }).total, 0);
  // Exports can make the unexplained part negative.
  assert.ok(splitOutflowEffect(8000, { SHA: 10000 }).unexplained < 0);
});

test('outflowOutlook adds the forecast change in the inflows to the latest DTO', () => {
  const dto = daily([['2026-12-10', 20000], ['2026-12-11', 21000]]);
  // Forecasts start on the 13th; their first 24 h average 15000 and 2000.
  const fpt = { daily: daily([['2026-12-13', 15000], ['2026-12-14', 18000], ['2026-12-15', 25000]]), base: 15000 };
  const vns = { daily: daily([['2026-12-13', 2000], ['2026-12-14', 2000], ['2026-12-15', 3000]]), base: 2000 };
  const out = outflowOutlook(dto, [fpt, vns], ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16'].map(dayNumber));
  assert.deepEqual(out.map((o) => o.q).slice(0, 6), [20000, 21000, 21000, 21000, 24000, 32000]);
  assert.equal(out[0].fromDto, true);
  assert.equal(out[2].fromDto, false);
  assert.ok(Number.isNaN(out[6].q));
  assert.ok(Number.isNaN(outflowOutlook(dto, [], [dayNumber('2026-12-12')])[0].q));
  assert.equal(firstSpanMean([[0, 1], [HOUR, 3], [DAY, 100]]), 2);
});

test('storage and release levels', () => {
  assert.equal(storageLevel(310820, 311995).level, 1);
  assert.equal(storageLevel(320000, 311995).level, 2);
  assert.equal(storageLevel(2340854, 3252100).level, 0);
  assert.equal(storageLevel(1, NaN).level, -1);
  assert.equal(releaseTrend(16000, 4000).level, 1);
  assert.equal(releaseTrend(4400, 4000).level, 0);
  assert.equal(releaseTrend(800, 200).level, 0, 'small flows are not flagged');
});

test('parseNwps tells stage from flow by units', () => {
  const j = {
    observed: { issuedTime: '2026-12-15T13:45:00Z', primaryUnits: 'ft', secondaryUnits: 'kcfs', data: [{ validTime: '2026-12-15T13:30:00Z', primary: 5.2, secondary: -999 }] },
    forecast: {
      issuedTime: '2026-12-14T21:00:00Z',
      primaryUnits: 'kcfs',
      secondaryUnits: 'ft',
      data: [
        { validTime: '2026-12-14T22:00:00Z', primary: 7.17, secondary: 102.4 },
        { validTime: '2026-12-14T23:00:00Z', primary: -9999, secondary: 102.5 },
      ],
    },
  };
  const p = parseNwps(j);
  assert.deepEqual(p.observed.stage, [[Date.parse('2026-12-15T13:30:00Z'), 5.2]]);
  assert.deepEqual(p.observed.flow, []);
  assert.deepEqual(p.forecast.flow, [[Date.parse('2026-12-14T22:00:00Z'), 7170]]);
  assert.equal(p.forecast.stage.length, 2);
  assert.equal(p.forecast.issued, Date.parse('2026-12-14T21:00:00Z'));
  assert.deepEqual(parseNwps(null).forecast.stage, []);
});

test('waterLevelOutlook: peak, high tides and levels against the flood level', () => {
  const t0 = Date.parse('2026-12-15T00:00:00Z');
  const fc = [];
  for (let h = 0; h <= 48; h++) fc.push([t0 + h * HOUR, 5 + 2.5 * Math.cos((2 * Math.PI * (h - 6)) / 12.42)]);
  const highs = [
    { t: t0 + 6 * HOUR, v: 6.5, kind: 'HHW' },
    { t: t0 + 18.4 * HOUR, v: 6.0, kind: 'LHW' },
    { t: t0 + 100 * HOUR, v: 6.0, kind: 'HHW' }, // outside the forecast
  ];
  const o = waterLevelOutlook({ fc, pred: null, highs, flood: 7.84, interpPred: () => 4 });
  assert.equal(o.highs.length, 2);
  assert.ok(Math.abs(o.peak.v - 7.5) < 1e-6);
  assert.equal(o.level, 1, 'within 0.5 ft of 7.84');
  assert.ok(Math.abs(o.highs[0].nonTidal - 1.0) < 1e-6);
  assert.ok(Math.abs(o.nonTidalMean - 1) < 0.1);
  assert.equal(levelFor(7.9, 7.84), 2);
  assert.equal(levelFor(7.0, 7.84), 0);
});

/** A field with a round low of depth `p0` at (lat0, lon0) on a 1013 mb background. */
function field(lat0, lon0, p0, ridge = null) {
  return PRESSURE_GRID.lats.map((lat) =>
    PRESSURE_GRID.lons.map((lon) => {
      const d = distanceKm(lat, lon, lat0, lon0);
      let p = 1013 - (1013 - p0) * Math.exp(-((d / 900) ** 2));
      if (ridge) p += (ridge.p - 1013) * Math.exp(-((distanceKm(lat, lon, ridge.lat, ridge.lon) / 700) ** 2));
      return p;
    })
  );
}

test('grid helpers', () => {
  assert.equal(gridPoints().length, 84);
  assert.ok(Math.abs(distanceKm(0, 0, 0, 1) - 111.19) < 0.01);
  assert.ok(Math.abs(distanceKm(37.8, -122.4, 50, -145) - 2248) < 2);
  const f = field(50, -145, 960);
  assert.equal(gridValue(PRESSURE_GRID, f, 50, -145), f[4][6]);
  assert.ok(Number.isNaN(gridValue(PRESSURE_GRID, f, 70, -145)));
  assert.equal(fmtLatLon(50.2, -147.6), '50° N 148° W');
});

test('findLows refines the centre between grid points', () => {
  const f = field(47.5, -147.5, 950);
  const lows = findLows(PRESSURE_GRID, f);
  assert.equal(lows.length, 1);
  const [low] = lows;
  assert.ok(Math.abs(low.lat - 47.5) < 1.5 && Math.abs(low.lon + 147.5) < 1.5, JSON.stringify(low));
  assert.ok(low.p < low.gridP, 'refined below the grid value');
  assert.equal(low.edge, false);
});

test('a ridge between the low and California lowers the level', () => {
  const site = { lat: VAN_SICKLE.lat, lon: VAN_SICKLE.lon };
  const open = field(48, -140, 955);
  const blocked = field(48, -140, 955, { lat: 40, lon: -130, p: 1040 });
  const [lowO] = findLows(PRESSURE_GRID, open);
  const rO = ridgeBetween(PRESSURE_GRID, open, site, lowO);
  assert.ok(rO.p < 1020, `no ridge: ${rO.p}`);
  const dist = distanceKm(site.lat, site.lon, lowO.lat, lowO.lon);
  assert.equal(lowLevel(lowO, rO.p, dist), 2);
  const lowB = findLows(PRESSURE_GRID, blocked).sort((a, b) => a.p - b.p)[0];
  const rB = ridgeBetween(PRESSURE_GRID, blocked, site, lowB);
  assert.ok(rB.p >= 1020, `ridge: ${rB.p}`);
  assert.equal(lowLevel(lowB, rB.p, dist), 1);
  // Far away and moderate: low.
  assert.equal(lowLevel({ p: 975 }, 1010, 3500), 0);
  assert.equal(lowLevel({ p: 975 }, 1010, 2000), 1);
});

test('analyzeRun, dailyWorst and modelsAgree', () => {
  const site = { lat: VAN_SICKLE.lat, lon: VAN_SICKLE.lon };
  const t0 = Date.parse('2026-12-16T12:00:00Z');
  const run = { times: [t0, t0 + 6 * HOUR, t0 + DAY], p: [field(55, -160, 985), field(50, -150, 958), field(45, -135, 975)] };
  const steps = analyzeRun(run, site);
  assert.equal(steps.length, 3);
  assert.equal(steps[1].level, 2);
  const days = dailyWorst(steps, TZ);
  assert.equal(days.length, 2);
  assert.equal(days[0].level, 2);
  assert.equal(modelsAgree(steps[1], { low: { p: 962, lat: 50, lon: -151 } }), true);
  assert.equal(modelsAgree(steps[1], { low: { p: 985, lat: 50, lon: -151 } }), false);
  assert.equal(modelsAgree(steps[1], null), null);
});

test('gridFromOpenMeteo reshapes the point list and keeps 6-hourly steps', () => {
  const time = ['2026-12-15T00:00', '2026-12-15T01:00', '2026-12-15T06:00'];
  const json = gridPoints().map((pt, i) => ({ latitude: pt.lat, longitude: pt.lon, hourly: { time, pressure_msl: [1000 + i, 0, 900 + i] } }));
  const g = gridFromOpenMeteo(json);
  assert.deepEqual(g.times, [Date.parse('2026-12-15T00:00Z'), Date.parse('2026-12-15T06:00Z')]);
  assert.equal(g.p[0][0][0], 1000);
  assert.equal(g.p[1][6][11], 900 + 83);
  assert.throws(() => gridFromOpenMeteo(json.slice(1)));
});

test('pressure effect at the site follows the Mechanisms tab', () => {
  assert.ok(Math.abs(pressureEffectAtSite(REPORT.pressureInterceptM / -REPORT.pressureSlopeM)) < 1e-9);
  const e = pressureEffectAtSite(1000);
  assert.ok(e > 0.6 && e < 0.7, String(e));
});

test('afdSummary takes the key messages, else the synopsis', () => {
  const t = 'AFDSTO\n\n.KEY MESSAGES...\n \n - Cold mornings\n   and fog\n\n - Active weather this weekend\n\n&&\n\n.DISCUSSION...\nblah';
  assert.equal(afdSummary(t), '- Cold mornings and fog\n- Active weather this weekend');
  assert.equal(afdSummary('.SYNOPSIS...\nDry and mild.\n\n&&\n'), 'Dry and mild.');
  assert.equal(afdSummary('nothing'), '');
});
