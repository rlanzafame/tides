#!/usr/bin/env node
// Anomaly smoothing experiments (task T69). Reads img/data/mal.json (from fetch.mjs), computes
// anomaly = observed − tide only on a 15-min grid, applies each strategy, picks a calm and a
// storm window plus 2026-12-21..22, prints metrics and writes Plotly HTML pages to img/
// (render them to PNG with render.mjs).
//
//   node research/anomaly-smoothing/scripts/analyze.mjs

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const IMG = resolve(HERE, '..', 'img');
const D = JSON.parse(readFileSync(join(IMG, 'data', 'mal.json'), 'utf8'));
const MIN = 60e3, HR = 60 * MIN, STEP = 15 * MIN, PH = HR / STEP; // points per hour
const LUNAR_DAY = 24.8412 * HR;
const PST = -8 * HR;

// ---- grid -------------------------------------------------------------------------------
const t0 = Math.ceil(D.obs.t[0] / STEP) * STEP, t1 = Math.floor(D.obs.t.at(-1) / STEP) * STEP;
const N = (t1 - t0) / STEP + 1;
const T = Float64Array.from({ length: N }, (_, i) => t0 + i * STEP);
const obs = new Float64Array(N).fill(NaN);
D.obs.t.forEach((t, k) => { const i = Math.round((t - t0) / STEP); if (i >= 0 && i < N && Math.abs(t - T[i]) < MIN) obs[i] = D.obs.v[k]; });
function predAt(t) {
  const pt = D.pred.t, pv = D.pred.v;
  let lo = 0, hi = pt.length - 1;
  if (t < pt[0] || t > pt[hi]) return NaN;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pt[m] <= t) lo = m; else hi = m; }
  return pv[lo] + (pv[hi] - pv[lo]) * (t - pt[lo]) / (pt[hi] - pt[lo] || 1);
}
const pred = T.map(predAt);
const A = obs.map((o, i) => o - pred[i]); // anomaly ΔH

