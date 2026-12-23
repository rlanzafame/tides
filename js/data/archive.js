// Observed CDEC readings saved by the companion repo rlanzafame/tides-forecast-archive
// (monthly CSVs, UTC, from 2015-01, updated daily). Used for dates older than the live
// sources reach on the published site (the Pages CDEC snapshot holds 45 days).

const BASE = 'https://raw.githubusercontent.com/rlanzafame/tides-forecast-archive/main/data/observed';
export const ARCHIVE_START = Date.UTC(2015, 0, 1);

/** URLs of the monthly files covering [t0, t1] for a station and sensor, e.g. ('MAL', 1). */
export function archiveUrls(station, sensor, t0, t1) {
  const out = [];
  const start = new Date(Math.max(t0, ARCHIVE_START));
  let y = start.getUTCFullYear();
  let m = start.getUTCMonth();
  while (Date.UTC(y, m, 1) <= t1) {
    const ym = `${y}-${String(m + 1).padStart(2, '0')}`;
    out.push(`${BASE}/${station}_${sensor}/${y}/${station}_${sensor}_${ym}.csv`);
    if (++m > 11) { m = 0; y++; }
  }
  return out;
}

/** Parse "time_utc,value" rows (time like 2015-01-01T08:00Z) into [t, v] rows. */
export function parseArchiveCsv(text) {
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const i = line.indexOf(',');
    if (i < 0) continue;
    const t = Date.parse(line.slice(0, i));
    const v = Number(line.slice(i + 1));
    if (Number.isFinite(t) && line.slice(i + 1).trim() !== '' && Number.isFinite(v)) rows.push([t, v]);
  }
  return rows;
}

/** Rows in [t0, t1] from the archive; months that fail to load are skipped and reported. */
export async function loadArchiveRows(station, sensor, t0, t1, fetchFn = fetch) {
  const urls = archiveUrls(station, sensor, t0, t1);
  let failed = 0;
  const parts = await Promise.all(urls.map(async (u) => {
    try {
      const r = await fetchFn(u);
      if (!r.ok) throw new Error(String(r.status));
      return parseArchiveCsv(await r.text());
    } catch {
      failed++;
      return [];
    }
  }));
  const rows = parts.flat().filter((r) => r[0] >= t0 && r[0] <= t1);
  return { rows, failed, months: urls.length };
}

/** Join row sets, sorted by time, keeping the first value at each time. */
export function mergeRows(...sets) {
  const seen = new Map();
  for (const s of sets) for (const r of s) if (!seen.has(r[0])) seen.set(r[0], r);
  return [...seen.values()].sort((a, b) => a[0] - b[0]);
}
