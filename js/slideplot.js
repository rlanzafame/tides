// A sliding Plotly plot: the time of interest is FIXED in the middle of the plot (a dashed
// line and bullseye rings drawn on top as HTML), and dragging, swiping, the mouse wheel or the
// arrow keys slide the axes and lines behind it. The page draws the plot once with all the data
// it has loaded (more than fits on screen) and this module only shifts the x range, one
// Plotly.relayout per animation frame. The limits logic is page-free in js/slidewindow.js.
//
// Used by the Home tab (js/homepage.js); made to be reused (the "I'm Old" mode).
//
//   const sp = createSlidePlot(node, {
//     width: () => 2 * DAY,                 // visible span (ms)
//     toX: (t) => wallString(t, tz),        // epoch ms → x axis value
//     fromAxis: (ms) => epochMs,            // Plotly's linear x value (ms) → epoch ms
//     limits: () => ({ min, max, stops }),  // centre limits; stops pause forward motion
//     loaded: () => [start, end],           // time range of the loaded data
//     onNeed: (dir) => Promise | null,      // 'earlier' | 'later': load more (null: no more)
//     onMove: (t, { gesture }) => {},       // centre moved (live while dragging)
//     onSettle: (t) => {},                  // a gesture ended
//     markers: (t) => [{ yaxis: 'y', v, color }], // bullseye rings at the centre
//     snaps: () => [t, …],                  // optional: times the centre sticks to while dragging
//     stopText: (stop) => 'Limit of …',     // text of the box at a pause / the end
//     endText: () => 'Limit of forecast data',
//     xaxes: ['xaxis'],                     // layout keys of the x axes to slide
//   });
//   Plotly.react(node, traces, { ...layout, xaxis: { ...x, range: sp.xRange() } });
//   sp.afterDraw();                         // after every Plotly.react
//   sp.setCenter(t);                        // jump (e.g. a linked plot or a tap)
//   sp.center                               // the current centre (epoch ms)
//
// A pause at a stop holds for the rest of that gesture and shows the box; the next gesture
// goes on. Reaching the start of the loaded data shows "Loading data…" while onNeed runs.

import { stepCenter, needsEarlier, needsLater } from './slidewindow.js';
import { enableTapInspect } from './touch.js';

