// Cloudflare Worker for 1% better: serves the app's files (bundled into assets.js by deploy.py)
// and the sync API under /api/.
import { handleApi } from './api.js';
import ASSETS from './assets.js';

const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "frame-ancestors 'none'",
};

function serveAsset(path) {
  const file = ASSETS[path === '/' ? '/index.html' : path];
  if (!file) return new Response('Not found', { status: 404, headers: SECURITY });
  const [type, base64] = file;
  const body = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
  // The page, worker and manifest are always revalidated so updates show up immediately.
  const cache = path.startsWith('/icons/') ? 'public, max-age=86400' : 'no-cache';
  return new Response(body, { headers: { 'Content-Type': type, 'Cache-Control': cache, ...SECURITY } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handleApi(request, env, url.pathname.slice(5));
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: SECURITY });
    return serveAsset(url.pathname);
  },
};
