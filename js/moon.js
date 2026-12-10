// Times of the moon's principal phases (new moon, first quarter, full moon, last quarter),
// from Jean Meeus, Astronomical Algorithms (2nd ed., 1998), chapter 49. Accurate to well
// under a minute for current dates, which is more than the plot needs.

const RAD = Math.PI / 180;
/** Terrestrial time minus universal time, about 69 s in the 2020s. */
const DELTA_T_DAYS = 69 / 86400;
const JD_UNIX_EPOCH = 2440587.5;
const SYNODIC_MONTH = 29.530588861;

export const MOON_PHASES = [
  { key: 'new', name: 'New moon', lit: 0, tides: 'spring tides (a larger range) tend to follow within a day or two' },
  { key: 'first', name: 'First quarter', lit: 0.5, tides: 'neap tides (a smaller range) tend to follow within a day or two' },
  { key: 'full', name: 'Full moon', lit: 1, tides: 'spring tides (a larger range) tend to follow within a day or two' },
  { key: 'last', name: 'Last quarter', lit: 0.5, tides: 'neap tides (a smaller range) tend to follow within a day or two' },
];

const sin = (deg) => Math.sin(deg * RAD);
const cos = (deg) => Math.cos(deg * RAD);

/**
 * Julian Ephemeris Day of the phase with lunation number k (k an integer for a new moon;
 * + 0.25 first quarter, + 0.5 full moon, + 0.75 last quarter; k = 0 is 2000 January 6).
 */
export function phaseJde(k) {
  const T = k / 1236.85;
  const T2 = T * T;
  const T3 = T2 * T;
  const T4 = T3 * T;
  let jde = 2451550.09766 + SYNODIC_MONTH * k + 0.00015437 * T2 - 0.00000015 * T3 + 0.00000000073 * T4;
  const E = 1 - 0.002516 * T - 0.0000074 * T2;
  const E2 = E * E;
  const M = 2.5534 + 29.1053567 * k - 0.0000014 * T2 - 0.00000011 * T3;
  const Mp = 201.5643 + 385.81693528 * k + 0.0107582 * T2 + 0.00001238 * T3 - 0.000000058 * T4;
  const F = 160.7108 + 390.67050284 * k - 0.0016118 * T2 - 0.00000227 * T3 + 0.000000011 * T4;
  const Om = 124.7746 - 1.56375588 * k + 0.0020672 * T2 + 0.00000215 * T3;
  const phase = Math.round((k - Math.floor(k)) * 4) % 4;

  let c;
  if (phase === 0 || phase === 2) {
    const nw = phase === 0;
    c =
      (nw ? -0.4072 : -0.40614) * sin(Mp) +
      (nw ? 0.17241 : 0.17302) * E * sin(M) +
      (nw ? 0.01608 : 0.01614) * sin(2 * Mp) +
      (nw ? 0.01039 : 0.01043) * sin(2 * F) +
      (nw ? 0.00739 : 0.00734) * E * sin(Mp - M) -
      (nw ? 0.00514 : 0.00515) * E * sin(Mp + M) +
      (nw ? 0.00208 : 0.00209) * E2 * sin(2 * M) -
      0.00111 * sin(Mp - 2 * F) -
      0.00057 * sin(Mp + 2 * F) +
      0.00056 * E * sin(2 * Mp + M) -
      0.00042 * sin(3 * Mp) +
      0.00042 * E * sin(M + 2 * F) +
      0.00038 * E * sin(M - 2 * F) -
      0.00024 * E * sin(2 * Mp - M) -
      0.00017 * sin(Om) -
      0.00007 * sin(Mp + 2 * M) +
      0.00004 * sin(2 * Mp - 2 * F) +
      0.00004 * sin(3 * M) +
      0.00003 * sin(Mp + M - 2 * F) +
      0.00003 * sin(2 * Mp + 2 * F) -
      0.00003 * sin(Mp + M + 2 * F) +
      0.00003 * sin(Mp - M + 2 * F) -
      0.00002 * sin(Mp - M - 2 * F) -
      0.00002 * sin(3 * Mp + M) +
      0.00002 * sin(4 * Mp);
  } else {
    c =
      -0.62801 * sin(Mp) +
      0.17172 * E * sin(M) -
      0.01183 * E * sin(Mp + M) +
      0.00862 * sin(2 * Mp) +
      0.00804 * sin(2 * F) +
      0.00454 * E * sin(Mp - M) +
      0.00204 * E2 * sin(2 * M) -
      0.0018 * sin(Mp - 2 * F) -
      0.0007 * sin(Mp + 2 * F) -
      0.0004 * sin(3 * Mp) -
      0.00034 * E * sin(2 * Mp - M) +
      0.00032 * E * sin(M + 2 * F) +
      0.00032 * E * sin(M - 2 * F) -
      0.00028 * E2 * sin(Mp + 2 * M) +
      0.00027 * E * sin(2 * Mp + M) -
      0.00017 * sin(Om) -
      0.00005 * sin(Mp - M - 2 * F) +
      0.00004 * sin(2 * Mp + 2 * F) -
      0.00004 * sin(Mp + M + 2 * F) +
      0.00004 * sin(Mp - 2 * M) +
      0.00003 * sin(Mp + M - 2 * F) +
      0.00003 * sin(3 * M) +
      0.00002 * sin(2 * Mp - 2 * F) +
      0.00002 * sin(Mp - M + 2 * F) -
      0.00002 * sin(3 * Mp + M);
    const W = 0.00306 - 0.00038 * E * cos(M) + 0.00026 * cos(Mp) - 0.00002 * cos(Mp - M) + 0.00002 * cos(Mp + M) + 0.00002 * cos(2 * F);
    c += phase === 1 ? W : -W;
  }

  // Planetary arguments (the same for every phase).
  const A = [
    [299.77 + 0.107408 * k - 0.009173 * T2, 0.000325],
    [251.88 + 0.016321 * k, 0.000165],
    [251.83 + 26.651886 * k, 0.000164],
    [349.42 + 36.412478 * k, 0.000126],
    [84.66 + 18.206239 * k, 0.00011],
    [141.74 + 53.303771 * k, 0.000062],
    [207.14 + 2.453732 * k, 0.00006],
    [154.84 + 7.30686 * k, 0.000056],
    [34.52 + 27.261239 * k, 0.000047],
    [207.19 + 0.121824 * k, 0.000042],
    [291.34 + 1.844379 * k, 0.00004],
    [161.72 + 24.198154 * k, 0.000037],
    [239.56 + 25.513099 * k, 0.000035],
    [331.55 + 3.592518 * k, 0.000023],
  ];
  for (const [arg, amp] of A) c += amp * sin(arg);
  return jde + c;
}

