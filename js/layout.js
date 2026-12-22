// Forced layout (Settings → Layout): Mobile, Tablet or Desktop instead of the screen's own.
// A classic script run in <head>, before the page is drawn.
//
// The CSS picks the phone, tablet and desktop layouts by screen width (@media max-width:
// 700px for phones, 701-1180px for tablets). Rather than copy every one of those rules under
// a class, the page gets the width of the forced layout:
// - narrower than the window (Mobile on a desktop): the app runs in a centred frame of that
//   width, so its media rules see a phone; the outer page only holds the frame;
// - wider than the screen (Desktop on a phone): the viewport meta tag is set to that width,
//   so the phone shows the desktop page zoomed out.
// <html> gets the class layout-mobile, layout-tablet or layout-desktop either way, and
// layout-framed on the outer page of a frame.
(function () {
  var WIDTHS = { mobile: 390, tablet: 820, desktop: 1400 };
  var root = document.documentElement;
  var mode = 'auto';
  try {
    mode = localStorage.getItem('tides.layout') || 'auto';
  } catch (e) {}
  if (!WIDTHS[mode]) mode = 'auto';
  window.tidesLayout = { mode: mode, widths: WIDTHS, framed: false, inFrame: window.self !== window.top };
  if (mode === 'auto') return;
  root.classList.add('layout-' + mode);
  if (window.tidesLayout.inFrame) return;
  var w = WIDTHS[mode];
  var screenW = Math.min(window.innerWidth, (window.screen && window.screen.width) || Infinity);
  if (w < window.innerWidth - 40) {
    window.tidesLayout.framed = true;
    root.classList.add('layout-framed');
    document.addEventListener('DOMContentLoaded', function () {
      var frame = document.createElement('iframe');
      frame.className = 'layout-frame';
      frame.title = 'Tide Cycle Explorer, ' + mode + ' layout';
      frame.allow = 'clipboard-write';
      frame.src = location.href;
      frame.style.width = w + 'px';
      document.body.replaceChildren(frame);
    });
  } else if (w > screenW) {
    var meta = document.querySelector('meta[name="viewport"]');
    if (meta) meta.setAttribute('content', 'width=' + w);
  }
})();
