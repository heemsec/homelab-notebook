'use strict';
const CACHE = 'homelab-notebook-shell-v12';
const FILES = [
  './',
  './index.html',
  './privacy.html',
  './terms.html',
  './styles.css',
  './theme.js',
  './labs-core.js',
  './security-core.js',
  './entitlement.js',
  './app-lock.js',
  './app.js',
  './brand.js',
  './crash-reports.js',
  './diagram-view.js',
  './diagram-export.js',
  './walkthrough.js',
  './pwa.js',
  './data/eol.json',
  './manifest.webmanifest',
  './favicon.svg',
  './favicon.ico',
  './data/power-parts.json',
  './icons/favicon-32.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable.png',
  './icons/apple-touch-icon.png'
];
self.addEventListener('install', event => event.waitUntil(
  caches.open(CACHE).then(cache => cache.addAll(FILES)).then(() => self.skipWaiting())
));
self.addEventListener('activate', event => event.waitUntil(
  caches.keys().then(keys => Promise.all(
    keys.filter(k => k.startsWith('homelab-notebook-shell-') && k !== CACHE).map(k => caches.delete(k))
  )).then(() => self.clients.claim())
));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (event.request.mode === 'navigate') {
    const page = url.pathname.endsWith('/privacy.html') ? './privacy.html' : url.pathname.endsWith('/terms.html') ? './terms.html' : './index.html';
    event.respondWith(
      caches.match(new URL(page, self.registration.scope)).then(hit => hit || fetch(event.request))
    );
    return;
  }
  event.respondWith(caches.match(event.request).then(hit => hit || fetch(event.request)));
});
