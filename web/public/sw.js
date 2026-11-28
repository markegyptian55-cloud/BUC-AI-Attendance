const MODEL_CACHE = 'buc-models-v2';
const SHELL_CACHE = 'buc-shell-v2';
const CORE_MODEL_URLS = [
  '/models/det_500m.onnx',
  '/models/w600k_mbf.onnx',
  '/ort/ort-wasm-simd-threaded.wasm',
  '/ort/ort-wasm-simd-threaded.mjs',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(['/manifest.webmanifest', '/icon.svg'])).catch(() => undefined)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== MODEL_CACHE && key !== SHELL_CACHE)
          .map((oldKey) => caches.delete(oldKey))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'PRECACHE_CORE_MODELS') {
    const extra = event.data.includeYolo ? ['/models/yolo11n.onnx'] : [];
    const urls = [...CORE_MODEL_URLS, ...extra];
    event.waitUntil(
      caches.open(MODEL_CACHE).then(async (cache) => {
        for (const url of urls) {
          const hit = await cache.match(url);
          if (!hit) {
            try {
              await cache.add(url);
            } catch {
              // Offline or partial network; ignore individual failures cleanly
            }
          }
        }
        const clients = await self.clients.matchAll();
        for (const c of clients) {
          c.postMessage({ type: 'MODEL_PRECACHE_DONE', urls });
        }
      })
    );
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // CacheFirst for edge AI models & ONNX WASM runtimes (~15.4 MB core / ~25.55 MB full)
  if (url.pathname.startsWith('/models/') || url.pathname.startsWith('/ort/')) {
    event.respondWith(
      caches.open(MODEL_CACHE).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const fresh = await fetch(req);
        if (fresh && fresh.ok) {
          cache.put(req, fresh.clone());
        }
        return fresh;
      })
    );
    return;
  }

  // Never cache Supabase auth/API redirects or server RSC data blindly; use NetworkFirst for navigation shell
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((c) => c.put(req, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(async () => {
          const cached = await caches.match(req);
          return cached || caches.match('/operator') || caches.match('/login');
        })
    );
  }
});
