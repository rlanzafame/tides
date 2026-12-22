#!/usr/bin/env node
// Screenshot a page of the app with headless Edge: starts server.mjs, takes the shot, stops it.
//
//   node scripts/shot.mjs <out.png> [path] [--size phone|desktop|WxH] [--port 8093] [--wait ms]
//   node scripts/shot.mjs C:/tmp/fc.png "#forecast" --size phone
//
// Sizes: phone 390x844, desktop 1400x900 (default). --wait is Edge's virtual time budget.

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
const opt = (name, dflt) => {
  const i = args.indexOf(name);
  if (i < 0) return dflt;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const SIZES = { phone: '390,844', desktop: '1400,900' };
const sizeArg = opt('--size', 'desktop');
const size = SIZES[sizeArg] || sizeArg.replace('x', ',');
const port = opt('--port', '8093');
const wait = opt('--wait', '30000');
const [out, path = '/'] = args;
if (!out) {
  console.error('usage: node scripts/shot.mjs <out.png> [path] [--size phone|desktop|WxH] [--port N] [--wait ms]');
  process.exit(2);
}

const EDGE = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find(existsSync);
if (!EDGE) { console.error('Edge not found'); process.exit(1); }

const server = spawn(process.execPath, [join(ROOT, 'server.mjs'), '--port', port], { stdio: 'ignore' });
const url = `http://127.0.0.1:${port}/${path.replace(/^\//, '')}`;
const outFile = resolve(out);

try {
  await new Promise(r => setTimeout(r, 1500));
  const profile = mkdtempSync(join(tmpdir(), 'shot-edge-'));
  await new Promise((res, rej) => {
    const e = spawn(EDGE, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--user-data-dir=${profile}`,
      `--window-size=${size}`, `--virtual-time-budget=${wait}`, `--screenshot=${outFile}`, url], { stdio: 'ignore' });
    e.on('error', rej);
    e.on('exit', res);
  });
} finally {
  server.kill();
}
console.log(existsSync(outFile) ? `saved ${outFile} (${size}, ${url})` : 'no screenshot written');
