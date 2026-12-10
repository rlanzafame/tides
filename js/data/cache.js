// In-memory cache of time-series rows, kept per UTC day so that moving the time of
// interest only fetches days not already loaded. Recent days are refreshed periodically.

import { DAY, HOUR } from '../time.js';

export class DayCache {
  /**
   * @param {object} o
   * @param {(d0:number, d1:number) => Promise<{rows: Array, complete?: boolean}>} o.fetchSpan
   *   rows ([t, ...values]) for UTC day indices d0..d1 inclusive
   * @param {number} [o.maxSpanDays] longest span fetched in one request
   * @param {number} [o.refreshMs] age after which days within the last 36 h are re-fetched
   * @param {number} [o.retryMs] wait before retrying a failed or incomplete day
   */
  constructor({ fetchSpan, maxSpanDays = 30, refreshMs = Infinity, retryMs = 90e3 }) {
    this.fetchSpan = fetchSpan;
    this.maxSpanDays = maxSpanDays;
    this.refreshMs = refreshMs;
    this.retryMs = retryMs;
    this.days = new Map(); // day -> { rows, fetchedAt, complete, failedAt, error }
    this.inflight = new Map(); // day -> promise
  }

  needs(day, now, force) {
    const e = this.days.get(day);
    if (!e) return true;
    if (e.failedAt && now - e.failedAt < this.retryMs) return false;
    if (force) return true;
    if (!e.complete) return now - e.fetchedAt > this.retryMs;
    const recent = (day + 1) * DAY > now - 36 * HOUR;
    return recent && now - e.fetchedAt > this.refreshMs;
  }

  /** Rows with t in [t0, t1], fetching missing days. Never throws: errors are returned. */
  async rows(t0, t1, { force = false } = {}) {
    const now = Date.now();
    const d0 = Math.floor(t0 / DAY);
    const d1 = Math.floor(t1 / DAY);
    const spans = [];
    for (let d = d0; d <= d1; d++) {
      if (this.inflight.has(d) || !this.needs(d, now, force)) continue;
      const last = spans[spans.length - 1];
      if (last && d === last[1] + 1 && d - last[0] < this.maxSpanDays) last[1] = d;
      else spans.push([d, d]);
    }
    for (const [a, b] of spans) {
      const p = this.fetchSpan(a, b)
        .then(({ rows, complete = true }) => {
          const buckets = new Map();
          for (let d = a; d <= b; d++) buckets.set(d, []);
          for (const r of rows) {
            const list = buckets.get(Math.floor(r[0] / DAY));
            if (list) list.push(r);
          }
          const fetchedAt = Date.now();
          for (const [d, list] of buckets) {
            const old = this.days.get(d);
            // Keep previously loaded rows if a refresh came back emptier (e.g. partial snapshot).
            const keepOld = old && !complete && old.rows.length > list.length;
            this.days.set(d, { rows: keepOld ? old.rows : list, fetchedAt, complete, failedAt: 0, error: null });
          }
        })
        .catch((error) => {
          const failedAt = Date.now();
          for (let d = a; d <= b; d++) {
            const old = this.days.get(d);
            if (old) Object.assign(old, { failedAt, error });
            else this.days.set(d, { rows: [], fetchedAt: 0, complete: false, failedAt, error });
          }
        })
        .finally(() => {
          for (let d = a; d <= b; d++) if (this.inflight.get(d) === p) this.inflight.delete(d);
        });
      for (let d = a; d <= b; d++) this.inflight.set(d, p);
    }
    const waits = new Set();
    for (let d = d0; d <= d1; d++) if (this.inflight.has(d)) waits.add(this.inflight.get(d));
    await Promise.all(waits);

    const out = [];
    let error = null;
    let complete = true;
    for (let d = d0; d <= d1; d++) {
      const e = this.days.get(d);
      if (!e) {
        complete = false;
        continue;
      }
      if (e.error && !error) error = e.error;
      if (!e.complete) complete = false;
      for (const r of e.rows) if (r[0] >= t0 && r[0] <= t1) out.push(r);
    }
    out.sort((x, y) => x[0] - y[0]);
    return { rows: out, error, complete };
  }

  /** Force recent days to be re-fetched on next use. */
  invalidateRecent(now = Date.now()) {
    for (const [d, e] of this.days) {
      if ((d + 1) * DAY > now - 36 * HOUR) {
        e.fetchedAt = 0;
        e.failedAt = 0;
      }
    }
  }

  clear() {
    this.days.clear();
  }
}
