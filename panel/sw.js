/* Miquel Markets · Panel · service worker
 * - El panel y sus datos (../index.html y el Dashboard de Screeners) van siempre primero a la red:
 *   así se ven los datos del día. Sin conexión se muestra la última versión guardada.
 * - Iconos, Chart.js y fuentes: desde caché, refrescados en segundo plano.
 * - TradingView y el resto de terceros no se tocan.
 * Las cachés se llaman «panel-…»: el service worker de la web borra las que empiezan por «mm-».
 * Si cambias la estrategia de caché, sube VERSION para que se borren las cachés antiguas.
 */
const VERSION = 'v1';
const PAGINAS = 'panel-paginas-' + VERSION;
const ESTATICOS = 'panel-estaticos-' + VERSION;
const INICIO = new URL('./', self.location).href;
const DATOS = new URL('../index.html', self.location).href;
const RAIZ_WEB = new URL('../', self.location).href;
const PRECARGA = ['manifest.webmanifest', '../icons/icon-192.png', '../icons/apple-touch-icon.png'];
const CDN = ['cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const ESPERA_RED = 8000; // ms antes de recurrir a la copia guardada si la red no responde

self.addEventListener('install', (e) => {
  e.waitUntil(
    Promise.all([
      caches.open(PAGINAS).then((c) => c.add(INICIO)),
      caches.open(ESTATICOS).then((c) => c.addAll(PRECARGA)),
    ])
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('panel-') && k !== PAGINAS && k !== ESTATICOS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* Red primero, con copia de respaldo guardada con la clave indicada */
function redPrimero(req, clave) {
  return caches.open(PAGINAS).then((cache) => {
    const red = fetch(req).then((res) => {
      if (res && res.ok) cache.put(clave, res.clone());
      return res;
    });
    const respaldo = () => cache.match(clave, { ignoreSearch: true });
    let temporizador;
    const lenta = new Promise((ok) => {
      temporizador = setTimeout(() => respaldo().then((r) => r && ok(r)), ESPERA_RED);
    });
    return Promise.race([red, lenta])
      .then((r) => { clearTimeout(temporizador); return r; })
      .catch(() => { clearTimeout(temporizador); return respaldo().then((r) => r || Response.error()); });
  });
}

/* Caché primero y refresco en segundo plano */
function cacheYRefresco(e) {
  return caches.open(ESTATICOS).then((cache) =>
    cache.match(e.request).then((guardada) => {
      const red = fetch(e.request).then((res) => {
        if (res && (res.ok || res.type === 'opaque')) cache.put(e.request, res.clone());
        return res;
      });
      if (guardada) {
        e.waitUntil(red.catch(() => {}));
        return guardada;
      }
      return red;
    })
  );
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const mismoOrigen = url.origin === self.location.origin;
  const sinQuery = url.origin + url.pathname;

  // El propio panel (una sola copia, sin #ancla ni ?query)
  if (req.mode === 'navigate') {
    if (sinQuery === INICIO || sinQuery === INICIO + 'index.html') e.respondWith(redPrimero(req, INICIO));
    return;
  }
  // Datos de la web
  if (sinQuery === DATOS || sinQuery === RAIZ_WEB) {
    e.respondWith(redPrimero(req, DATOS));
    return;
  }
  // Iconos y manifest del sitio
  if (mismoOrigen && sinQuery.startsWith(RAIZ_WEB) && /\.(png|webp|svg|webmanifest)$/.test(url.pathname)) {
    e.respondWith(cacheYRefresco(e));
    return;
  }
  // Datos de los screeners (otra web del mismo dominio)
  if (mismoOrigen && !sinQuery.startsWith(RAIZ_WEB)) {
    e.respondWith(redPrimero(req, sinQuery));
    return;
  }
  // Chart.js y fuentes
  if (CDN.includes(url.hostname)) e.respondWith(cacheYRefresco(e));
  // Todo lo demás (TradingView, estadísticas...) va directo a la red
});
