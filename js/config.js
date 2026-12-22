// Site and data-source configuration. Add a site by appending to SITES (or use
// "Add a custom site…" in the app, which stores its definition in the browser).

export const APP_NAME = 'Tide Cycle Explorer';

/** Identifies this app to the NOAA CO-OPS API (generic, no personal details). */
export const NOAA_APPLICATION = 'tide_cycle_explorer';
export const NOAA_API_URL = 'https://api.tidesandcurrents.noaa.gov/api/prod/datagetter';
export const CDEC_BASE_URL = 'https://cdec.water.ca.gov/dynamicapp/req/';

/**
 * CDEC does not send CORS headers, so a page hosted on GitHub Pages cannot read it
 * directly. When the app is opened through `node server.mjs` it uses that server's
 * proxy. On a static host it uses the snapshot files published by the GitHub Action
 * (data/), and, if set, this proxy — e.g. the Cloudflare Worker in proxy/. `{url}` is
 * replaced by the encoded CDEC URL. It can also be set per browser in Settings.
 */
export const CDEC_PROXY_TEMPLATE = '';

/** Free public CORS proxies — unreliable; only tried when enabled in Settings. */
export const PUBLIC_CORS_PROXIES = [
  'https://api.allorigins.win/raw?url={url}',
  'https://api.codetabs.com/v1/proxy/?quest={rawurl}',
  'https://corsproxy.io/?url={url}',
];

/** Days of CDEC data the GitHub Action snapshots for static hosting. */
export const SNAPSHOT_DAYS = 45;

export const DEFAULTS = {
  site: 'MAL',
  // Plot range, in tidal cycles (mean tidal days, 24 h 50 min) before and after the anchor:
  // the time of interest ('toi') or the comparison point ('cmp').
  before: 2,
  after: 0.5,
  anchor: 'toi',
  view: 'abs',
  align: 'auto',
  customOffset: 0,
  tz: 'pacific',
  covariates: ['pressure', 'wind'],
  moon: false,
};

/**
 * Covariate groups, in display order (the anomaly panel comes first, under the water level).
 * Each site maps a group to a concrete source. The water level anomaly is the site's own
 * (`anomaly`); when the site has none for the plotted period, `anomalyAlt` (the anomaly at
 * a NOAA station nearby, the "alternative site") is shown instead.
 */
export const COVARIATE_GROUPS = [
  { key: 'anomaly', label: 'Water level anomaly', short: 'Anomaly' },
  { key: 'pressure', label: 'Barometric pressure', short: 'Pressure' },
  { key: 'wind', label: 'Wind', short: 'Wind' },
  { key: 'airtemp', label: 'Air temperature', short: 'Air temp.' },
  { key: 'outflow', label: 'Delta outflow', short: 'Outflow' },
];

/** Groups for the site menu. */
export const REGIONS = [
  { key: 'delta', label: 'Delta and Suisun Bay (CDEC stage)' },
  { key: 'bay', label: 'San Francisco Bay (NOAA gauges)' },
];

const PORT_CHICAGO = { id: '9415144', name: 'Port Chicago' };
const SAN_FRANCISCO = { id: '9414290', name: 'San Francisco' };

/** Display name of a datum code ('NAVD' is NOAA's code for NAVD88). */
export function datumName(code) {
  return code === 'NAVD' ? 'NAVD88' : code || '';
}

/** "CDEC MAL", "NOAA 9414290", or '' for a site without observed data. */
export function obsSourceLabel(site) {
  const o = site && site.obs;
  if (!o) return '';
  return `${o.source === 'noaa' ? 'NOAA' : 'CDEC'} ${o.station}`;
}

