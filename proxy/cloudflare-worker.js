// Optional CORS proxy for CDEC, for live data on a static host (GitHub Pages).
//
// CDEC sends no CORS headers, so browsers block the app from reading it directly. This
// Cloudflare Worker forwards CDEC data requests only (nothing else) and adds the header.
//
// Deploy: Cloudflare dashboard → Workers & Pages → Create → "Hello World" Worker → Edit
// code → paste this file → Deploy. Optionally add a variable ALLOW_ORIGIN set to your
// site's origin (e.g. https://<user>.github.io) so only your page can use it.
// Then in the app: Settings → "CORS proxy URL template" →
//   https://<worker>.<account>.workers.dev/?url={url}
// (or set CDEC_PROXY_TEMPLATE in js/config.js to make it the default for everyone).

const ALLOWED = /^https:\/\/cdec\.water\.ca\.gov\/dynamicapp\/req\/(CSVDataServlet|JSONDataServlet)\?[^#]*$/;

export default {
  async fetch(request, env) {
    const cors = {
      'Access-Control-Allow-Origin': (env && env.ALLOW_ORIGIN) || '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: cors });

    const target = new URL(request.url).searchParams.get('url') || '';
    if (!ALLOWED.test(target)) {
      return new Response('This proxy only forwards CDEC data requests.', { status: 400, headers: cors });
    }

    let upstream;
    try {
      upstream = await fetch(target, {
        headers: { 'User-Agent': 'tide-cycle-explorer-proxy/1.0' },
        // Let Cloudflare cache identical queries briefly; CDEC updates every 15 minutes.
        cf: { cacheEverything: true, cacheTtl: 120 },
      });
    } catch (e) {
      return new Response(`CDEC unreachable: ${e && e.message ? e.message : e}`, { status: 502, headers: cors });
    }
    const headers = new Headers(cors);
    headers.set('Content-Type', upstream.headers.get('Content-Type') || 'text/plain; charset=utf-8');
    headers.set('Cache-Control', 'public, max-age=120');
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};