// ---- filters ----------------------------------------------------------------------------
/** weighted filter; w(k) for offset k (points, negative = past); NaN-aware renormalising. */
function kernel(x, kmin, kmax, w) {
  const ws = []; for (let k = kmin; k <= kmax; k++) ws.push(w(k));
  return x.map((_, i) => {
    let s = 0, sw = 0, wsum = 0;
    for (let k = kmin; k <= kmax; k++) {
      const j = i + k, wk = ws[k - kmin]; wsum += wk;
      if (j < 0 || j >= x.length) continue;
      if (Number.isFinite(x[j])) { s += wk * x[j]; sw += wk; }
    }
    return sw > 0.7 * wsum ? s / sw : NaN; // needs 70 % of the kernel weight present
  });
}
const box = (x, n, causal = false) => causal ? kernel(x, -(n - 1), 0, () => 1) : kernel(x, -Math.floor((n - 1) / 2), Math.ceil((n - 1) / 2), () => 1);
const gauss = (x, sigH) => { const s = sigH * PH, m = Math.ceil(3 * s); return kernel(x, -m, m, (k) => Math.exp(-0.5 * (k / s) ** 2)); };
const ema = (x, tauH) => { const m = Math.ceil(5 * tauH * PH); return kernel(x, -m, 0, (k) => Math.exp(k / (tauH * PH))); };
function godin(x) { // 24 h, 24 h, 25 h boxcars (24+24 opposite-skewed so the result is centred)
  const a = kernel(x, -48, 47, () => 1), b = kernel(a, -47, 48, () => 1);
  return kernel(b, -50, 50, () => 1);
}
/** local linear regression (tricube), half-width hH; causal = fit only past hH hours, value at now. */
function loclin(x, hH, causal = false) {
  const m = Math.round(hH * PH);
  return x.map((_, i) => {
    let S0 = 0, S1 = 0, S2 = 0, Y0 = 0, Y1 = 0, n = 0;
    for (let k = -m; k <= (causal ? 0 : m); k++) {
      const j = i + k; if (j < 0 || j >= x.length || !Number.isFinite(x[j])) continue;
      const u = Math.abs(k) / (m + 1), w = (1 - u ** 3) ** 3;
      S0 += w; S1 += w * k; S2 += w * k * k; Y0 += w * x[j]; Y1 += w * k * x[j]; n++;
    }
    if (n < 0.7 * (causal ? m + 1 : 2 * m + 1)) return NaN;
    const det = S0 * S2 - S1 * S1;
    return det ? (S2 * Y0 - S1 * Y1) / det : Y0 / S0; // value at k = 0
  });
}
// ---- leftover tidal constituents, fitted causally on the trailing 14 days, refit every 6 h --
const PERIODS = { M2: 12.4206, S2: 12, N2: 12.6583, K1: 23.9345, O1: 25.8193, M4: 6.2103, MS4: 6.1033, M6: 4.1402 };
function solve(M, y) { // Gaussian elimination, M n×n
  const n = y.length, a = M.map((r, i) => [...r, y[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    for (let r = c + 1; r < n; r++) { const f = a[r][c] / a[c][c]; for (let k = c; k <= n; k++) a[r][k] -= f * a[c][k]; }
  }
  const s = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let v = a[r][n]; for (let k = r + 1; k < n; k++) v -= a[r][k] * s[k]; s[r] = v / a[r][r]; }
  return s;
}
const basis = (t, tRef) => { const h = (t - tRef) / HR, b = [1, h / 24]; for (const P of Object.values(PERIODS)) { const w = 2 * Math.PI * h / P; b.push(Math.cos(w), Math.sin(w)); } return b; };
function harmonicCausal(x, fitDays = 14, refitH = 6) {
  const out = new Float64Array(x.length).fill(NaN), tidal = new Float64Array(x.length).fill(NaN);
  const W = fitDays * 24 * PH, R = refitH * PH;
  for (let s = 5 * 24 * PH; s < x.length + R; s += R) { // window grows from 5 d to fitDays
    const lo = Math.max(0, s - W), tRef = T[Math.min(s, x.length - 1)];
    const nb = 2 + 2 * Object.keys(PERIODS).length;
    const M = Array.from({ length: nb }, () => new Array(nb).fill(0)), y = new Array(nb).fill(0);
    let n = 0;
    for (let j = lo; j < s && j < x.length; j++) {
      if (!Number.isFinite(x[j])) continue; const b = basis(T[j], tRef); n++;
      for (let p = 0; p < nb; p++) { y[p] += b[p] * x[j]; for (let q = 0; q < nb; q++) M[p][q] += b[p] * b[q]; }
    }
    if (n < 5 * 24 * PH) continue; // need ≥5 days to separate constituents
    const c = solve(M, y);
    for (let i = s; i < Math.min(s + R, x.length); i++) {
      const b = basis(T[i], tRef); let v = 0; for (let p = 2; p < nb; p++) v += c[p] * b[p];
      tidal[i] = v; out[i] = x[i] - v; // remove periodic part only, keep mean and trend
    }
  }
  return { out, tidal };
}
// ---- scaled/shifted tide: refit amplitude factor and lag on the trailing 50 h, every hour ----
function scaledTide(fitH = 50) {
  const out = new Float64Array(N).fill(NaN), W = fitH * PH, info = [];
  for (let s = W; s < N + PH; s += PH) {
    let best = null;
    for (let L = -90; L <= 90; L += 6) {
      const ps = []; const os = [];
      for (let j = s - W; j < s && j < N; j++) if (Number.isFinite(obs[j])) { const p = predAt(T[j] - L * MIN); if (Number.isFinite(p)) { ps.push(p); os.push(obs[j]); } }
      if (ps.length < 0.7 * W) continue;
      const mp = ps.reduce((a, b) => a + b) / ps.length, mo = os.reduce((a, b) => a + b) / os.length;
      let sxy = 0, sxx = 0; ps.forEach((p, k) => { sxy += (p - mp) * (os[k] - mo); sxx += (p - mp) ** 2; });
      const a = sxy / sxx; let sse = 0; ps.forEach((p, k) => { sse += (os[k] - mo - a * (p - mp)) ** 2; });
      if (!best || sse < best.sse) best = { L, a, mp, sse };
    }
    if (!best) continue;
    info.push({ t: T[Math.min(s, N - 1)], a: best.a, L: best.L });
    for (let i = s; i < Math.min(s + PH, N); i++) out[i] = obs[i] - (best.mp + best.a * (predAt(T[i] - best.L * MIN) - best.mp));
  }
  return { out, info };
}

// ---- strategies -------------------------------------------------------------------------
const harm = harmonicCausal(A);
const sc = scaledTide();
const S = {
  raw: { name: 'Raw anomaly', s: A, live: true, lag: '0', kind: 'raw' },
  ma1c: { name: 'Moving average 1 h, centred', s: box(A, 4 * PH / 4 + 1 + 3), live: false, lag: '0 (needs +0.5 h)', kind: 'hind' },
  ma3c: { name: 'Moving average 3 h, centred', s: box(A, 3 * PH + 1), live: false, lag: '0 (needs +1.5 h)', kind: 'hind' },
  gau1: { name: 'Gaussian σ = 1 h, centred', s: gauss(A, 1), live: false, lag: '0 (needs +3 h)', kind: 'hind' },
  loess3: { name: 'LOESS local linear ±3 h, centred', s: loclin(A, 3), live: false, lag: '0 (needs +3 h)', kind: 'hind' },
  godin: { name: 'Godin 24-24-25 h low-pass', s: godin(A), live: false, lag: '0 (needs +35 h)', kind: 'hind' },
  ma3t: { name: 'Moving average 3 h, trailing', s: box(A, 3 * PH + 1, true), live: true, lag: '1.5 h', kind: 'live' },
  ema1: { name: 'Exponential average τ = 1 h', s: ema(A, 1), live: true, lag: '≈1 h', kind: 'live' },
  ll3t: { name: 'Local linear trend, trailing 3 h', s: loclin(A, 3, true), live: true, lag: '≈0 for a straight-line change', kind: 'live' },
  harm: { name: 'Leftover tide removed (8 constituents, trailing 14 d)', s: harm.out, live: true, lag: '0', kind: 'live' },
  harmll: { name: 'Leftover tide removed + trailing 3 h local linear', s: loclin(harm.out, 3, true), live: true, lag: '≈0', kind: 'live' },
  scaled: { name: 'Tide rescaled/shifted to fit trailing 50 h', s: sc.out, live: true, lag: '0', kind: 'live' },
  scaledll: { name: 'Rescaled tide + trailing 3 h local linear', s: loclin(sc.out, 3, true), live: true, lag: '≈0', kind: 'live' },
};
S.ma1c.s = box(A, PH + 1); // 1 h = 5 points

// ---- picks ------------------------------------------------------------------------------
const idx = (t) => Math.round((t - t0) / STEP);
const pst = (y, m, d, h = 0) => Date.UTC(y, m - 1, d, h) - PST; // Pacific clock → UTC ms
const sm = S.gau1.s, hf = A.map((v, i) => v - sm[i]);
function windowStats(i0, i1) {
  let mx = -Infinity, s = 0, s2 = 0, n = 0, r = 0, rn = 0;
  for (let i = i0; i < i1; i++) { if (Number.isFinite(sm[i])) { mx = Math.max(mx, sm[i]); s += sm[i]; s2 += sm[i] ** 2; n++; } if (Number.isFinite(hf[i])) { r += hf[i] ** 2; rn++; } }
  const mean = s / n; return { max: mx, std: Math.sqrt(s2 / n - mean * mean), hfRms: Math.sqrt(r / rn), n };
}
const len = 48 * PH, cands = [];
for (let i = idx(pst(2026, 11, 21)); i + len < idx(pst(2026, 12, 19)); i += 6 * PH) { const w = windowStats(i, i + len); if (w.n > 0.9 * len) cands.push({ i, ...w }); }
const storm = cands.reduce((a, b) => (b.max - b.std * 0 > a.max ? b : a));
const calm = cands.reduce((a, b) => (b.std + b.hfRms < a.std + a.hfRms ? b : a));
const picks = [
  { id: 'calm', title: 'Calm stretch', i0: calm.i, i1: calm.i + len },
  { id: 'storm', title: 'Storm / high anomaly', i0: storm.i, i1: storm.i + len },
  { id: 'dec21', title: '2026-12-21 to 12-22 (live edge)', i0: idx(pst(2026, 12, 21)), i1: N },
];

// ---- metrics ----------------------------------------------------------------------------
const lagD = Math.round(LUNAR_DAY / STEP); // comparison point one tidal day earlier (24 h 50 min)
const dH = (s) => s.map((v, i) => (i >= lagD ? v - s[i - lagD] : NaN));
function rms(a) { let s = 0, n = 0; for (const v of a) if (Number.isFinite(v)) { s += v * v; n++; } return n ? Math.sqrt(s / n) : NaN; }
function diffStd(s, i0, i1) { const d = []; for (let i = i0 + 1; i < i1; i++) d.push(s[i] - s[i - 1]); return rms(d); }
function measuredLag(s, ref, i0, i1) { // shift (h) that best matches the centred LOESS
  let best = null; for (let k = -4 * PH; k <= 4 * PH; k++) { const e = []; for (let i = i0; i < i1; i++) if (i - k >= 0 && i - k < N) e.push(s[i] - ref[i - k]); const r = rms(e); if (!best || r < best.r) best = { k, r }; }
  return best.k / PH;
}
const fmtT = (t) => new Date(t + PST).toISOString().slice(0, 16).replace('T', ' ');
const metrics = {};
for (const p of picks) {
  console.log(`\n## ${p.title}: ${fmtT(T[p.i0])} .. ${fmtT(T[p.i1 - 1])} PST`);
  const base = diffStd(A, p.i0, p.i1), baseDH = diffStd(dH(A), p.i0, p.i1);
  metrics[p.id] = {};
  for (const [k, st] of Object.entries(S)) {
    const rough = diffStd(st.s, p.i0, p.i1) / base;
    const dh = dH(st.s); const roughDH = diffStd(dh, p.i0, p.i1) / baseDH;
    const lag = measuredLag(st.s, S.loess3.s, p.i0, Math.min(p.i1, N - 3 * PH));
    const tail = st.s.slice(p.i0, p.i1); const cover = tail.filter(Number.isFinite).length / tail.length;
    const lastOk = (() => { for (let i = N - 1; i >= 0; i--) if (Number.isFinite(st.s[i])) return (N - 1 - i) / PH; })();
    // short-term variation left: RMS distance from the Godin low-pass, relative to raw
    const g = S.godin.s, dev = (s) => rms(Array.from({ length: p.i1 - p.i0 }, (_, q) => s[p.i0 + q] - g[p.i0 + q]));
    const wiggle = dev(st.s) / dev(A);
    metrics[p.id][k] = { rough, roughDH, lag, cover, lastOk, wiggle };
    console.log(`${st.name.padEnd(56)} wiggle ${wiggle.toFixed(2)}  roughness ${rough.toFixed(2)}  ΔHΔt roughness ${roughDH.toFixed(2)}  lag ${lag.toFixed(2)} h  cover ${(cover * 100).toFixed(0)}%  ends ${lastOk.toFixed(1)} h before latest`);
  }
}
const aInfo = sc.info.filter((r) => r.t > T[0]);
console.log(`\nrescaled tide: amplitude factor ${Math.min(...aInfo.map((r) => r.a)).toFixed(2)}..${Math.max(...aInfo.map((r) => r.a)).toFixed(2)}, lag ${Math.min(...aInfo.map((r) => r.L))}..${Math.max(...aInfo.map((r) => r.L))} min`);
console.log(`leftover tide amplitude (RMS of fitted periodic part): ${rms(harm.tidal).toFixed(3)} ft; raw anomaly minus Godin RMS: ${rms(A.map((v, i) => v - S.godin.s[i])).toFixed(3)} ft`);

// worked example at the latest reading
const iL = (() => { for (let i = N - 1; i >= 0; i--) if (Number.isFinite(obs[i])) return i; })();
const ex = {}; for (const k of ['raw', 'ema1', 'll3t', 'harm', 'harmll', 'scaled', 'scaledll', 'ma3t']) ex[k] = { now: S[k].s[iL], cmp: S[k].s[iL - lagD], d: S[k].s[iL] - S[k].s[iL - lagD] };
const cmpCentred = { loess3: S.loess3.s[iL - lagD], gau1: S.gau1.s[iL - lagD] };
console.log(`\nlatest ${fmtT(T[iL])} PST obs ${obs[iL].toFixed(2)}, comparison ${fmtT(T[iL - lagD])} obs ${obs[iL - lagD].toFixed(2)}`);
console.log(JSON.stringify({ ex, cmpCentred }, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v)));
writeFileSync(join(IMG, 'data', 'metrics.json'), JSON.stringify({ picks: picks.map((p) => ({ ...p, from: fmtT(T[p.i0]), to: fmtT(T[p.i1 - 1]) })), metrics, ex, cmpCentred }, null, 1));

