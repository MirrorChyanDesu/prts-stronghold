// 青逝痕 Tenkinoko 制作
// Static SPA fallback worker for prts-stronghold-plaza:
// Existing static assets in dist-plaza are served directly by Workers Static Assets at zero Worker cost.
// Only unmatched paths reach this worker so missing hashed JS/CSS chunks return 404 no-store
// instead of poisoning EdgeOne/browser caches with 200 text/html + immutable.

const HTML_CACHE_CONTROL = 'public, max-age=0, s-maxage=300, stale-while-revalidate=600';
const STATIC_ASSET_EXT_RE = /\.(?:js|mjs|css|map|png|webp|jpe?g|gif|svg|ico|woff2?|ttf|eot|json|txt|xml|wasm)$/i;

export function isStaticAssetPath(pathname) {
  return pathname.startsWith('/assets/') || STATIC_ASSET_EXT_RE.test(pathname);
}

export default {
  async fetch(request, env) {
    const { method } = request;
    if (method !== 'GET' && method !== 'HEAD') {
      return new Response('Method Not Allowed', {
        status: 405,
        headers: { Allow: 'GET, HEAD', 'Cache-Control': 'no-store' },
      });
    }

    const url = new URL(request.url);
    if (isStaticAssetPath(url.pathname)) {
      return new Response('Not Found', {
        status: 404,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      });
    }

    const indexReq = new Request(new URL('/index.html', url.origin), {
      method,
      headers: request.headers,
    });
    const upstream = await env.ASSETS.fetch(indexReq);
    const headers = new Headers(upstream.headers);
    headers.set(
      'Cache-Control',
      url.searchParams.has('_r') ? 'private, no-store' : HTML_CACHE_CONTROL,
    );
    return new Response(method === 'HEAD' ? null : upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers,
    });
  },
};
