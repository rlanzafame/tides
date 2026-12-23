#!/usr/bin/env node
// Render every img/*.html page written by analyze.mjs to a PNG beside it, with headless Edge
// over the DevTools protocol (same approach as scripts/shot.mjs). Plotly loads from its CDN.
//
//   node research/anomaly-smoothing/scripts/render.mjs

import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const IMG = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'img');
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const devPort = 9393;
const edge = spawn(EDGE, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${devPort}`,
  `--user-data-dir=${mkdtempSync(join(tmpdir(), 'render-edge-'))}`, 'about:blank'], { stdio: 'ignore' });
try {
  await sleep(2000);
  const list = await (await fetch(`http://127.0.0.1:${devPort}/json/list`)).json();
  const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0; const pend = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) pend.get(m.id)(m); });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Page.enable');
  for (const f of readdirSync(IMG).filter((n) => n.endsWith('.html'))) {
    const h = f.includes('overview') ? 1100 : 1000;
    await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: h, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: pathToFileURL(join(IMG, f)).href });
    for (let k = 0; k < 60; k++) {
      await sleep(250);
      const r = await send('Runtime.evaluate', { expression: 'document.title', returnByValue: true });
      if (r.result?.result?.value === 'ready') break;
    }
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(IMG, f.replace(/\.html$/, '.png')), Buffer.from(shot.result.data, 'base64'));
    console.log('saved', f.replace(/\.html$/, '.png'));
  }
  ws.close();
} finally { edge.kill(); }
process.exit(0);