// ---- figures (Plotly HTML; render.mjs screenshots them) ---------------------------------
const X = Array.from(T, (t) => fmtT(t));
const sl = (a, p) => Array.from(a.slice(p.i0, p.i1), (v) => (Number.isFinite(v) ? +v.toFixed(3) : null));
const COL = { raw: '#9aa0a6', obs: '#1f4e9c', pred: '#2a9d8f', a: '#d1495b', b: '#2e86ab', c: '#edae49', d: '#6a4c93' };
function page(file, title, rows, height = 900, shareX = true) {
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><script src="https://cdn.plot.ly/plotly-2.35.2.min.js"></script>
<style>body{margin:0;font-family:system-ui,sans-serif}</style></head><body><div id="p" style="width:1400px;height:${height}px"></div><script>
const rows=${JSON.stringify(rows)};const data=[],lay={title:{text:${JSON.stringify(title)},x:0.01,font:{size:17}},margin:{l:70,r:20,t:50,b:40},showlegend:true,legend:{orientation:'h',y:-0.06},grid:{rows:rows.length,columns:1,pattern:'independent',roworder:'top to bottom'},font:{size:12}};
rows.forEach((r,i)=>{const ax=i?String(i+1):'';r.traces.forEach(t=>data.push({type:'scatter',mode:'lines',x:t.x,y:t.y,name:t.name,line:{color:t.color,width:t.w||1.6,dash:t.dash||'solid'},xaxis:'x'+ax,yaxis:'y'+ax,showlegend:t.legend!==false,connectgaps:false}));
lay['yaxis'+ax]={title:{text:r.ylab},zeroline:r.zero||false};lay['xaxis'+ax]=${shareX}?{matches:i?'x':undefined,showticklabels:i===rows.length-1}:{};
lay.annotations=(lay.annotations||[]).concat([{text:r.title,xref:'x'+ax+' domain',yref:'y'+ax+' domain',x:0,y:1.08,showarrow:false,xanchor:'left',font:{size:13}}]);});
Plotly.newPlot('p',data,lay,{staticPlot:true}).then(()=>document.title='ready');</script></body></html>`;
  writeFileSync(join(IMG, file), html);
}
const tr = (p, k, color, extra = {}) => ({ x: X.slice(p.i0, p.i1), y: sl(S[k].s, p), name: S[k].name, color, ...extra });
const rawTr = (p, extra = {}) => ({ x: X.slice(p.i0, p.i1), y: sl(A, p), name: 'Raw anomaly', color: COL.raw, w: 1.2, ...extra });
for (const p of picks) {
  const x = X.slice(p.i0, p.i1);
  page(`${p.id}-overview.html`, `${p.title} — Mallard Island (CDEC MAL observed, NOAA 9415112 tide only +1.34 ft), times PST`, [
    { title: 'Water level (ft NAVD88)', ylab: 'ft', traces: [{ x, y: sl(obs, p), name: 'Observed', color: COL.obs }, { x, y: sl(pred, p), name: 'Tide only', color: COL.pred }] },
    { title: 'Anomaly ΔH = observed − tide only, with hindsight smoothers', ylab: 'ft', traces: [rawTr(p), tr(p, 'ma3c', COL.a), tr(p, 'loess3', COL.b), tr(p, 'godin', '#000', { w: 2.2 })] },
    { title: 'Anomaly with live-edge (causal) smoothers', ylab: 'ft', traces: [rawTr(p, { legend: false }), tr(p, 'ema1', COL.c), tr(p, 'll3t', COL.a, { dash: 'dot' }), tr(p, 'harmll', COL.d), tr(p, 'scaledll', COL.b, { dash: 'dash' })] },
    { title: 'ΔH Δt = ΔH @ t − ΔH @ t−24 h 50 min (one tidal day earlier)', ylab: 'ft', zero: true, traces: [
      { x, y: sl(dH(A), p), name: 'ΔH Δt raw', color: COL.raw, w: 1.2 },
      { x, y: sl(obs.map((o, i) => (i >= lagD ? o - obs[i - lagD] : NaN)), p), name: 'Observed change, no tide correction', color: '#bbb', dash: 'dot', w: 1 },
      { x, y: sl(dH(S.harmll.s), p), name: 'ΔH Δt, leftover tide removed + 3 h trend', color: COL.d },
      { x, y: sl(dH(S.scaledll.s), p), name: 'ΔH Δt, rescaled tide + 3 h trend', color: COL.b, dash: 'dash' }] },
  ], 1100);
}
// one figure per strategy: raw + strategy, all three picks stacked
for (const [k, st] of Object.entries(S)) {
  if (k === 'raw') continue;
  page(`strategy-${k}.html`, `${st.name} — ${st.live ? 'usable at the live edge' : 'hindsight only'}`, picks.map((p) => ({
    title: `${p.title}: ΔH (top line) and ΔH Δt (one tidal day)`, ylab: 'ft', zero: true, traces: [
      rawTr(p, { legend: p === picks[0] }), { ...tr(p, k, COL.a), legend: p === picks[0], name: st.name },
      { x: X.slice(p.i0, p.i1), y: sl(dH(A), p), name: 'ΔH Δt raw', color: '#cfd3d7', w: 1, legend: p === picks[0] },
      { x: X.slice(p.i0, p.i1), y: sl(dH(st.s), p), name: 'ΔH Δt ' + st.name, color: COL.b, legend: p === picks[0] }],
  })), 1000, false);
}
console.log('\nwrote HTML pages to', IMG);
