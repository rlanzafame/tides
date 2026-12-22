// Page-free logic for a sliding plot (js/slideplot.js): where the centre may go, the pauses at
// the end of each forecast, when to load more data, and merging loaded chunks. Times are any
// linear unit (the plot uses epoch ms).

/**
 * The forward pauses and the hard end from the last time of each series.
 * @param {{t:number,label:string}[]} ends last time of each forecast/series (NaN ignored)
 * @returns {{max:number, stops:{t:number,label:string}[]}} stops before max, oldest first; the
 *   series that ends last gives max (its stop is the hard end).
 */
export function forwardLimits(ends, minGap = 0) {
  const ok = ends.filter((e) => Number.isFinite(e.t)).sort((a, b) => a.t - b.t);
  if (!ok.length) return { max: NaN, stops: [] };
  const max = ok[ok.length - 1].t;
  const stops = [];
  for (const e of ok.slice(0, -1)) {
    if (max - e.t <= minGap) continue; // too close to the end to pause separately
    if (stops.length && e.t - stops[stops.length - 1].t <= minGap) continue;
    stops.push({ t: e.t, label: e.label });
  }
  return { max, stops };
}

/**
 * Move the centre c by delta within limits { min, max, stops }. A stop is a pause: moving
 * forward across it stops there (hit) unless its time is in `released` (a Set of stop times,
 * released by the caller when a gesture ends at the stop). Moving back past min or forward
 * past max clamps there (edge 'min' / 'max').
 * @returns {{c:number, hit:object|null, edge:'min'|'max'|null}}
 */
export function stepCenter(c, delta, lim, released = new Set()) {
  let to = c + delta;
  let hit = null;
  let edge = null;
  if (delta > 0) {
    for (const s of lim.stops || []) {
      if (s.t >= c && s.t < to && !released.has(s.t)) {
        to = s.t;
        hit = s;
        break;
      }
    }
  }
  if (Number.isFinite(lim.max) && to >= lim.max && delta > 0) {
    to = Math.max(c, lim.max);
    if (!hit) edge = 'max';
  }
  if (Number.isFinite(lim.min) && to <= lim.min && delta < 0) {
    to = Math.min(c, lim.min);
    edge = 'min';
  }
  // Going back before a released stop arms it again.
  for (const t of [...released]) if (to < t - 1) released.delete(t);
  return { c: to, hit, edge };
}

/** True when the visible window [c - half, c + half] comes within margin of the loaded start. */
export function needsEarlier(c, half, loadedStart, margin = 0) {
  return Number.isFinite(loadedStart) && c - half - margin <= loadedStart;
}

/** True when the visible window comes within margin of the loaded end. */
export function needsLater(c, half, loadedEnd, margin = 0) {
  return Number.isFinite(loadedEnd) && c + half + margin >= loadedEnd;
}

/**
 * Merge two series ({t, v, length}, sorted) into one sorted series without duplicate times
 * (b wins on equal times). Arrays come back as plain arrays.
 */
export function mergeSeries(a, b) {
  const t = [];
  const v = [];
  let i = 0;
  let j = 0;
  const na = a ? a.length : 0;
  const nb = b ? b.length : 0;
  while (i < na || j < nb) {
    if (j >= nb || (i < na && a.t[i] < b.t[j])) {
      t.push(a.t[i]);
      v.push(a.v[i++]);
    } else {
      if (i < na && a.t[i] === b.t[j]) i++;
      t.push(b.t[j]);
      v.push(b.v[j++]);
    }
  }
  return { t, v, length: t.length };
}

/** Merge rows that carry a time `t` (e.g. high-tide rows), later list winning, sorted. */
export function mergeRows(a, b) {
  const m = new Map();
  for (const r of a || []) m.set(r.t, r);
  for (const r of b || []) m.set(r.t, r);
  return [...m.values()].sort((x, y) => x.t - y.t);
}
