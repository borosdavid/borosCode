/* Bump VERSION whenever a shell asset changes. Never cache inventory or photos. */
'use strict';
const appPath = path => new URL(path, self.location.href).pathname;
const root = appPath('./');
const cachePrefix = root === '/' ? 'otthontar-shell-' : `otthontar-context:${root}:shell-`;
const central = new URL(self.location.href).searchParams.get('auth') === 'central';
const VERSION = cachePrefix + 'v21';
const shellCache = central ? VERSION + '-central' : VERSION;
const OFFLINE = appPath('offline.html');
const INVENTORY = appPath('leltar');
const ASSETS = [OFFLINE, ...['inventory.css','inventory.js','auth.js','photo-input.js','pwa.js',
    'leltar/assets/offline-store.js','leltar/assets/offline-inventory.js','manifest.webmanifest','icons/icon-180.png','icons/icon-192.png','icons/icon-512.png'].map(appPath)];
if (central) ASSETS.push(...['central-offline.js', 'central-offline-db.js', 'central-vault/index.js',
    'central-vault/crypto.js', 'central-vault/store.js'].map(x => appPath('leltar/assets/' + x)));
self.addEventListener('install', event => {
    // addAll is atomic; a failed installation leaves the active worker/cache intact.
    // No skipWaiting: an open editor must not switch application versions mid-save.
    event.waitUntil(caches.open(shellCache).then(cache => cache.addAll(ASSETS)));
});
self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        for (const key of await caches.keys()) {
            if (key.startsWith(cachePrefix) && key !== shellCache) await caches.delete(key);
        }
        await self.clients.claim();
    })());
});
self.addEventListener('fetch', event => {
    const request = event.request, url = new URL(request.url);
    if (request.method !== 'GET' || url.origin !== self.location.origin) return;
    // API (including photographs), auth and all unknown resources are network-only.
    if (url.pathname === appPath('api') || url.pathname.startsWith(appPath('api/'))) return;
    if (request.mode === 'navigate' && (url.pathname === INVENTORY || url.pathname.startsWith(INVENTORY + '/'))) {
        const fallback = () => caches.open(shellCache).then(cache => cache.match(OFFLINE));
        event.respondWith(fetch(request).then(response =>
            [502, 503, 504].includes(response.status) ? fallback() : response, fallback));
    } else if (!url.search) {
        // Thymeleaf fingerprints the fallback shell's assets. Resolve only known shell paths.
        const asset = url.pathname.replace(/-[0-9a-f]{32}(?=\.(?:js|css|webmanifest)$)/, '');
        if (ASSETS.includes(asset)) {
            event.respondWith(caches.open(shellCache).then(async cache => {
                if (asset === url.pathname) return (await cache.match(asset)) || fetch(request);
                const response = await fetch(request).catch(() => null);
                if (response && response.status < 500) return response;
                return (await cache.match(asset)) || response || Response.error();
            }));
        }
    }
});
