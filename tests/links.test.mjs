import test from 'node:test';
import assert from 'node:assert/strict';
import { cdecDateParam, cdecQueryUrl, cdecCsvUrl, noaaPredictionsPageUrl, noaaWaterLevelsPageUrl, noaaApiCsvUrl } from '../js/links.js';

const t0 = Date.parse('2026-12-08T09:00:00Z'); // Dec 8, 1:00 AM PST
const t1 = Date.parse('2026-12-10T07:30:00Z'); // Dec 9, 11:30 PM PST

test('CDEC date parameter is Pacific clock time', () => {
  assert.equal(cdecDateParam(Date.parse('2026-12-08T20:00:00Z')), '08-Dec-2026+12:00'); // PST
  assert.equal(cdecDateParam(Date.parse('2026-07-15T19:30:00Z')), '15-Jul-2026+12:30'); // PDT
});

test('CDEC station page covers the window, or shows the latest data without one', () => {
  const end = Date.parse('2026-12-08T20:00:00Z');
  assert.equal(cdecQueryUrl('MAL', end - 12 * 3600e3, end), 'https://cdec.water.ca.gov/dynamicapp/QueryF?s=MAL&d=08-Dec-2026+12:00&span=12hours');
  assert.equal(cdecQueryUrl('MAL', t0, t1), 'https://cdec.water.ca.gov/dynamicapp/QueryF?s=MAL&d=09-Dec-2026+23:30&span=47hours');
  assert.equal(cdecQueryUrl('MAL'), 'https://cdec.water.ca.gov/dynamicapp/QueryF?s=MAL');
});

test('CDEC CSV request ends the day after the window (End is inclusive at midnight)', () => {
  const u = new URL(cdecCsvUrl({ station: 'MAL', sensor: 1, dur: 'E' }, t0, t1));
  assert.equal(u.searchParams.get('Stations'), 'MAL');
  assert.equal(u.searchParams.get('SensorNums'), '1');
  assert.equal(u.searchParams.get('Start'), '2026-12-08');
  assert.equal(u.searchParams.get('End'), '2026-12-10');
});

test('NOAA pages use the Pacific dates of the window', () => {
  const p = new URL(noaaPredictionsPageUrl('9414290', 'MLLW', t0, t1));
  assert.equal(p.origin + p.pathname, 'https://tidesandcurrents.noaa.gov/noaatidepredictions.html');
  assert.equal(p.searchParams.get('id'), '9414290');
  assert.equal(p.searchParams.get('bdate'), '20261208');
  assert.equal(p.searchParams.get('edate'), '20261209');
  assert.equal(p.searchParams.get('datum'), 'MLLW');
  assert.ok(p.href.includes('timezone=LST/LDT'));
  const w = new URL(noaaWaterLevelsPageUrl('9414290', 'MLLW', t0, t1));
  assert.equal(w.searchParams.get('interval'), '6');
  assert.equal(w.searchParams.get('edate'), '20261209');
  assert.equal(new URL(noaaPredictionsPageUrl('9414290', 'MLLW')).searchParams.get('bdate'), null);
});

test('NOAA API link asks for CSV in local time for the window', () => {
  const api = new URL(noaaApiCsvUrl('predictions', '9414290', t0, t1, { datum: 'MLLW', interval: '6' }));
  assert.equal(api.searchParams.get('product'), 'predictions');
  assert.equal(api.searchParams.get('begin_date'), '20261208 01:00');
  assert.equal(api.searchParams.get('end_date'), '20261209 23:30');
  assert.equal(api.searchParams.get('time_zone'), 'lst_ldt');
  assert.equal(api.searchParams.get('format'), 'csv');
  assert.equal(api.searchParams.get('interval'), '6');
  assert.equal(api.searchParams.get('application'), 'tide_cycle_explorer');
});
