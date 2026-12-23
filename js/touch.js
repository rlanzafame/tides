// Touch screens (phones, tablets): Plotly's own touch handling blocks page scrolling over a
// plot (it cancels every touch), zooms on a drag, resets on a double tap, and does not show
// hover values on a tap. On touch screens this module handles touches on a plot instead:
//  - a vertical swipe scrolls the page, as anywhere else;
//  - a sideways drag pans the time axis (the zoom buttons above the plot set the zoom);
//  - a tap shows the values of every line at the tapped time, until the next tap.
// Mouse and pen input keep Plotly's normal behaviour.

/** True on a device whose main pointer is a finger. */
export function isTouch() {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

/** Plotly config for the current device. */
export function plotlyConfig(base) {
  if (!isTouch()) return base;
  return { ...base, displayModeBar: false, doubleClick: false, scrollZoom: false, showTips: false };
}

const SLOP = 10; // px a finger may move and still count as a tap
const TAP_MS = 600;

/**
 * Install the touch handling on a Plotly element (once per element). With onTap, a tap calls
 * onTap(x) with the tapped time (the x axis value) instead of showing the values box. With
 * onPan, a sideways drag calls onPan(dx, phase) (phase 'start' | 'move' | 'end', dx in px
 * from the start of the drag) instead of panning the axes (used by js/slideplot.js).
 */
export function enableTapInspect(plotEl, { onTap, onPan, centerLine } = {}) {
  if (onTap) plotEl._onTap = onTap;
  if (onPan) plotEl._onPan = onPan;
  // centerLine: a fixed dashed line in the middle of the plot; a sideways drag slides the plot
  // behind it and the values box shows the values at the line (as on the Home tab).
  if (centerLine && isTouch() && !plotEl._centerLine) {
    plotEl._centerLine = true;
    if (typeof plotEl.on === 'function') plotEl.on('plotly_afterplot', () => requestAnimationFrame(() => centerInspect(plotEl)));
    requestAnimationFrame(() => centerInspect(plotEl)); // the first plot is already drawn
  }
  if (plotEl.dataset.touchHandled) return;
  plotEl.dataset.touchHandled = '1';
  let g = null; // the current gesture

  const opts = { capture: true, passive: true };
  plotEl.addEventListener('touchstart', (e) => {
    // Keep the touch from Plotly, which would cancel it and so block page scrolling.
    // Touches on the legend stay with Plotly, so legend entries can still be toggled.
    if (e.target.closest && e.target.closest('.legend')) return;
    e.stopPropagation();
    if (e.touches.length !== 1) { g = null; return; }
    const t = e.touches[0];
    g = { x: t.clientX, y: t.clientY, t: e.timeStamp, mode: null, start: axisRanges(plotEl) };
  }, opts);

  plotEl.addEventListener('touchmove', (e) => {
    if (!g) return;
    e.stopPropagation();
    const t = e.touches[0];
    const dx = t.clientX - g.x;
    const dy = t.clientY - g.y;
    if (!g.mode && Math.hypot(dx, dy) > SLOP) {
      g.mode = Math.abs(dx) > Math.abs(dy) ? 'pan' : 'scroll';
      if (g.mode === 'pan' && plotEl._onPan) plotEl._onPan(0, 'start');
    }
    if (g.mode === 'pan') {
      if (plotEl._onPan) plotEl._onPan(dx, 'move');
      else schedulePan(plotEl, g, dx);
    }
  }, opts);

  plotEl.addEventListener('touchend', (e) => {
    if (!g) return;
    e.stopPropagation();
    const t = e.changedTouches[0];
    const tap = !g.mode && e.timeStamp - g.t < TAP_MS;
    if (g.mode === 'pan' && plotEl._onPan) plotEl._onPan(t.clientX - g.x, 'end');
    if (g.mode === 'pan' && plotEl._centerLine) requestAnimationFrame(() => centerInspect(plotEl));
    g = null;
    if (tap) inspectAt(plotEl, t.clientX, t.clientY);
  }, opts);

  plotEl.addEventListener('touchcancel', () => {
    if (g && g.mode === 'pan' && plotEl._onPan) plotEl._onPan(NaN, 'end');
    g = null;
  }, opts);

  // On phones the box is pinned to the screen: close it once the plot scrolls out of view.
  if (typeof IntersectionObserver === 'function') {
    new IntersectionObserver((entries) => {
      if (!entries[0].isIntersecting) clearReadout(plotEl);
    }).observe(plotEl);
  }
}

/** The x axes of the plot with their range in linear (ms) units at the start of a gesture. */
function axisRanges(plotEl) {
  const fl = plotEl._fullLayout;
  if (!fl) return [];
  return Object.keys(fl)
    .filter((k) => /^xaxis\d*$/.test(k) && fl[k] && fl[k].range && !fl[k].fixedrange)
    .map((k) => {
      const ax = fl[k];
      return { key: k, ax, r: ax.range.map((v) => ax.r2l(v)), len: ax._length };
    });
}

function schedulePan(plotEl, g, dx) {
  g.dx = dx;
  if (g.frame) return;
  g.frame = requestAnimationFrame(() => {
    g.frame = null;
    const upd = {};
    for (const a of g.start) {
      const shift = (-g.dx * (a.r[1] - a.r[0])) / a.len;
      upd[a.key + '.range'] = [a.ax.l2r(a.r[0] + shift), a.ax.l2r(a.r[1] + shift)];
    }
    if (Object.keys(upd).length) window.Plotly.relayout(plotEl, upd);
    if (plotEl._centerLine) centerInspect(plotEl);
  });
}

/** The fixed centre line and the values at it (centerLine plots). */
function centerInspect(plotEl) {
  const Plotly = window.Plotly;
  const fl = plotEl._fullLayout;
  if (!Plotly || !Plotly.Fx || !fl || !fl.xaxis) return;
  const xa = fl.xaxis;
  const plots = fl._plots || {};
  const same = Object.keys(plots).filter((id) => plots[id].xaxis === xa);
  if (!same.length) return;
  let line = plotEl.querySelector(':scope > .tap-centerline');
  if (!line) {
    line = document.createElement('div');
    line.className = 'tap-centerline';
    line.setAttribute('aria-hidden', 'true');
    if (getComputedStyle(plotEl).position === 'static') plotEl.style.position = 'relative';
    plotEl.append(line);
  }
  line.style.left = `${xa._offset + xa._length / 2}px`;
  line.style.top = `${fl._size.t}px`;
  line.style.height = `${Math.max(0, fl.height - fl._size.t - fl._size.b)}px`;
  Plotly.Fx.hover(plotEl, { xval: xa.p2c(xa._length / 2) }, same);
  showReadout(plotEl);
}

function inspectAt(plotEl, clientX, clientY) {
  const Plotly = window.Plotly;
  const fl = plotEl._fullLayout;
  if (!Plotly || !Plotly.Fx || !fl) return;
  const box = plotEl.getBoundingClientRect();
  const px = clientX - box.left;
  const py = clientY - box.top;
  // The subplot under the finger, then every subplot sharing its x axis, so the label lists
  // each panel's value at that time.
  const plots = fl._plots || {};
  const hit = Object.keys(plots).find((id) => {
    const p = plots[id];
    const xa = p.xaxis;
    const ya = p.yaxis;
    return xa && ya && px >= xa._offset && px <= xa._offset + xa._length && py >= ya._offset && py <= ya._offset + ya._length;
  });
  if (!hit) {
    Plotly.Fx.unhover(plotEl);
    clearReadout(plotEl);
    return;
  }
  const xa = plots[hit].xaxis;
  const xval = xa.p2c(px - xa._offset); // Fx.hover wants a number (ms for a date axis)
  if (plotEl._onTap) return plotEl._onTap(xval);
  const same = Object.keys(plots).filter((id) => plots[id].xaxis === xa);
  Plotly.Fx.hover(plotEl, { xval }, same);
  showReadout(plotEl);
}

// Plotly's floating label is too wide for a phone and covers the lines, so on touch screens
// it is hidden (CSS) and its lines are shown in a box under the plot instead. The plot keeps
// its thin vertical line at the tapped time.
function showReadout(plotEl) {
  const label = plotEl.querySelector('.hoverlayer .legend');
  let box = plotEl.nextElementSibling;
  if (!box || !box.classList.contains('tap-readout')) {
    box = document.createElement('div');
    box.className = 'tap-readout';
    box.setAttribute('aria-live', 'polite');
    plotEl.after(box);
  }
  if (!label) {
    box.hidden = true;
    return;
  }
  const title = label.querySelector('.legendtitletext');
  const head = document.createElement('p');
  head.className = 'tap-readout-time';
  head.textContent = title ? title.textContent : '';
  const list = document.createElement('ul');
  for (const tr of label.querySelectorAll('.traces')) {
    const text = tr.querySelector('.legendtext');
    if (!text) continue;
    const li = document.createElement('li');
    const sw = document.createElement('span');
    sw.className = 'tap-swatch';
    sw.style.background = swatchColor(tr);
    const [name, ...rest] = text.textContent.split(' : ');
    const b = document.createElement('b');
    b.textContent = name;
    li.append(sw, b, document.createTextNode(rest.length ? ': ' + rest.join(' : ') : ''));
    list.append(li);
  }
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'ghost tap-readout-close';
  close.textContent = 'Close';
  close.addEventListener('click', () => {
    box.hidden = true;
    window.Plotly.Fx.unhover(plotEl);
  });
  box.replaceChildren(head, list, close);
  box.hidden = false;
}

function swatchColor(traceEl) {
  for (const path of traceEl.querySelectorAll('path')) {
    for (const c of [path.style.stroke, path.style.fill]) {
      if (c && c !== 'none' && !/^rgba?\(255, 255, 255/.test(c) && !/rgba\([^)]*, 0\)$/.test(c)) return c;
    }
  }
  return 'transparent';
}

/** Hide the readout box of a plot, e.g. after it is redrawn. */
export function clearReadout(plotEl) {
  const box = plotEl.nextElementSibling;
  if (box && box.classList.contains('tap-readout')) box.hidden = true;
}
