// Service worker: la app abre sin conexión. Solo guarda archivos de la app, nunca datos de entrenamiento.
// build.js sustituye los valores de CACHE y FONTS_CSS. Cada versión publicada se usa en la siguiente apertura.
const CACHE = 'fuerza-app-03ac9ca38f';
const FONT_CACHE = 'fuerza-fonts-v1';
const FONTS_CSS = 'https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&family=Barlow:wght@400;500;600;700&display=swap';
const SHELL = ['./', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
const isFont = url => /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url);

// Las fuentes son opcionales: si fallan, la app funciona igual con las del sistema.
async function cacheFonts() {
  try {
    const cache = await caches.open(FONT_CACHE);
    if (await cache.match(FONTS_CSS, { ignoreVary: true })) return;
    const res = await fetch(FONTS_CSS);
    if (!res.ok) return;
    const css = await res.clone().text();
    await cache.addAll([...new Set(css.match(/https:\/\/fonts\.gstatic\.com\/[^)'"\s]+/g) || [])]);
    await cache.put(FONTS_CSS, res);
  } catch (e) { /* sin fuentes */ }
}

async function saveShell() {
  const cache = await caches.open(CACHE);
  await cache.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })));
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    await saveShell();
    await self.skipWaiting(); // seguro: la página es un solo archivo y no se recarga sola
  })());
});

// Las páginas de versiones antiguas no saben avisar de que hay una nueva: se recargan una vez.
// Las que contestan enseñan el aviso y decide la persona. Los datos y borradores ya están guardados en el dispositivo.
async function refreshOldPages() {
  for (const c of await self.clients.matchAll({ type: 'window' })) {
    if (c.visibilityState !== 'visible') continue;
    const answers = await new Promise(done => {
      const ch = new MessageChannel(); ch.port1.onmessage = () => done(true);
      c.postMessage('fuerza-version', [ch.port2]); setTimeout(() => done(false), 2000);
    });
    if (!answers) await c.navigate(c.url).catch(() => { });
  }
}

self.addEventListener('activate', event => {
  let updated = false;
  event.waitUntil((async () => {
    // En github.io varias webs comparten origen: borrar solo las cachés de esta app.
    for (const k of await caches.keys()) if (k.startsWith('fuerza-app-') && k !== CACHE) { await caches.delete(k); updated = true; }
    await self.clients.claim();
    if (updated) refreshOldPages().catch(() => { }); // sin esperar: la recarga necesita que esto termine
  })());
  cacheFonts(); // sin esperar: una red lenta no debe retrasar la app
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (isFont(req.url)) {
    event.respondWith(caches.open(FONT_CACHE).then(c => c.match(req.url, { ignoreVary: true })).then(r => {
      if (r) return r;
      event.waitUntil(cacheFonts());
      return fetch(req);
    }));
    return;
  }
  if (new URL(req.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req.mode === 'navigate' ? './' : req);
    if (hit) return hit;
    // Otra app del mismo github.io puede haber borrado esta caché: se rehace en cuanto hay conexión.
    if (req.mode === 'navigate') event.waitUntil(saveShell().catch(() => { }));
    return fetch(req);
  })());
});
