/* Vymera Web — service worker for Web Push notifications. */

self.addEventListener('install', (e) => {
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(self.clients.claim());
});

self.addEventListener('push', (e) => {
  let payload = {};
  try {
    payload = e.data ? e.data.json() : {};
  } catch (err) {
    payload = { body: e.data ? e.data.text() : '' };
  }
  const title = payload.title || 'Vymera';
  const options = {
    body: payload.body || 'New message',
    icon: payload.icon || 'https://api.vymera.app/og-share.png',
    badge: payload.badge || 'https://api.vymera.app/favicon.ico',
    tag: payload.tag || 'vymera',
    renotify: true,
    data: payload.data || {},
  };
  e.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = e.notification.data?.url || '/web/';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) {
          client.navigate(target).catch(() => {});
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
