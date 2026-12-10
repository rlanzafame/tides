#!/usr/bin/env node
// Local server for Tide Cycle Explorer (Node 18+, no dependencies).
//
// Serves the static app and relays CDEC requests: CDEC sends no CORS headers, so a
// browser page cannot read it directly. Only CDEC's CSV/JSON data servlets are relayed.
//
//   node server.mjs                # http://127.0.0.1:8080/
//   node server.mjs --port 9000    # or PORT=9000
//   node server.mjs --host 0.0.0.0 # listen on the local network too

import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)));
const args = process.argv.slice(2);
const argVal = (name, dflt) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};
const PORT = Number(process.env.PORT || argVal('--port', 8080));
const HOST = process.env.HOST || argVal('--host', '127.0.0.1');
const CDEC = 'https://cdec.water.ca.gov/dynamicapp/req/';
const ALLOWED = new Set(['CSVDataServlet', 'JSONDataServlet']);
const CACHE_MS = 60_000;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

const cache = new Map();

function send(res, status, body, type = 'text/plain; charset=utf-8', extra = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
  res.end(body);
}

function log(...parts) {
  console.log(new Date().toISOString().slice(11, 19), ...parts);
}

async function proxyCdec(res, url) {
  const name = url.pathname.slice('/api/cdec/'.length);
  if (!ALLOWED.has(name)) return send(res, 404, 'Unknown CDEC endpoint');
  const target = CDEC + name + url.search;
  const hit = cache.get(target);
  if (hit && Date.now() - hit.at < CACHE_MS) return send(res, 200, hit.body);
  const started = Date.now();
  try {
    const r = await fetch(target, {
      signal: AbortSignal.timeout(90_000),
      headers: { 'User-Agent': 'tide-cycle-explorer/1.0 (local)' },
    });
    const body = await r.text();
    log(`CDEC ${r.status} ${((Date.now() - started) / 1000).toFixed(1)}s ${url.search}`);
    if (r.ok) {
      cache.set(target, { at: Date.now(), body });
      if (cache.size > 300) cache.delete(cache.keys().next().value);
    }
    send(res, r.status, body);
  } catch (e) {
    log(`CDEC request failed: ${e.message}`);
    send(res, 502, `CDEC request failed: ${e.message}`);
  }
}

async function serveStatic(req, res, url) {
  let path;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    return send(res, 400, 'Bad request');
  }
  if (path.endsWith('/')) path += 'index.html';
  if (path.split('/').some((p) => p.startsWith('.') && p !== '.')) return send(res, 404, 'Not found');
  const file = resolve(join(ROOT, normalize(path)));
  if (file !== ROOT && !file.startsWith(ROOT + sep)) return send(res, 403, 'Forbidden');
  try {
    const st = await stat(file);
    if (st.isDirectory()) return send(res, 301, '', 'text/plain', { Location: url.pathname + '/' });
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch {
    send(res, 404, 'Not found');
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
  if (url.pathname === '/api/health') return send(res, 200, JSON.stringify({ ok: true, cdecProxy: true }), 'application/json');
  if (url.pathname.startsWith('/api/cdec/')) return proxyCdec(res, url);
  return serveStatic(req, res, url);
});

server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is in use; try --port 8081` : e.message);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const shown = HOST === '0.0.0.0' ? 'localhost' : HOST;
  console.log(`Tide Cycle Explorer: http://${shown}:${PORT}/  (Ctrl+C to stop)`);
});
