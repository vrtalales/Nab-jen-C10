// Service worker: aplikace funguje i bez signálu (uloží se ji celou, včetně dat stanic).
// Při každé změně souborů zvyš číslo verze, jinak se telefonu nemusí načíst nová verze.
const VERSION = 'c10-v35';
const SHELL = [
  './', './index.html', './manifest.webmanifest',
  './css/style.css', './js/config.js', './js/core.js', './js/app.js',
  './vendor/leaflet/leaflet.css', './vendor/leaflet/leaflet.js', './vendor/leaflet/images/marker-icon.png',
  './vendor/leaflet/images/marker-icon-2x.png', './vendor/leaflet/images/marker-shadow.png',
  './vendor/leaflet/images/layers.png', './vendor/leaflet/images/layers-2x.png',
  './vendor/markercluster/leaflet.markercluster.js', './vendor/markercluster/MarkerCluster.css',
  './vendor/markercluster/MarkerCluster.Default.css', './vendor/xlsx/xlsx.full.min.js',
  './data/stations.json', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png',
];
const TILE_CACHE = 'c10-tiles';
const MAX_TILES = 800;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(k => k !== VERSION && k !== TILE_CACHE).map(k => caches.delete(k))
  )).then(() => self.clients.claim()));
});

async function trimTiles() {
  const c = await caches.open(TILE_CACHE);
  const keys = await c.keys();
  if (keys.length > MAX_TILES) await Promise.all(keys.slice(0, keys.length - MAX_TILES).map(k => c.delete(k)));
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;

  // Mapové dlaždice: zkus síť, jinak to, co už je v telefonu
  if (url.hostname.endsWith('tile.openstreetmap.org')) {
    e.respondWith((async () => {
      const c = await caches.open(TILE_CACHE);
      try {
        const r = await fetch(e.request);
        if (r.ok) { c.put(e.request, r.clone()); trimTiles(); }
        return r;
      } catch (err) {
        const cached = await c.match(e.request);
        if (cached) return cached;
        throw err;
      }
    })());
    return;
  }

  // Vlastní soubory: nejdřív z telefonu (rychlé a offline)
  if (url.origin === self.location.origin) {
    // Nejdřív síť (aby se změny projevily hned), offline záloha z telefonu
    e.respondWith(fetch(e.request).then(r => {
      if (r.ok) caches.open(VERSION).then(c => c.put(e.request, r.clone()));
      return r;
    }).catch(() => caches.match(e.request).then(hit => hit || caches.match('./index.html'))));
  }
  // Směrování a geokódování jdou vždy na síť (vyžadují připojení)
});
