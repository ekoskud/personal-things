/*
 * NyuciYuk hub service worker (scope "/").
 *
 * It only ever handles the hub's own static assets. Requests under the app prefixes
 * (/balance/, /kartu/, /garasi/) and any /api/ path are never intercepted: no respondWith,
 * so the browser talks to the network exactly as if there were no service worker.
 * Those apps use auth cookies and must never be cached here. /version.json (the live build id) is left alone too.
 *
 * Bump VERSION whenever a precached file changes.
 */
'use strict';

const VERSION = 'v7';
const SHELL_CACHE = `hub-shell-${VERSION}`;
const ASSET_CACHE = `hub-assets-${VERSION}`;
const KEEP = [SHELL_CACHE, ASSET_CACHE];

const SHELL = [
  '/',
  '/styles.css',
  '/app.js',
  '/theme.js',
  '/i18n.js',
  '/manifest.webmanifest',
  '/favicon.svg',
];
const ASSETS = [
  '/fonts/geist.woff2',
  '/fonts/geist-mono.woff2',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
];

// Paths that belong to the proxied apps (or any API). Matches "/balance" and "/balance/...".
const PASSTHROUGH = ['/balance', '/kartu', '/garasi', '/api'];

function isPassthrough(pathname) {
  if (pathname.includes('/api/')) return true;
  return PASSTHROUGH.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

function isStaticAsset(pathname) {
  return pathname.startsWith('/fonts/') || pathname.startsWith('/icons/') || pathname === '/favicon.svg' || pathname === '/favicon.ico';
}

async function precache(cacheName, urls) {
  const cache = await caches.open(cacheName);
  // cache: 'reload' bypasses the HTTP cache so a new SW version gets fresh files.
  await cache.addAll(urls.map((u) => new Request(u, { cache: 'reload' })));
}

self.addEventListener('install', (event) => {
  event.waitUntil(Promise.all([precache(SHELL_CACHE, SHELL), precache(ASSET_CACHE, ASSETS)]).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith('hub-') && !KEEP.includes(n)).map((n) => caches.delete(n)));
    await self.clients.claim();
  })());
});

// Network first; on success refresh the cached copy, on failure serve the cache.
async function networkFirst(request, cacheKey, fallbackKey) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    // cache: 'no-cache' revalidates with the server, so a CDN-imposed browser TTL cannot serve stale files.
    const response = await fetch(request.mode === 'navigate' ? request : new Request(request, { cache: 'no-cache' }));
    if (cacheKey && response.ok && !response.redirected && response.type === 'basic') cache.put(cacheKey, response.clone());
    return response;
  } catch (err) {
    const cached = (cacheKey && (await cache.match(cacheKey))) || (fallbackKey && (await cache.match(fallbackKey)));
    if (cached) return cached;
    throw err;
  }
}

// Cache first for immutable-ish assets (fonts, icons).
async function cacheFirst(request) {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && response.type === 'basic') cache.put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isPassthrough(url.pathname)) return; // never touch the apps or any API
  if (url.pathname === '/sw.js' || url.pathname === '/version.json') return;

  if (request.mode === 'navigate') {
    // Hub pages: "/" (and "/index.html") are cached under "/". Other hub paths are not
    // cached, but fall back to the cached shell when offline.
    const isShell = url.pathname === '/' || url.pathname === '/index.html';
    event.respondWith(networkFirst(request, isShell ? '/' : null, '/'));
    return;
  }

  if (isStaticAsset(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  if (SHELL.includes(url.pathname)) {
    event.respondWith(networkFirst(request, url.pathname));
  }
  // Anything else on the hub origin: leave it to the network.
});
