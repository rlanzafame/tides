import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBulletins, observedExtreme, matchForecasts, groupTargets, statsByLead, bulletinUrl } from '../js/fcquality.js';
import { makeSeries } from '../js/tides.js';

// Shortened from the real bulletin of 3 Jan 2023 (two columns per block, as the IEM serves it).
const BULLETIN = `
731
FGUS56 KRSA 031832
RVFSAC

DELTA TIDE FORECAST
1031 AM PLT TUE JAN 03 2023

    MALLARD ISLAND             VENICE ISLAND
       [MLIC1]                    [VNCC1]
      TUE 01/03                  TUE 01/03
 11 45  AM       6.8         2 00  PM       7.6
  8 15  PM       1.7        11 30  PM       4.0
      WED 01/04                  WED 01/04
  2 15  AM       5.3         4 45  AM       6.5
  6 30  AM       4.5         9 15  AM       5.6

ALL THOSE AFFECTED BY RIVER CONDITIONS SHOULD REMAIN ALERT
`;

test('parses the issue time and the MLIC1 highs and lows of a bulletin', () => {
  const [b] = parseBulletins(BULLETIN, 'MLIC1');
  assert.equal(new Date(b.issued).toISOString(), '2023-01-03T18:31:00.000Z'); // 10:31 PST
  assert.deepEqual(b.extremes.map((e) => [new Date(e.t).toISOString().slice(0, 16), e.v, e.kind]), [
    ['2023-01-03T19:45', 6.8, 'H'],
    ['2023-01-04T04:15', 1.7, 'L'],
    ['2023-01-04T10:15', 5.3, 'H'],
    ['2023-01-04T14:30', 4.5, 'L'],
  ]);
});

test('reads the right-hand column for a point listed second', () => {
  const [b] = parseBulletins(BULLETIN, 'VNCC1');
  assert.deepEqual(b.extremes.map((e) => e.v), [7.6, 4.0, 6.5, 5.6]);
});

test('a corrected bulletin with the same issue time replaces the first; missing points are skipped', () => {
  const twice = BULLETIN + BULLETIN.replace('6.8', '6.9');
  const out = parseBulletins(twice, 'MLIC1');
  assert.equal(out.length, 1);
  assert.equal(out[0].extremes[0].v, 6.9);
  assert.equal(parseBulletins(BULLETIN, 'XXXC1').length, 0);
});

test('dates in a bulletin issued on 31 December roll over into the new year', () => {
  const dec = BULLETIN.replace('1031 AM PLT TUE JAN 03 2023', '1031 AM PST WED DEC 31 2025')
    .replace(/TUE 01\/03/g, 'WED 12/31')
    .replace(/WED 01\/04/g, 'THU 01/01');
  const [b] = parseBulletins(dec, 'MLIC1');
  assert.equal(new Date(b.extremes[2].t).toISOString().slice(0, 10), '2026-01-01');
});

// Observed: a pure 12.42-hour tide, amplitude 3 ft around 4 ft, every 15 minutes.
const T0 = Date.UTC(2023, 0, 3, 12);
const PERIOD = 12.42 * 3600e3;
const rows = [];
for (let t = T0; t < T0 + 3 * 86400e3; t += 15 * 60e3) rows.push([t, 4 + 3 * Math.cos((2 * Math.PI * (t - T0)) / PERIOD)]);
const OBS = makeSeries(rows);

test('finds the observed high and low near a forecast time, and nothing at the window edge', () => {
  const hi = observedExtreme(OBS, T0 + PERIOD + 40 * 60e3, 'H');
  assert.ok(Math.abs(hi.t - (T0 + PERIOD)) <= 15 * 60e3);
  assert.ok(hi.v > 6.9 && hi.v <= 7);
  const lo = observedExtreme(OBS, T0 + PERIOD / 2, 'L');
  assert.ok(lo.v < 1.1);
  // A high searched for at a low: the maximum is at the edge of the window, so no match.
  assert.equal(observedExtreme(OBS, T0 + PERIOD / 2, 'H'), null);
});

test('matches forecasts to observations, groups them by target and bins them by lead time', () => {
  const issued = T0 - 6 * 3600e3;
  const bulletins = [
    { issued, extremes: [{ t: T0 + PERIOD + 30 * 60e3, v: 7.5, kind: 'H' }] }, // 0.5 ft high, 30 min late, lead ~18.9 h
    { issued: issued + 12 * 3600e3, extremes: [{ t: T0 + PERIOD, v: 6.8, kind: 'H' }, { t: T0 + 10 * 86400e3, v: 7, kind: 'H' }] },
  ];
  const m = matchForecasts(bulletins, OBS);
  assert.equal(m.length, 2); // the one 10 days ahead has no observation
  assert.ok(Math.abs(m[0].err - 0.5) < 0.1, String(m[0].err)); // smoothing lowers the observed peak a little
  assert.ok(Math.abs(m[0].dtMin - 30) <= 15);
  const g = groupTargets(m);
  assert.equal(g.length, 1);
  assert.equal(g[0].rows.length, 2);
  const s = statsByLead(m);
  assert.equal(s[1].H.n, 1); // 12–24 h
  assert.equal(s[0].H.n, 1); // 0–12 h
  assert.equal(s[0].L.n, 0);
});

test('finds the largest error and the longest stretch of misses', async () => {
  const { stats, missEpisodes } = await import('../js/fcquality.js');
  const H = 3600e3;
  const mk = (t, err, lead = 10) => ({ kind: 'H', obsT: t, err, lead, dtMin: 0 });
  const s = stats([mk(0, 0.1), mk(H, -0.6), mk(2 * H, 0.4)]);
  assert.equal(s.maxAbs, 0.6);
  assert.equal(s.worst.err, -0.6);
  // Targets every 6 h; the latest forecast (shortest lead) counts.
  const groups = [0.1, -0.4, -0.5, -0.35, 0.2, 0.4].map((e, i) => ({ obsT: i * 6 * H, rows: [mk(i * 6 * H, 0, 40), mk(i * 6 * H, e, 5)] }));
  const ep = missEpisodes(groups, 0.3);
  assert.equal(ep.length, 2);
  assert.equal(ep[0].n, 3);
  assert.equal(ep[0].hours, 12);
  assert.equal(ep[0].sign, -1);
  assert.equal(ep[0].maxErr, -0.5);
  assert.equal(ep[1].n, 1);
});

test('builds the Iowa Environmental Mesonet URL', () => {
  assert.equal(
    bulletinUrl('2023-01-02', '2023-01-04'),
    'https://mesonet.agron.iastate.edu/cgi-bin/afos/retrieve.py?pil=RVFSAC&sdate=2023-01-02&edate=2023-01-04&limit=9999&fmt=text'
  );
});
