self.addEventListener('push', (event) => {
  if (!event.data) return;

  let data = { title: 'UrbanKisan AI', body: 'New farming alert', url: '/notifications' };
  try {
    data = Object.assign(data, event.data.json());
  } catch {
    data.body = event.data.text();
  }

  event.waitUntil(
    self.registration.showNotification(data.title || 'UrbanKisan AI', {
      body: data.body || '',
      data: { url: data.url || '/notifications' },
      tag: 'urbankisan-alert',
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/notifications';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.navigate(targetUrl);
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
