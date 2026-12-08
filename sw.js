// Service worker: guarda la app en el móvil para que abra sin conexión.
// Cambia VERSION en cada publicación para que el móvil descargue lo nuevo.
const VERSION = 'baku-v0.9.21';
const FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'fonts/UncutSans-Variable.woff2',
  'js/app.js',
  'js/db.js',
  'js/plan.js',
  'js/ui.js',
  'js/cierre.js',
  'js/store.js',
  'js/seed.js',
  'js/fibra.js',
  'js/sugerencias.js',
  'js/suplementos.js',
  'js/caminar.js',
  'js/caminar-leer.js',
  'js/desglose.js',
  'js/saturadas.js',
  'js/dia.js',
  'js/theme.js',
  'js/fill.js',
  'js/diet.js',
  'js/comedor.js',
  'js/coccion.js',
  'js/recetario.js',
  'js/exportar.js',
  'js/sync.js',
  'js/tips.js',
  'js/avisos.js',
  'js/screens/avisos.js',
  'js/screens/privacidad.js',
  'js/vendor/supabase.js',
  'js/screens/cuenta.js',
  'js/screens/onboarding.js',
  'js/screens/hoy.js',
  'js/screens/progreso.js',
  'js/screens/menus.js',
  'js/screens/compra.js',
  'js/screens/recetas.js',
  'js/screens/despensa.js',
  'js/screens/comparar.js',
  'js/screens/perfil.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Primero la red (para ver siempre lo último). Si no contesta en 3 s (sin conexión o bloqueos de
// IPs de Cloudflare en días de partido), la copia guardada; la red sigue de fondo y la actualiza.
// El lector de capturas (js/vendor/tesseract, ~6 MB) no se guarda al instalar: se guarda la primera vez que se usa.
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/')) return;
  const net = fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
    return res;
  });
  const cached = () => caches.match(e.request).then((r) => r || (e.request.mode === 'navigate' ? caches.match('index.html') : undefined));
  e.waitUntil(net.catch(() => {}));
  e.respondWith(new Promise((resolve) => {
    let done = false;
    const give = (r) => { if (!done && r) { done = true; resolve(r); } };
    const timer = setTimeout(() => cached().then(give), 3000);
    net.then((r) => { clearTimeout(timer); give(r); })
      .catch(() => { clearTimeout(timer); cached().then((r) => { give(r); if (!done) { done = true; resolve(Response.error()); } }); });
  }));
});

// ---------- Recordatorios ----------
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data && e.data.text() }; }
  const tipo = d.tipo || 'aviso';
  e.waitUntil(self.registration.showNotification(d.title || 'Baku', {
    body: d.body || '',
    icon: 'icons/icon-192.png',
    badge: 'icons/badge-96.png',
    tag: 'baku-' + tipo,
    data: { url: d.url || '#/hoy', tipo },
    actions: tipo === 'prueba' ? [] : [{ action: 'silenciar', title: 'No me avises de esto' }],
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { url, tipo } = e.notification.data || {};
  const silencio = { pesofoto: 'peso', peso: 'peso', foto: 'foto', semana: 'semana', comidas: 'comidas', volver: 'volver' }[tipo];
  const hash = e.action === 'silenciar' && silencio ? '#/avisos?silenciar=' + (tipo === 'pesofoto' ? 'peso,foto' : silencio) : (url || '#/hoy');
  const target = new URL('./' + hash, self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const c = list.find((w) => w.url.startsWith(self.registration.scope));
    if (c) return c.focus().then((w) => (w || c).navigate(target)).catch(() => self.clients.openWindow(target));
    return self.clients.openWindow(target);
  }));
});