const cov = {
  noaaPressure: (st = PORT_CHICAGO) => ({
    kind: 'noaa-met',
    product: 'air_pressure',
    station: st.id,
    label: 'Barometric pressure',
    source: `NOAA ${st.id} ${st.name}`.trim(),
    units: 'mb',
    decimals: 1,
    maxGapMin: 60,
  }),
  noaaWind: (st = PORT_CHICAGO) => ({
    kind: 'noaa-wind',
    station: st.id,
    label: 'Wind speed',
    source: `NOAA ${st.id} ${st.name}`.trim(),
    units: 'kn',
    decimals: 0,
    maxGapMin: 60,
  }),
  noaaAirTemp: (st = PORT_CHICAGO) => ({
    kind: 'noaa-met',
    product: 'air_temperature',
    station: st.id,
    label: 'Air temperature',
    source: `NOAA ${st.id} ${st.name}`.trim(),
    units: '°F',
    decimals: 0,
    maxGapMin: 60,
  }),
  /** `fallback` is used when CDEC has no data for the period (or cannot be reached). */
  cdecWind: (station, stationName, fallback) => ({
    kind: 'cdec-wind',
    station,
    speedSensor: 9,
    dirSensor: 10,
    dur: 'E',
    label: 'Wind speed',
    source: `CDEC ${station} ${stationName}`,
    units: 'mph',
    decimals: 0,
    maxGapMin: 60,
    fallback,
  }),
  cdecAirTemp: (station, stationName, fallback) => ({
    kind: 'cdec',
    station,
    sensor: 4,
    dur: 'E',
    label: 'Air temperature',
    source: `CDEC ${station} ${stationName}`,
    units: '°F',
    decimals: 0,
    maxGapMin: 60,
    fallback,
  }),
  /**
   * NOAA observed minus NOAA tide only at another station (same datum, so exact): the
   * alternative site, shown only when a site has no water level anomaly of its own.
   */
  noaaSurge: (st = PORT_CHICAGO, datum = 'NAVD') => ({
    kind: 'noaa-surge',
    alternative: true,
    station: st.id,
    datum,
    label: 'Water level anomaly (alternative site)',
    short: 'Anomaly, alt. site',
    legend: 'Water level anomaly (alternative site)',
    lineLabel: 'Water level anomaly (alternative site)',
    place: st.name,
    // A different place from the site, so its own colour (the site's anomaly is teal).
    colorKey: 'surge',
    panel: 'anomaly',
    source: `NOAA ${st.id} ${st.name}: non-tidal water level (observed − tide)`,
    units: 'ft',
    decimals: 2,
    maxGapMin: 60,
  }),
  /**
   * Non-tidal (observed minus tide) at the site's own gauge, with the datum conversion (not the
   * plotted-cycle mean), so it keeps its level like the bay anomaly. Derived in analysis.js
   * from the series already loaded.
   */
  gaugeAnomaly: (site) => ({
    kind: 'gauge-anomaly',
    label: 'Water level anomaly',
    short: 'Anomaly',
    legend: 'Water level anomaly',
    lineLabel: 'Water level anomaly',
    place: site.name,
    panel: 'anomaly',
    source:
      site.obs.source === 'noaa' && site.obs.station === site.noaa.station
        ? `NOAA ${site.noaa.station}: non-tidal water level (observed − tide)`
        : `${obsSourceLabel(site)} ${site.obs.source === 'noaa' ? 'water level' : site.obs.label} − NOAA ${site.noaa.station} prediction; ` +
          (site.datumOffset ? site.datumOffset.label : 'relative to the plotted range (no datum conversion known)'),
    units: 'ft',
    decimals: 2,
    maxGapMin: 45,
  }),
  deltaOutflow: () => ({
    kind: 'cdec',
    station: 'DTO',
    sensor: 23,
    dur: 'D',
    label: 'Net Delta outflow (daily)',
    source: 'CDEC DTO (DWR Delta outflow index)',
    units: 'cfs',
    decimals: 0,
    step: true,
    maxGapMin: 3 * 24 * 60,
  }),
};

const cdecStage = (station) => ({ source: 'cdec', station, sensor: 1, dur: 'E', label: 'RIV STAGE', units: 'ft', datum: 'NAVD88', timeZone: 'America/Los_Angeles' });

/** A NOAA water-level station used for both observed water level and predictions. */
function baySite(id, name, longName, { reference = SAN_FRANCISCO } = {}) {
  const st = { id, name };
  const covariates = { pressure: cov.noaaPressure(st), wind: cov.noaaWind(st) };
  // The alternative site for the anomaly: San Francisco, except at San Francisco itself.
  if (reference) covariates.anomalyAlt = cov.noaaSurge(reference, 'MLLW');
  covariates.airtemp = cov.noaaAirTemp(st);
  covariates.outflow = cov.deltaOutflow();
  return {
    id,
    name,
    longName,
    region: 'bay',
    obs: { source: 'noaa', station: id, label: 'Water level', units: 'ft', datum: 'MLLW' },
    noaa: { station: id, name, datum: 'MLLW' },
    datumOffset: {
      value: 0,
      label: 'Same datum (NOAA observed and tide only, MLLW)',
      note: `Observed water level and predictions both come from NOAA ${id}, relative to MLLW, so no conversion is needed.`,
    },
    // Show the predictions as published, so values match NOAA's own pages.
    alignDefault: 'datum',
    covariates,
  };
}

