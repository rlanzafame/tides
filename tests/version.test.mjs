import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { VERSION, RELEASE_DATE } from '../js/version.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('version is a semantic version and matches package.json', () => {
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
  assert.equal(JSON.parse(read('../package.json')).version, VERSION);
});

test('CHANGELOG.md has an entry for the version, as its newest release', () => {
  const log = read('../CHANGELOG.md');
  const releases = [...log.matchAll(/^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})$/gm)];
  assert.ok(releases.length, 'no releases in CHANGELOG.md');
  assert.equal(releases[0][1], VERSION, 'the newest CHANGELOG.md release is not js/version.js VERSION');
  assert.equal(releases[0][2], RELEASE_DATE);
  assert.match(log, new RegExp(`^\\[${VERSION.replace(/\./g, '\\.')}\\]: `, 'm'), 'no link for the version at the end of CHANGELOG.md');
});