export function createSlidePlot(node, o) {
  const xaxes = o.xaxes || ['xaxis'];
  const released = new Set();
  const sp = { center: NaN };
  let gesture = null; // { c0, hit }
  let frame = 0;
  let pending = null; // the desired centre for the next frame
  let loading = null; // the onNeed promise in flight
  let wheelTimer = 0;

  // A wrapper holds the plot and the overlay (the line, rings and the limit box).
  let wrap = node.parentElement;
  if (!wrap.classList.contains('slide-wrap')) {
    wrap = document.createElement('div');
    wrap.className = 'slide-wrap';
    node.before(wrap);
    wrap.append(node);
  }
  const overlay = document.createElement('div');
  overlay.className = 'slide-overlay';
  overlay.setAttribute('aria-hidden', 'true');
  const vline = document.createElement('div');
  vline.className = 'slide-vline';
  const axisline = document.createElement('div'); // thin white line into the time axis labels
  axisline.className = 'slide-axisline';
  overlay.append(vline, axisline);
  const note = document.createElement('button');
  note.type = 'button';
  note.className = 'slide-note';
  note.hidden = true;
  note.addEventListener('click', () => hideNote());
  wrap.append(overlay, note);
  document.addEventListener('pointerdown', (e) => {
    if (!note.hidden && !loading && e.target !== note) hideNote();
  });

  const width = () => (typeof o.width === 'function' ? o.width() : o.width);

  sp.xRange = (c = sp.center) => [o.toX(c - width() / 2), o.toX(c + width() / 2)];

  function relayout() {
    const r = sp.xRange();
    const upd = {};
    for (const k of xaxes) upd[k + '.range'] = r;
    if (node._fullLayout && window.Plotly) window.Plotly.relayout(node, upd);
    placeOverlay();
  }

  function placeOverlay() {
    const fl = node._fullLayout;
    if (!fl || !fl.xaxis) return;
    const xa = fl[xaxes[0]] || fl.xaxis;
    const x = xa._offset + xa._length / 2;
    const top = fl._size.t;
    const bottom = fl.height - fl._size.b;
    vline.style.left = `${x}px`;
    vline.style.top = `${top}px`;
    vline.style.height = `${Math.max(0, bottom - top)}px`;
    axisline.style.left = `${x}px`;
    axisline.style.top = `${top}px`; // full plot height, on into the time axis labels
    axisline.style.height = `${Math.max(0, bottom - top + 8)}px`;
    for (const r of overlay.querySelectorAll('.slide-ring')) r.remove();
    const marks = o.markers ? o.markers(sp.center) : [];
    for (const m of marks) {
      if (!Number.isFinite(m.v)) continue;
      const ya = fl[m.yaxis === 'y' || !m.yaxis ? 'yaxis' : 'yaxis' + m.yaxis.slice(1)];
      if (!ya) continue;
      const y = ya._offset + ya.c2p(m.v);
      if (!(y >= ya._offset - 2 && y <= ya._offset + ya._length + 2)) continue;
      const ring = document.createElement('div');
      ring.className = 'slide-ring';
      ring.style.left = `${x}px`;
      ring.style.top = `${y}px`;
      ring.style.setProperty('--ring', m.color || 'currentColor');
      overlay.append(ring);
    }
  }

  function showNote(text) {
    note.textContent = text;
    note.hidden = false;
  }
  function hideNote() {
    note.hidden = true;
  }
  sp.showNote = showNote;
  sp.hideNote = hideNote;

  /** Move towards centre `want` within the limits (one step), handling pauses and edges. */
  function apply(want) {
    const lim = o.limits();
    const r = stepCenter(sp.center, want - sp.center, lim, released);
    sp.center = r.c;
    if (r.hit) {
      if (gesture) gesture.hit = r.hit;
      showNote(o.stopText ? o.stopText(r.hit) : r.hit.label);
    } else if (r.edge === 'max') {
      const more = o.onNeed && !loading ? o.onNeed('later') : null;
      if (more) waitFor(more);
      else if (!loading) showNote(o.endText ? o.endText() : 'Limit of data');
    } else if (r.edge === 'min') {
      const more = o.onNeed && !loading ? o.onNeed('earlier') : null;
      if (more) waitFor(more);
      else if (loading) showNote('Loading data…');
    }
    // Load ahead quietly when the window nears the loaded start (or end).
    if (o.onNeed && o.loaded && !loading) {
      const [a, b] = o.loaded();
      const half = width() / 2;
      if (needsEarlier(sp.center, half, a, half)) quiet(o.onNeed('earlier'));
      else if (needsLater(sp.center, half, b, half)) quiet(o.onNeed('later'));
    }
    relayout();
    if (o.onMove) o.onMove(sp.center, { gesture: !!gesture });
  }

  function quiet(p) {
    if (!p) return;
    loading = p;
    p.finally(() => {
      if (loading === p) loading = null;
    });
  }

  function waitFor(p) {
    showNote('Loading data…');
    loading = p;
    p.then(
      () => hideNote(),
      () => showNote('Could not load more data'),
    ).finally(() => {
      if (loading === p) loading = null;
    });
  }

  function schedule(want) {
    pending = want;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const w = pending;
      pending = null;
      if (Number.isFinite(w)) apply(w);
    });
  }

  const msPerPx = () => {
    const fl = node._fullLayout;
    const xa = fl && (fl[xaxes[0]] || fl.xaxis);
    return xa && xa._length ? width() / xa._length : 0;
  };

  function begin() {
    gesture = { c0: sp.center, hit: null };
  }
  // Snaps (e.g. the high and low tides): while dragging, the centre sticks to one when it
  // comes within a few pixels, so their times and heights are easy to read.
  const SNAP_PX = 7;
  function snapped(want) {
    if (!o.snaps) return want;
    const tol = SNAP_PX * msPerPx();
    let best = want;
    let bestD = tol;
    for (const s of o.snaps()) {
      const d = Math.abs(s - want);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }
  function drag(dx) {
    if (!gesture) begin();
    schedule(snapped(gesture.c0 - dx * msPerPx()));
  }
  function end() {
    if (!gesture) return;
    if (gesture.hit) released.add(gesture.hit.t);
    gesture = null;
    if (o.onSettle) o.onSettle(sp.center);
  }

  // Touch: the shared handling in touch.js (vertical swipes still scroll the page).
  enableTapInspect(node, {
    onTap: (xAxisMs) => sp.setCenter(o.fromAxis(xAxisMs), { notify: true }),
    onPan: (dx, phase) => {
      if (phase === 'start') begin();
      else if (phase === 'move') drag(dx);
      else end();
    },
  });

  // Mouse: drag to slide, click to bring a time to the middle.
  let m = null;
  node.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    if (e.target.closest && e.target.closest('.legend, .modebar')) return;
    m = { x: e.clientX, moved: false };
    node.setPointerCapture(e.pointerId);
  });
  node.addEventListener('pointermove', (e) => {
    if (!m) return;
    const dx = e.clientX - m.x;
    if (!m.moved && Math.abs(dx) > 3) {
      m.moved = true;
      begin();
      node.classList.add('is-dragging');
    }
    if (m.moved) drag(dx);
  });
  const up = (e) => {
    if (!m) return;
    const wasDrag = m.moved;
    m = null;
    node.classList.remove('is-dragging');
    if (wasDrag) end();
    else if (e.type === 'pointerup') {
      const fl = node._fullLayout;
      const xa = fl && (fl[xaxes[0]] || fl.xaxis);
      if (!xa) return;
      const px = e.clientX - node.getBoundingClientRect().left - xa._offset;
      if (px >= 0 && px <= xa._length) sp.setCenter(o.fromAxis(xa.p2l(px)), { notify: true });
    }
  };
  node.addEventListener('pointerup', up);
  node.addEventListener('pointercancel', up);

  // Wheel (or a trackpad's sideways swipe): each burst is one gesture.
  node.addEventListener(
    'wheel',
    (e) => {
      // A plain vertical wheel scrolls the page; Shift+wheel or a sideways trackpad swipe slides.
      const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY);
      if (!sideways && !e.shiftKey) return;
      const d = sideways ? e.deltaX : e.deltaY;
      if (!d) return;
      e.preventDefault();
      if (!gesture) begin();
      gesture.c0 = sp.center; // relative steps
      schedule(sp.center + d * (e.deltaMode === 1 ? 16 : 1) * msPerPx());
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(end, 350);
    },
    { passive: false },
  );

  // Keys: ← → one hour, with Shift six hours.
  if (!node.hasAttribute('tabindex')) node.tabIndex = 0;
  node.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const step = (e.shiftKey ? 6 : 1) * 3600e3 * (e.key === 'ArrowLeft' ? -1 : 1);
    begin();
    apply(sp.center + step);
    end();
  });

  /** Jump to t (clamped to the limits, no pauses). notify: call onMove and onSettle. */
  sp.setCenter = (t, { notify = false } = {}) => {
    if (!Number.isFinite(t)) return;
    const lim = o.limits();
    let c = t;
    if (Number.isFinite(lim.max)) c = Math.min(c, lim.max);
    if (Number.isFinite(lim.min)) c = Math.max(c, lim.min);
    sp.center = c;
    relayout();
    if (notify) {
      if (o.onMove) o.onMove(c, { gesture: false });
      if (o.onSettle) o.onSettle(c);
    }
  };

  /** Call after every Plotly.react of the node (places the line and rings). */
  sp.afterDraw = () => placeOverlay();
  /** Re-place the rings (e.g. after the values changed without a redraw). */
  sp.refreshMarkers = () => placeOverlay();

  return sp;
}