/**
 * obs:    the observed series. { source: 'cdec', station, sensor, dur (E = event/15-min,
 *         H = hourly), timeZone } or { source: 'noaa', station, datum }, or null for a
 *         site with tide only. CDEC timestamps for these DWR stations are local
 *         Pacific clock time (they skip the spring-forward hour), so they are read in
 *         America/Los_Angeles.
 * noaa:   NOAA CO-OPS tide-prediction station and the datum to request.
 * datumOffset: feet to add to predictions to express them in the observed datum, when
 *         known or estimated; null if unknown (then "match observed mean" is used).
 * alignDefault: alignment used until the user picks one (default DEFAULTS.align).
 */
export const SITES = [
  {
    id: 'MAL',
    name: 'Mallard Island',
    longName: 'Sacramento River at Mallard Island',
    region: 'delta',
    obs: cdecStage('MAL'),
    noaa: { station: '9415112', name: 'Mallard Island Ferry Wharf', datum: 'MLLW' },
    datumOffset: {
      value: 1.34,
      label: 'MLLW → NAVD88 (estimated +1.34 ft)',
      // Wording after "predictions" in notes and captions.
      phrase: 'converted from MLLW to NAVD88 with an estimated +1.34 ft',
      // Datum sheets the estimate is built from (linked in the Documentation tab).
      stations: ['9415112', '9415144'],
      note:
        'NOAA publishes no NAVD88 tie for 9415112 and no longer records water level there. Estimated as Port Chicago (9415144) mean sea level in NAVD88 (+3.66 ft) ' +
        'minus Mallard Island’s MSL−MLLW (2.32 ft), assuming equal mean sea level at the two stations (1983–2001 epoch).',
    },
    covariates: {
      pressure: cov.noaaPressure(),
      wind: cov.cdecWind('MAL', 'Mallard Island', cov.noaaWind()),
      anomalyAlt: cov.noaaSurge(),
      airtemp: cov.cdecAirTemp('MAL', 'Mallard Island', cov.noaaAirTemp()),
      outflow: cov.deltaOutflow(),
    },
  },
  {
    id: 'ANH',
    name: 'Antioch',
    longName: 'San Joaquin River at Antioch',
    region: 'delta',
    obs: cdecStage('ANH'),
    noaa: { station: '9415064', name: 'Antioch', datum: 'MLLW' },
    datumOffset: null,
    covariates: { pressure: cov.noaaPressure(), wind: cov.noaaWind(), anomalyAlt: cov.noaaSurge(), airtemp: cov.noaaAirTemp(), outflow: cov.deltaOutflow() },
  },
  {
    id: 'MRZ',
    name: 'Martinez',
    longName: 'Carquinez Strait at Martinez',
    region: 'delta',
    obs: cdecStage('MRZ'),
    noaa: { station: '9415102', name: 'Martinez-Amorco Pier', datum: 'NAVD' },
    datumOffset: { value: 0, label: 'Same datum (NOAA predictions requested in NAVD88)', note: 'NOAA 9415102 has a published NAVD88 tie.' },
    covariates: {
      pressure: cov.noaaPressure({ id: '9415102', name: 'Martinez-Amorco Pier' }),
      wind: cov.noaaWind({ id: '9415102', name: 'Martinez-Amorco Pier' }),
      anomalyAlt: cov.noaaSurge(),
      airtemp: cov.noaaAirTemp(),
      outflow: cov.deltaOutflow(),
    },
  },
  {
    id: 'RVB',
    name: 'Rio Vista',
    longName: 'Sacramento River at Rio Vista Bridge',
    region: 'delta',
    obs: cdecStage('RVB'),
    noaa: { station: '9415316', name: 'Rio Vista', datum: 'MLLW' },
    datumOffset: null,
    covariates: { pressure: cov.noaaPressure(), wind: cov.noaaWind(), anomalyAlt: cov.noaaSurge(), airtemp: cov.noaaAirTemp(), outflow: cov.deltaOutflow() },
  },
  {
    id: 'CSE',
    name: 'Collinsville',
    longName: 'Sacramento River at Collinsville',
    region: 'delta',
    obs: cdecStage('CSE'),
    // Subordinate NOAA station: only high/low predictions are published; the app draws a
    // smooth curve through them.
    noaa: { station: '9415176', name: 'Collinsville', datum: 'MLLW', hiloOnly: true },
    datumOffset: null,
    covariates: { pressure: cov.noaaPressure(), wind: cov.noaaWind(), anomalyAlt: cov.noaaSurge(), airtemp: cov.noaaAirTemp(), outflow: cov.deltaOutflow() },
  },
  baySite('9414290', 'San Francisco', 'San Francisco Bay at San Francisco (Golden Gate)', { reference: null }),
  baySite('9414863', 'Richmond', 'Central San Francisco Bay at Richmond'),
  baySite('9414750', 'Alameda', 'Central San Francisco Bay at Alameda'),
  baySite('9414523', 'Redwood City', 'South San Francisco Bay at Redwood City'),
];
for (const s of SITES) if (s.obs) s.covariates.anomaly = cov.gaugeAnomaly(s);

