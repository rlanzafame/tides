// Plain-language summary of the current analysis: a one-line headline and a list of
// bullet points, each made of segments: plain strings, { b: 'bold' } or { muted: 'quiet' }
// (rendered with textContent).

import { HOUR, MINUTE, fmtDateTime, fmtTime, fmtDuration, fmtInterval, relativeDayWord, tzOffsetMs } from './time.js';
import { signed, missingReason } from './analysis.js';
import { EVENT_NAMES } from './tides.js';
import { compareText, fmtDeltaT } from './comparetext.js';

export { missingReason };

const ft = (v) => `${v.toFixed(2)} feet`;

export function compass(deg) {
  if (!Number.isFinite(deg)) return '';
  const names = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  return names[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}

function whenPhrase(t, ref, tz) {
  return `${relativeDayWord(t, ref, tz)} at ${fmtTime(t, tz)}`;
}

/**
 * Compare the clock time of `prevT` with the same clock time one day before `T`.
 * Uses wall-clock time, so a daylight-saving change in between does not add an hour.
 */
export function clockShiftPhrase(prevT, T, tz) {
  const wall = T + tzOffsetMs(tz, T) - (prevT + tzOffsetMs(tz, prevT));
  const shift = Math.round((wall - 24 * HOUR) / MINUTE) * MINUTE;
  if (Math.abs(shift) < MINUTE) return 'at the same clock time';
  return shift > 0 ? `${fmtDuration(shift)} earlier in the day` : `${fmtDuration(-shift)} later in the day`;
}

/** "24 h 50 min earlier" ("2 d 3 h earlier"), noting a daylight-saving change between the two instants. */
export function elapsedPhrase(prevT, T, tz) {
  const dst = tzOffsetMs(tz, T) - tzOffsetMs(tz, prevT);
  const base = `${fmtInterval(T - prevT)} earlier`;
  if (!dst) return base;
  const by = Math.abs(dst) === HOUR ? 'an hour' : fmtDuration(Math.abs(dst));
  return `${base}; the clocks ${dst < 0 ? 'went back' : 'went forward'} ${by} in between`;
}

function higherLower(d) {
  if (!Number.isFinite(d)) return '';
  if (Math.abs(d) < 0.005) return 'the same as';
  return `${Math.abs(d).toFixed(2)} feet ${d > 0 ? 'higher' : 'lower'} than`;
}

const ftShort = (v) => `${v.toFixed(2)} ft`;

/** Phase of t between high and low tides: "56% of the way from the LHW (4:17 AM) to the HLW (8:40 AM)". */
export function phasePhrase(p, tz, ref) {
  if (!p) return '';
  const when = (t) => (ref != null && relativeDayWord(t, ref, tz) !== 'today' ? fmtDateTime(t, tz) : fmtTime(t, tz));
  if (p.fraction < 0.005) return `at the tide-only ${p.from.type} (${when(p.from.t)})`;
  return `${Math.round(p.fraction * 100)}% of the way from the ${p.from.type} (${when(p.from.t)}) to the ${p.to.type} (${fmtTime(p.to.t, tz)})`;
}

/**
 * One-line summary for the collapsed statement.
 * @param {object} m analysis model
 * @param {string} tz display time zone id
 */
export function buildHeadline(m, tz) {
  const T = m.T;
  const C = m.bounds[1];
  const now = m.moments[0];
  const prev = m.moments[1];
  const out = [];
  const since = ` since the comparison point, ${whenPhrase(C, T, tz)}`;
  if (Number.isFinite(now.obs)) {
    out.push({ b: ftShort(now.obs) }, ` at ${fmtDateTime(T, tz)}`);
    if (Number.isFinite(prev.obs)) {
      out.push(' · ', { b: `${signed(now.dObs)} ft` }, since);
      if (Number.isFinite(now.dNonTidal)) out.push(' · ΔH Δt ', { b: `${signed(now.dNonTidal)} ft` }, ` (Δt ${fmtDeltaT(T - C)})`);
    } else {
      out.push(` · no reading at the comparison point, ${whenPhrase(C, T, tz)}`);
    }
  } else if (Number.isFinite(now.pred)) {
    out.push('Tide only ', { b: ftShort(now.pred) }, ` at ${fmtDateTime(T, tz)} (${m.hasObsSource ? 'no observed reading' : 'tide only'})`);
    if (Number.isFinite(now.dPred)) out.push(' · ', { b: `${signed(now.dPred)} ft` }, ' tide-only change', since);
  } else {
    out.push(`No values at ${fmtDateTime(T, tz)}`);
  }
  return out;
}

/**
 * Bullet points describing the time of interest, the comparison point, the change between
 * them, the selected covariates, the next high tide, and how the comparison point was found.
 * @param {object} m analysis model
 * @param {string} tz display time zone id
 * @returns {Array<Array>} one segment list per bullet
 */
export function buildStatement(m, tz) {
  const items = [];
  const site = m.site;
  const gauge = `the ${site.name} gauge`;
  const datum = m.obsDatum ? ` (${m.obsDatum})` : '';
  const T = m.T;
  const prevT = m.bounds[1];
  const latest = m.latestObsT;
  const isLatest = Number.isFinite(latest) && Math.abs(T - latest) < MINUTE;
  const now = m.moments[0];
  const prev = m.moments[1];
  const manual = m.method.key === 'manual';

  // The comparison in plain words (shared with Focused View, see comparetext.js).
  if (m.hasObsSource && (Number.isFinite(now.obs) || Number.isFinite(prev.obs))) {
    const sentences = compareText({
      T,
      C: prevT,
      tz,
      obsT: now.obs,
      obsC: prev.obs,
      anomT: now.resid,
      anomC: prev.resid,
      phaseT: m.phaseT,
      isLatest,
      matched: !manual,
    });
    items.push(sentences.flatMap((s, i) => (i ? [' ', ...s] : s)));
  }

  // Reading at the time of interest.
  const p1 = [];
  if (!m.hasObsSource) {
    p1.push(`${site.name} has no observed data source, so the values shown for `, { b: fmtDateTime(T, tz) }, ' are ', { b: 'NOAA tide only' }, '.');
  } else if (isLatest && Number.isFinite(m.obsAtT)) {
    p1.push(`The most recent reading at ${gauge} (${m.obsSource}) is `, { b: ft(m.obsAtT) }, `${datum}, at `, { b: fmtDateTime(T, tz) }, '.');
  } else if (Number.isFinite(m.obsAtT)) {
    p1.push(`At the time of interest, `, { b: fmtDateTime(T, tz) }, `, ${gauge} (${m.obsSource}) read `, { b: ft(m.obsAtT) }, `${datum}.`);
  } else if (m.isFuture && Number.isFinite(latest)) {
    p1.push({ b: 'Observed values are not available' }, ` for ${fmtDateTime(T, tz)}: it is after the latest reading`);
    if (Number.isFinite(m.latestObsV)) p1.push(` (${ft(m.latestObsV)} at ${fmtDateTime(latest, tz)})`);
    p1.push('. Values at the time of interest are tide only.');
  } else if (!m.obsError && !(m.obsWin && m.obsWin.length)) {
    p1.push(`No observed reading is available at `, { b: fmtDateTime(T, tz) }, `: ${m.obsSource} has no readings for the plotted period, so the values shown are `, { b: 'tide only' }, '.');
  } else {
    p1.push(`No observed reading is available at `, { b: fmtDateTime(T, tz) }, ` ${missingReason(m.obsError, m.cdecSnapshot, site.obs.source)}.`);
  }
  items.push(p1);

  // The comparison point.
  const p2 = [`Comparison point (${manual ? 'your choice' : 'tide-phase matching'}): `, { b: whenPhrase(prevT, T, tz) }, ` — ${clockShiftPhrase(prevT, T, tz)} (${elapsedPhrase(prevT, T, tz)})`];
  if (Number.isFinite(prev.obs)) p2.push('; that reading was ', { b: ft(prev.obs) }, '.');
  else p2.push(m.hasObsSource ? '; no observed reading is available for that moment.' : '.');
  items.push(p2);

  // The change between them.
  if (Number.isFinite(now.obs) && Number.isFinite(prev.obs)) {
    const p = [`The water level ${isLatest ? 'is now' : 'was'} `, { b: higherLower(now.dObs) }, ' at the comparison point'];
    if (Number.isFinite(now.dPred)) {
      p.push('; the tide only changed by ', { b: `${signed(now.dPred)} feet` }, ' over the same interval, so ');
      const nt = now.dNonTidal;
      if (Math.abs(nt) < 0.005) p.push('the change matches the astronomical tide.');
      else p.push('about ', { b: `${signed(nt)} feet` }, ' of the change is not explained by the astronomical tide (ΔH Δt).');
    } else p.push('.');
    items.push(p);
  } else if (Number.isFinite(now.pred) && Number.isFinite(prev.pred)) {
    const p = ['The tide-only level at the time of interest is ', { b: `${now.pred.toFixed(2)} feet` }, ' — ', { b: higherLower(now.dPred) }, ' the tide-only level at the comparison point'];
    if (m.offset.value !== 0) p.push(' (tide-only curve ', { muted: m.offset.label }, ')');
    p.push('.');
    items.push(p);
  }

  // The water level anomaly, when selected: the site's own or the alternative site's, and why.
  const an = m.anomaly;
  const anCov = an && m.covariates.find((c) => c.key === 'anomaly');
  if (an && anCov) {
    const p = [];
    if (an.source === 'none') p.push('Water level anomaly: ', { b: 'not available' }, ' for this period. ');
    else {
      p.push(`Water level anomaly ${an.source === 'site' ? `at ${site.name}` : `at ${an.place} (alternative site)`}: `);
      if (Number.isFinite(anCov.atT)) p.push({ b: `${signed(anCov.atT)} ft` }, ' at the time of interest');
      else p.push('no value at the time of interest');
      if (Number.isFinite(anCov.atPrev)) p.push(` and ${signed(anCov.atPrev)} ft at the comparison point`);
      p.push('. ');
    }
    p.push({ muted: an.why });
    items.push(p);
  }

  // Covariates.
  const pres = m.covariates.find((c) => c.key === 'pressure');
  if (pres && Number.isFinite(pres.atT) && Number.isFinite(pres.change)) {
    const verb = Math.abs(pres.change) < 0.05 ? 'was steady' : pres.change > 0 ? `rose ${pres.change.toFixed(1)} mb` : `fell ${Math.abs(pres.change).toFixed(1)} mb`;
    const p = [`Barometric pressure (${pres.def.source.replace(/^NOAA \d+ /, '')}) `, { b: verb }, ` since the comparison point, to ${pres.atT.toFixed(1)} mb`];
    if (Number.isFinite(pres.ibEffect) && Math.abs(pres.change) >= 0.05) p.push(` (inverse-barometer effect ≈ ${signed(pres.ibEffect)} feet)`);
    p.push('.');
    items.push(p);
  }
  const wind = m.covariates.find((c) => c.key === 'wind');
  if (wind && Number.isFinite(wind.atT)) {
    const p = [`Wind (${wind.def.source.replace(/^(NOAA|CDEC) \w+ /, '')}): `, { b: `${Math.round(wind.atT)} ${wind.def.units}${wind.dirAtT >= 0 ? ' from the ' + compass(wind.dirAtT) : ''}` }];
    if (Number.isFinite(wind.atPrev)) p.push(`, versus ${Math.round(wind.atPrev)} ${wind.def.units}${wind.dirAtPrev >= 0 ? ' from the ' + compass(wind.dirAtPrev) : ''} at the comparison point`);
    p.push('.');
    items.push(p);
  }

  // What comes next.
  if (m.nextHigh) {
    const e = m.nextHigh;
    const p = ['Next high tide: ', { b: `${e.type} ${whenPhrase(e.t, T, tz)}` }, `, ${e.v.toFixed(2)} feet ${site.noaa.datum === 'NAVD' ? 'NAVD88' : site.noaa.datum} as published`];
    if (m.offset.value !== 0) p.push(` (${e.aligned.toFixed(2)} feet with the ${signed(m.offset.value)} ft alignment)`);
    p.push(` — ${EVENT_NAMES[e.type].toLowerCase()} in ${fmtDuration(e.t - T)}.`);
    items.push(p);
  }

  // How the comparison point was found (muted).
  const x = m.explainT;
  let how;
  if (manual) {
    how = `You chose the comparison point, ${fmtInterval(T - prevT)} before the time of interest.`;
    const pc = phasePhrase(m.phaseC, tz, T);
    const pt = phasePhrase(m.phaseT, tz, T);
    if (pc && pt) how += ` It is ${pc}; the time of interest is ${pt}.`;
  } else if (x && x.prevFrom && x.prevTo) {
    how =
      x.fraction < 0.005
        ? `Tide-phase matching: the time of interest is at the tide-only ${x.from.type} (${fmtTime(x.from.t, tz)}), so the comparison point is the ${x.prevFrom.type} one tidal day earlier (${fmtDateTime(x.prevFrom.t, tz)}).`
        : `Tide-phase matching: the time of interest is ${Math.round(x.fraction * 100)}% of the way from the ${x.from.type} (${fmtTime(x.from.t, tz)}) to the ${x.to.type} (${fmtTime(x.to.t, tz)}); the comparison point lies the same fraction of the way between the ${x.prevFrom.type} (${fmtDateTime(x.prevFrom.t, tz)}) and the ${x.prevTo.type} (${fmtTime(x.prevTo.t, tz)}).`;
  } else {
    how = `Tide-phase matching could not place the comparison point (not enough high and low tides), so it is one mean tidal day (${fmtDuration(T - prevT)}) earlier.`;
  }
  items.push([{ muted: how }]);
  return items;
}
