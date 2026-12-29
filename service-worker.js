const CACHE = 'gelatos-lele-company-v86-mobile';
const ASSETS = [
  './',
  './index.html',
  './customer.html',
  './manifest.webmanifest',
  './logo-transparente-v2.png',
  './icon-logo-sistema-v68.png',
  './icon-oficial-v2.png',
  './styles-v18.css?v=59',
  './styles-v32.css?v=59',
  './styles-v51.css?v=59',
  './styles-v59.css?v=59',
  './styles-v60.css?v=60',
  './styles-v61.css?v=61',
  './styles-v67.css?v=75',
  './styles-v68.css?v=78',
  './styles-v80.css?v=84',
  './business-core.js?v=62',
  './business-date.js?v=80',
  './cloud-config.js?v=62',
  './cloud-sync.js?v=75',
  './app-v18.js?v=85',
  './customer.css?v=59',
  './customer-v31.css?v=59',
  './customer-v32.css?v=59',
  './customer-v36.css?v=59',
  './customer-v51.css?v=59',
  './customer-v53.css?v=59',
  './customer-v59.css?v=59',
  './customer-v60.css?v=60',
  './customer-v67.css?v=68',
  './customer-v68.css?v=70',
  './customer-v80.css?v=82',
  './cloud-sync.js?v=62',
  './customer-v86.css?v=86',
  './customer.js?v=86'
];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('gelatos-lele-company-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  // O catálogo e os pedidos vêm da nuvem. Nunca colocamos respostas do
  // banco no cache do navegador: assim o próximo cliente vê o estoque real.
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  // HTML sempre vem primeiro da rede. Assim quem instalou o app não fica preso
  // em uma tela/script antigo depois que a empresa publica uma correção.
  if (event.request.mode === 'navigate') {
    const fallback = url.pathname.endsWith('/customer.html') ? './customer.html' : './index.html';
    event.respondWith(fetch(event.request).then(response => {
      const copy = response.clone();
      if (response.ok) caches.open(CACHE).then(cache => cache.put(event.request, copy)).catch(() => {});
      return response;
    }).catch(() => caches.match(fallback)));
    return;
  }
  // Arquivos versionados precisam respeitar a versão. Assim a próxima versão
  // do app não recebe um JavaScript antigo apenas porque tem o mesmo nome.
  // Para arquivos sem versão, a cópia pré-armazenada continua disponível offline.
  const matchOptions = url.searchParams.has('v') ? undefined : { ignoreSearch: true };
  event.respondWith(caches.match(event.request, matchOptions).then(cached => cached || fetch(event.request).then(response => {
    const copy = response.clone();
    if (response.ok) caches.open(CACHE).then(cache => cache.put(event.request, copy)).catch(() => {});
    return response;
  }).catch(() => caches.match(event.request, matchOptions))));
});
self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch (_) { payload = { body: event.data?.text?.() || '' }; }
  const receipt = payload.receiptUrl ? fetch(String(payload.receiptUrl), { method: 'POST', body: '{}' }).catch(() => undefined) : Promise.resolve();
  event.waitUntil(Promise.all([self.registration.showNotification(payload.title || 'Novo pedido no Gelatos Lele', {
    body: payload.body || 'Abra o app para conferir o pedido.', icon: './icon-logo-sistema-v68.png', badge: './icon-logo-sistema-v68.png',
    tag: payload.tag || 'gelatos-pedido', renotify: true, vibrate: [120, 70, 120], data: { url: String(payload.url || './?abrir=pedidos') }
  }), receipt]));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || './?abrir=pedidos', self.location.origin).href;
  event.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(windows => {
    const existing = windows.find(client => client.url.startsWith(self.location.origin));
    if (existing) return existing.focus().then(() => existing.navigate(target));
    return clients.openWindow(target);
  }));
});
