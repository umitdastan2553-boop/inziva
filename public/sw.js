/* İnziva Service Worker — Offline-ready PWA & Android TWA (PWABuilder) compatible */
const CACHE_NAME = 'inziva-shell-v11';
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-512-maskable.png',
  '/apple-touch-icon.png',
  '/dergah-3d-bg.jpg',
  '/rahle-bg.jpg',
  '/agac-bg.jpg',
  '/col-bg.jpg',
  '/magara-1p-bg.jpg',
  '/magara-bg.jpg',
  '/dervis-oturan.png',
  '/dervis-agac.png',
  '/sag-el.png',
  '/sol-el.png',
  '/yaprak.png',
];

function isDevPreviewHost(hostname) {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname.startsWith('ais-dev-') ||
    hostname.startsWith('ais-pre-') ||
    hostname.endsWith('.run.app')
  );
}

self.addEventListener('install', (event) => {
  if (!isDevPreviewHost(self.location.hostname)) {
    event.waitUntil(
      caches
        .open(CACHE_NAME)
        .then((cache) => Promise.allSettled(PRECACHE_URLS.map((u) => cache.add(u))))
        .catch(() => undefined)
    );
  }
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => isDevPreviewHost(self.location.hostname) || key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Never intercept on dev preview hosts so Vite dev server & AI Studio auth bridge stay untouched
  if (isDevPreviewHost(self.location.hostname)) {
    return;
  }

  // CRITICAL FOR ANDROID TWA / PWABUILDER & AI STUDIO PROXY:
  if (
    url.pathname.startsWith('/.well-known/') ||
    url.pathname.startsWith('/_aistudio') ||
    url.pathname.startsWith('/__')
  ) {
    return;
  }

  // Only handle GET requests.
  // Strictly bypass Range (206 Partial Content) requests and all audio/video media files
  // so Yürüyüş video and /sounds/*.mp3 files stream directly from network without stalling on mobile.
  if (
    request.method !== 'GET' ||
    request.headers.has('range') ||
    url.pathname.startsWith('/sounds/') ||
    /\.(mp3|ogg|wav|m4a|aac|flac|mp4|webm|mov)$/i.test(url.pathname)
  ) {
    return;
  }

  // Never intercept Vite dev/HMR endpoints or API calls
  if (
    url.pathname.startsWith('/@vite') ||
    url.pathname.startsWith('/@react-refresh') ||
    url.pathname.startsWith('/@id/') ||
    url.pathname.startsWith('/@fs/') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname.startsWith('/api/')
  ) {
    return;
  }

  // Navigation requests: network-first with cached app shell fallback (never cache redirected/error pages)
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const ct = response.headers.get('content-type') || '';
          if (
            response &&
            response.ok &&
            !response.redirected &&
            ct.includes('text/html') &&
            url.origin === self.location.origin
          ) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/index.html', copy)).catch(() => undefined);
          }
          return response;
        })
        .catch(() => caches.match('/index.html').then((cached) => cached || caches.match('/')))
    );
    return;
  }

  // Same-origin static assets & Google Fonts
  const isSameOrigin = url.origin === self.location.origin;
  const isGoogleFont =
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com';

  if (isSameOrigin || isGoogleFont) {
    const isImageAsset = /\.(jpg|jpeg|png|webp|svg)$/i.test(url.pathname);

    if (isSameOrigin && isImageAsset) {
      event.respondWith(
        fetch(request)
          .then((response) => {
            const ct = response.headers.get('content-type') || '';
            if (response && response.ok && !response.redirected && !ct.includes('text/html')) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
            }
            return response;
          })
          .catch(() => caches.match(request))
      );
      return;
    }

    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            const ct = response.headers.get('content-type') || '';
            if (
              response &&
              (response.ok || response.type === 'opaque') &&
              !response.redirected &&
              !ct.includes('text/html')
            ) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => undefined);
            }
            return response;
          })
          .catch(() => cached);

        return cached || networkFetch;
      })
    );
  }
});
