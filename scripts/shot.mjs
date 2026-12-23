#!/usr/bin/env node
// Screenshot a page of the app with headless Edge: starts server.mjs, takes the shot, stops it.
//
//   node scripts/shot.mjs <out.png> [path] [--size phone|land|tablet|desktop|WxH] [--port 8093] [--wait ms]
//   node scripts/shot.mjs C:/tmp/fc.png "#forecast" --size phone
//
// Sizes: phone 390x844, land 844x390, tablet 820x1180, desktop 1400x900 (default).
// Uses the DevTools protocol with device emulation, because headless Edge will not make a
// window narrower than about 500 px (a plain --window-size phone shot is laid out too wide).
// --eval "js" runs a script in the page before the shot (e.g. a click).
// --wait is how long to let the page load data before the shot (ms, default 8000).

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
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
const SIZES = { phone: [390, 844, true], land: [844, 390, true], tablet: [820, 1180, true], desktop: [1400, 900, false] };
const sizeArg = opt('--size', 'desktop');
const size = SIZES[sizeArg] || [...sizeArg.split('x').map(Number), false];
const port = Number(opt('--port', '8093'));
const wait = Number(opt('--wait', '8000'));
const evalJs = opt('--eval', '');
const [out, path = '/'] = args;
if (!out) {
  console.error('usage: node scripts/shot.mjs <out.png> [path] [--size phone|land|tablet|desktop|WxH] [--port N] [--wait ms]');
  process.exit(2);
}

const EDGE = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].find(existsSync);
if (!EDGE) { console.error('Edge not found'); process.exit(1); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const devPort = port + 1000;
const server = spawn(process.execPath, [join(ROOT, 'server.mjs'), '--port', String(port)], { stdio: 'ignore' });
const edge = spawn(EDGE, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${devPort}`,
  `--user-data-dir=${mkdtempSync(join(tmpdir(), 'shot-edge-'))}`, 'about:blank'], { stdio: 'ignore' });
const url = `http://127.0.0.1:${port}/${path.replace(/^\//, '')}`;
const outFile = resolve(out);

try {
  // Poll until Edge's debug port lists a page: every 200 ms, give up after 15 s.
  let page;
  for (const end = Date.now() + 15000; !page; await sleep(200)) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${devPort}/json/list`)).json();
      page = list.find((t) => t.type === 'page');
    } catch { /* not listening yet */ }
    if (!page && Date.now() > end) throw new Error('Edge did not start within 15 s');
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0;
  const pend = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) pend.get(m.id)(m);
  });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const [width, height, mobile] = size;
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  if (mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Page.enable');
  await send('Page.navigate', { url });
  await sleep(wait);
  if (evalJs) {
    // --eval: run this in the page first (a click, a scroll), then wait a moment for it to settle.
    const r = await send('Runtime.evaluate', { expression: evalJs, awaitPromise: true, returnByValue: true });
    console.log('eval:', JSON.stringify(r.result && r.result.result ? r.result.result.value : r));
    await sleep(1500);
  }
  const shot = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(outFile, Buffer.from(shot.result.data, 'base64'));
  ws.close();
} finally {
  edge.kill();
  server.kill();
}
console.log(existsSync(outFile) ? `saved ${outFile} (${size[0]}x${size[1]}, ${url})` : 'no screenshot written');
process.exit(0);