/** Epoch milliseconds (UTC) of a Julian Ephemeris Day. */
export function jdeToEpoch(jde) {
  return Math.round((jde - DELTA_T_DAYS - JD_UNIX_EPOCH) * 86400000);
}

/**
 * The principal phases between t0 and t1 (epoch ms), in time order:
 * [{ t, phase: 0 new | 1 first quarter | 2 full | 3 last quarter, ...MOON_PHASES[phase] }].
 */
export function moonPhases(t0, t1) {
  const jd0 = t0 / 86400000 + JD_UNIX_EPOCH;
  const jd1 = t1 / 86400000 + JD_UNIX_EPOCH;
  const k0 = Math.floor((jd0 - 2451550.09766) / SYNODIC_MONTH) - 1;
  const k1 = Math.ceil((jd1 - 2451550.09766) / SYNODIC_MONTH) + 1;
  const out = [];
  for (let k = k0; k <= k1; k++) {
    for (let q = 0; q < 4; q++) {
      const t = jdeToEpoch(phaseJde(k + q / 4));
      if (t >= t0 && t <= t1) out.push({ t, phase: q, ...MOON_PHASES[q] });
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

/** The last principal phase at or before t, and the next one after it. */
export function moonPhasesAround(t) {
  const span = 9 * 86400000;
  const list = moonPhases(t - span, t + span);
  let prev = null;
  let next = null;
  for (const p of list) {
    if (p.t <= t) prev = p;
    else if (!next) next = p;
  }
  return { prev, next };
}
