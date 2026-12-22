import test from 'node:test';
import assert from 'node:assert/strict';
import { windForecastUrl, parseWindForecast, joinAtLastObs, inflowFromNwps, outflowForecastSeries } from '../js/covforecast.js';
import { makeSeries } from '../js/tides.js';
import { zonedToEpoch, HOUR, DAY } from '../js/time.js';

const PT = 'America/Los_Angeles';

test('wind forecast URL asks for the observed units', () => {
  assert.match(windForecastUrl(38.05, -121.9, 'mph'), /wind_speed_unit=mph/);
  assert.match(windForecastUrl(38.05, -121.9, 'kn'), /wind_speed_unit=kn/);
  assert.match(windForecastUrl(38.05, -121.9, 'kn'), /latitude=38.05&longitude=-121.9/);
});

test('parseWindForecast skips nulls', () => {
  const s = parseWindForecast({ hourly: { time: ['2026-12-22T00:00', '2026-12-22T01:00', '2026-12-22T02:00'], wind_speed_10m: [5, null, 7] } });
  assert.equal(s.length, 2);
  assert.equal(s.t[0], Date.UTC(2026, 11, 22, 0));
  assert.equal(s.v[1], 7);
});

test('joinAtLastObs starts at the latest observation', () => {
  const obs = makeSeries([[0, 1], [HOUR, 2]]);
  const fc = makeSeries([[0, 9], [HOUR, 9], [2 * HOUR, 3], [3 * HOUR, 4]]);
  const j = joinAtLastObs(obs, fc);
  assert.deepEqual([...j.t], [HOUR, 2 * HOUR, 3 * HOUR]);
  assert.deepEqual([...j.v], [2, 3, 4]);
  assert.equal(joinAtLastObs(makeSeries([]), fc).length, 0);
});

test('outflow forecast: latest DTO plus the change in the inflow forecasts', () => {
  const mid = (d) => zonedToEpoch(2026, 12, d, 0, 0, PT);
  const obs = makeSeries([[mid(19), 10000], [mid(20), 12000]]);
  // Two inflows, forecast from 21 Dec: one rises by 1000 on 22 Dec, the other flat.
  const nwps = (vals) => ({
    forecast: {
      issuedTime: '2026-12-21T00:00:00Z',
      primaryUnits: 'ft',
      secondaryUnits: 'kcfs',
      data: vals.flatMap(([d, q]) => [0, 3, 6, 9, 12, 15, 18, 21].map((h) => ({ validTime: new Date(mid(d) + h * HOUR).toISOString(), primary: 1, secondary: q }))),
    },
  });
  const a = inflowFromNwps(nwps([[21, 20], [22, 21], [23, 21]]));
  const b = inflowFromNwps(nwps([[21, 5], [22, 5], [23, 5]]));
  const s = outflowForecastSeries(obs, [a, b], 3);
  assert.equal(s.t[0], mid(20));
  assert.equal(s.v[0], 12000);
  assert.equal(s.t[1], mid(21));
  assert.equal(s.v[1], 12000);
  assert.equal(s.v[2], 13000);
  assert.equal(s.v[3], 13000);
  // The last point closes the last day's step.
  assert.ok(s.t[s.length - 1] > mid(23) && s.t[s.length - 1] < mid(23) + DAY);
  assert.equal(outflowForecastSeries(obs, [a], 3).length, 0);
});
