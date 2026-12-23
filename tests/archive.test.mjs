import { test } from 'node:test';
import assert from 'node:assert/strict';
import { archiveUrls, parseArchiveCsv, loadArchiveRows, mergeRows } from '../js/data/archive.js';

test('archiveUrls: one file per UTC month, never before 2015-01', () => {
  const u = archiveUrls('MAL', 1, Date.UTC(2014, 11, 20), Date.UTC(2015, 1, 3));
  assert.equal(u.length, 2);
  assert.match(u[0], /MAL_1\/2015\/MAL_1_2015-01\.csv$/);
  assert.match(u[1], /MAL_1_2015-02\.csv$/);
  assert.equal(archiveUrls('MAL', 1, Date.UTC(2020, 11, 31), Date.UTC(2021, 0, 1)).length, 2);
});

test('parseArchiveCsv: skips header and blank values', () => {
  const r = parseArchiveCsv('time_utc,value\r\n2015-01-01T08:00Z,4.75\n2015-01-01T08:15Z,\n2015-01-01T08:30Z,4.73\n');
  assert.deepEqual(r, [[Date.UTC(2015, 0, 1, 8), 4.75], [Date.UTC(2015, 0, 1, 8, 30), 4.73]]);
});

test('loadArchiveRows: clips to the range and counts failed months', async () => {
  const fake = async (u) => (u.includes('2015-02')
    ? { ok: false, status: 404 }
    : { ok: true, text: async () => 'time_utc,value\n2015-01-30T00:00Z,1\n2015-01-31T00:00Z,2\n' });
  const r = await loadArchiveRows('MAL', 1, Date.UTC(2015, 0, 31), Date.UTC(2015, 1, 5), fake);
  assert.deepEqual(r.rows, [[Date.UTC(2015, 0, 31), 2]]);
  assert.equal(r.failed, 1);
  assert.equal(r.months, 2);
});

test('mergeRows: sorted, first set wins at equal times', () => {
  assert.deepEqual(mergeRows([[2, 'live'], [3, 'live']], [[1, 'a'], [2, 'a']]), [[1, 'a'], [2, 'live'], [3, 'live']]);
});
