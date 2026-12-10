import test from 'node:test';
import assert from 'node:assert/strict';
import { SITES, COVARIATE_GROUPS, customSite, cdecSeriesForSite, obsSourceLabel } from '../js/config.js';

const site = (id) => SITES.find((s) => s.id === id);

test('the four NOAA bay sites use NOAA water level and need no CDEC data', () => {
  for (const id of ['9414290', '9414863', '9414750', '9414523']) {
    const s = site(id);
    assert.ok(s, id);
    assert.equal(s.obs.source, 'noaa');
    assert.equal(s.obs.station, id);
    assert.equal(s.noaa.station, id);
    assert.equal(s.datumOffset.value, 0);
    assert.equal(s.alignDefault, 'datum');
    assert.equal(s.covariates.anomaly.kind, 'gauge-anomaly');
    assert.equal(s.covariates.pressure.station, id);
    assert.equal(s.covariates.airtemp.product, 'air_temperature');
    // Only the Delta outflow index comes from CDEC.
    assert.deepEqual(cdecSeriesForSite(s), [{ station: 'DTO', sensor: 23, dur: 'D' }]);
  }
  // San Francisco is the alternative site for the other bay sites, and has none itself.
  assert.equal(site('9414290').covariates.anomalyAlt, undefined);
  assert.equal(site('9414523').covariates.anomalyAlt.station, '9414290');
  assert.equal(site('9414523').covariates.anomalyAlt.panel, site('9414523').covariates.anomaly.panel);
});

test('one water level anomaly toggle, with the alternative site labelled as such', () => {
  const groups = COVARIATE_GROUPS.map((g) => g.key);
  assert.equal(groups[0], 'anomaly');
  assert.ok(!groups.includes('surge'));
  const mal = site('MAL');
  assert.equal(mal.covariates.anomaly.lineLabel, 'Water level anomaly');
  assert.equal(mal.covariates.anomalyAlt.lineLabel, 'Water level anomaly (alternative site)');
  assert.equal(mal.covariates.anomalyAlt.place, 'Port Chicago');
  assert.equal(mal.covariates.anomalyAlt.alternative, true);
  // A site with predictions only still has the alternative site's anomaly.
  const none = customSite({ id: 'X-9415020-P', noaaStation: '9415020', obsSource: 'none' });
  assert.equal(none.covariates.anomalyAlt.station, '9415144');
});

test('Mallard keeps CDEC observations, with NOAA fallbacks for wind and air temperature', () => {
  const mal = site('MAL');
  assert.equal(obsSourceLabel(mal), 'CDEC MAL');
  assert.equal(mal.covariates.wind.fallback.kind, 'noaa-wind');
  assert.equal(mal.covariates.airtemp.fallback.product, 'air_temperature');
  assert.equal(mal.covariates.anomaly.panel, mal.covariates.anomalyAlt.panel);
  assert.deepEqual(
    cdecSeriesForSite(mal).map((s) => `${s.station}_${s.sensor}`),
    ['MAL_1', 'MAL_9', 'MAL_10', 'MAL_4', 'DTO_23'],
  );
});

test('custom sites do not need a CDEC station', () => {
  const noaa = customSite({ id: 'X-9415020', noaaStation: '9415020', obsSource: 'noaa' });
  assert.equal(noaa.obs.source, 'noaa');
  assert.equal(noaa.datumOffset.value, 0);
  assert.equal(noaa.alignDefault, 'datum');
  assert.equal(noaa.covariates.pressure.station, '9415020');
  assert.deepEqual(cdecSeriesForSite(noaa).map((s) => s.station), ['DTO']);

  const none = customSite({ id: 'X-9415020-P', noaaStation: '9415020', obsSource: 'none' });
  assert.equal(none.obs, null);
  assert.equal(none.covariates.anomaly, undefined);
  assert.equal(none.covariates.pressure.station, '9415144');

  const cdec = customSite({ id: 'X-ANH-9415064', obsSource: 'cdec', cdecStation: 'anh', cdecSensor: 1, noaaStation: '9415064', offset: 1.2 });
  assert.equal(cdec.obs.station, 'ANH');
  assert.equal(cdec.datumOffset.value, 1.2);
});

test('custom sites saved before the observed-source choice stay CDEC sites', () => {
  const old = customSite({ id: 'X-ANH-9415064', name: '', cdecStation: 'ANH', cdecSensor: 1, cdecDur: 'E', noaaStation: '9415064', noaaDatum: 'MLLW', offset: null, metStation: '9415144' });
  assert.equal(old.obs.source, 'cdec');
  assert.equal(old.obs.station, 'ANH');
  assert.equal(old.datumOffset, null);
  assert.equal(old.covariates.pressure.station, '9415144');
});