/**
 * Build a site definition from the "Custom site" form fields. Observed data comes from a
 * CDEC sensor, from NOAA water level at the prediction station, or nowhere (predictions
 * only). Entries saved before `obsSource` existed have a CDEC station and stay CDEC sites.
 */
export function customSite(f) {
  const noaaStation = String(f.noaaStation || '').trim();
  const noaaDatum = f.noaaDatum || 'MLLW';
  const cdecStation = String(f.cdecStation || '').trim().toUpperCase();
  const source = f.obsSource || (cdecStation ? 'cdec' : 'noaa');
  let obs = null;
  if (source === 'cdec' && cdecStation) {
    const sensor = Number(f.cdecSensor) || 1;
    obs = { source: 'cdec', station: cdecStation, sensor, dur: f.cdecDur || 'E', label: 'Sensor ' + sensor, units: 'ft', datum: 'station datum', timeZone: 'America/Los_Angeles' };
  } else if (source === 'noaa' && noaaStation) {
    obs = { source: 'noaa', station: noaaStation, label: 'Water level', units: 'ft', datum: noaaDatum };
  }
  let datumOffset = null;
  if (obs && obs.source === 'noaa') {
    datumOffset = { value: 0, label: `Same datum (NOAA observed and tide only, ${datumName(noaaDatum)})`, note: `Both series come from NOAA ${noaaStation}.` };
  } else if (Number.isFinite(f.offset)) {
    const s = `${f.offset >= 0 ? '+' : '−'}${Math.abs(f.offset)} ft`;
    datumOffset = { value: f.offset, label: `User offset (${s})`, phrase: `shifted ${s} by the offset entered for this site`, note: 'Entered in the custom site form.' };
  }
  const metId = String(f.metStation || '').trim() || (obs && obs.source === 'noaa' ? noaaStation : PORT_CHICAGO.id);
  const met = { id: metId, name: metId === PORT_CHICAGO.id ? PORT_CHICAGO.name : '' };
  const name = f.name || (obs && obs.source === 'cdec' ? `${cdecStation} / ${noaaStation}` : `NOAA ${noaaStation}`);
  const site = {
    id: f.id,
    custom: true,
    region: 'custom',
    name,
    longName: f.name || (obs && obs.source === 'cdec' ? `CDEC ${cdecStation} with NOAA ${noaaStation}` : `NOAA ${noaaStation}`),
    obs,
    noaa: { station: noaaStation, name: '', datum: noaaDatum },
    datumOffset,
    alignDefault: obs && obs.source === 'noaa' ? 'datum' : undefined,
    covariates: { pressure: cov.noaaPressure(met), wind: cov.noaaWind(met), anomalyAlt: cov.noaaSurge(), airtemp: cov.noaaAirTemp(met), outflow: cov.deltaOutflow() },
  };
  if (obs) site.covariates.anomaly = cov.gaugeAnomaly(site);
  return site;
}

/** Every CDEC series a site uses (observed + CDEC covariates), for snapshots. */
export function cdecSeriesForSite(site) {
  const list = [];
  if (site.obs && site.obs.source === 'cdec') list.push({ station: site.obs.station, sensor: site.obs.sensor, dur: site.obs.dur });
  for (const c of Object.values(site.covariates || {})) {
    if (c.kind === 'cdec') list.push({ station: c.station, sensor: c.sensor, dur: c.dur });
    if (c.kind === 'cdec-wind') {
      list.push({ station: c.station, sensor: c.speedSensor, dur: c.dur });
      list.push({ station: c.station, sensor: c.dirSensor, dur: c.dur });
    }
  }
  return list;
}

export function cdecSeriesKey({ station, sensor, dur }) {
  return `${station}_${sensor}_${dur}`;
}
