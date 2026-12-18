/* Primo service worker (P10). Plain JS, served as-is from /sw.js (no build plugin).
 * App shell only: caches the public landing page, hashed build assets, icons and fonts of THIS origin.
 * Never caches API answers (Supabase is another origin), auth routes, /api, the sales demo or personal data.
 */
const SHELL_CACHE = 'primo-shell-v1';
const ASSET_CACHE = 'primo-assets-v1';
const KNOWN_CACHES = [SHELL_CACHE, ASSET_CACHE];
const SHELL_URLS = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];
const MAX_ASSET_ENTRIES = 120;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !KNOWN_CACHES.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function isBypassed(url, request) {
  if (request.method !== 'GET') return true;
  if (url.origin !== self.location.origin) return true; // Supabase, Turnstile, fonts CDN, …: never touched
  if (request.headers.has('authorization')) return true;
  const p = url.pathname;
  return (
    p.startsWith('/demo') ||
    p.startsWith('/api/') ||
    p.startsWith('/auth/') ||
    p.startsWith('/media/') ||
    p === '/sw.js'
  );
}

function isStaticAsset(pathname) {
  return (
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/icons/') ||
    /\.(?:woff2?|ttf)$/.test(pathname)
  );
}

async function trimCache(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - max; i += 1) await cache.delete(keys[i]);
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && response.type === 'basic') {
    const copy = response.clone();
    caches
      .open(ASSET_CACHE)
      .then((cache) => cache.put(request, copy))
      .then(() => trimCache(ASSET_CACHE, MAX_ASSET_ENTRIES))
      .catch(() => {});
  }
  return response;
}

async function networkFirstNavigation(request) {
  try {
    return await fetch(request);
  } catch (err) {
    const shell = await caches.match('/', { cacheName: SHELL_CACHE });
    if (shell) return shell;
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (isBypassed(url, request)) return;
  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }
  if (isStaticAsset(url.pathname)) {
    event.respondWith(cacheFirst(request));
  }
});

/* ---------------------------------------------------------------------------
 * P10 Deel B — Web push. The payload comes from notify-dispatch (encrypted, VAPID): title, body, icon, badge, tag,
 * url (same-origin path), unread (inbox count for the app-icon badge). Never trusts external URLs.
 * ------------------------------------------------------------------------- */
function safePath(raw) {
  return typeof raw === 'string' && raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\') ? raw : '/';
}

function setBadge(unread) {
  const nav = self.navigator;
  if (!nav || typeof nav.setAppBadge !== 'function' || !Number.isInteger(unread)) return Promise.resolve();
  const p = unread > 0 ? nav.setAppBadge(unread) : nav.clearAppBadge();
  return Promise.resolve(p).catch(() => {});
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === 'string' && data.title.trim() ? data.title.slice(0, 80) : 'Primo';
  const options = {
    body: typeof data.body === 'string' ? data.body.slice(0, 160) : '',
    icon: '/icons/icon-192.png',
    badge: '/icons/badge-96.png',
    tag: typeof data.tag === 'string' ? data.tag.slice(0, 64) : undefined,
    data: { url: safePath(data.url) },
  };
  event.waitUntil(Promise.all([self.registration.showNotification(title, options), setBadge(data.unread)]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(safePath(event.notification.data && event.notification.data.url), self.location.origin);
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const client = list.find((w) => new URL(w.url).origin === self.location.origin);
      if (client) {
        // The app routes in-place (React Router) and counts the open once per session.
        client.postMessage({ type: 'primo:navigate', url: target.pathname + target.search });
        return 'focus' in client ? client.focus() : undefined;
      }
      return self.clients.openWindow(target.href);
    }),
  );
});
