const CACHE_NAME = 'ladream-static-v1';
const STATIC_ASSETS = [
  '/styles.css',
  '/install.js',
  '/manifest.webmanifest',
  '/assets/ladream-kitchen-logo.jpg',
  '/assets/ladream-social-preview.jpg',
  '/assets/icon-192.png',
  '/assets/icon-512.png',
  '/offline.html'
];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(STATIC_ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    // Never cache portal HTML or account pages: they must always be fetched securely.
    event.respondWith(fetch(request).catch(() => caches.match('/offline.html')));
    return;
  }
  if (STATIC_ASSETS.includes(url.pathname)) {
    event.respondWith(caches.match(request).then(cached => cached || fetch(request)));
  }
});
