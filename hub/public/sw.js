// Tribe Hub service worker: phone and desktop alerts only (src/push.js sends them). It caches nothing and never
// handles page requests, so the hub always loads fresh through Cloudflare Access.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let msg = {};
  try { msg = event.data ? event.data.json() : {}; } catch { /* An unreadable alert still says something arrived. */ }
  // Only hub routes: an alert never opens another site.
  const url = typeof msg.url === 'string' && msg.url.startsWith('#/') ? msg.url : '#/command';
  event.waitUntil(self.registration.showNotification(String(msg.title || 'Tribe Hub').slice(0, 120), {
    body: String(msg.body || 'Something new in your bell.').slice(0, 400),
    icon: '/brand/icon-192.png',
    badge: '/brand/icon-192.png',
    data: { url }
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL('/' + (event.notification.data?.url || '#/command'), self.location.origin).href;
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const here = open.find(c => new URL(c.url).origin === self.location.origin);
    if (here) { await here.focus(); return here.navigate(target).catch(() => {}); }
    return self.clients.openWindow(target);
  })());
});
