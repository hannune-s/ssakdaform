// Ssakdaform Service Worker (v5 - Isolated customer sale push & owner order push)

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('push', (event) => {
  let payload = {
    kind: 'customer_sale',
    title: '🔥 단골 깜짝 특가 알림!',
    body: '새로운 실시간 특가가 도착했습니다. 지금 바로 확인해보세요!',
    url: '/',
    adminTab: '',
    timestamp: Date.now(),
  };

  if (event.data) {
    try {
      payload = { ...payload, ...event.data.json() };
    } catch {
      payload.body = event.data.text();
    }
  }

  const isOwnerOrder = payload.kind === 'owner_order';

  // 매 전송마다 고유 tag를 부여하여 안드로이드/iOS/PC가 기존 알림 갱신이 아닌 '새 상단 헤드업 배너'로 무조건 띄우도록 처리
  const uniqueTag =
    (isOwnerOrder ? 'ssakdaform-owner-order-' : 'ssakdaform-sale-') +
    (payload.timestamp || Date.now());

  const options = {
    body: payload.body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: uniqueTag,
    renotify: true,
    requireInteraction: true,
    silent: false,
    timestamp: payload.timestamp || Date.now(),
    vibrate: [400, 120, 400, 120, 500],
    actions: isOwnerOrder
      ? [
          {
            action: 'open_admin',
            title: '접수 내역 확인',
          },
        ]
      : [
          {
            action: 'open_sale',
            title: '특가 바로 보기',
          },
        ],
    data: {
      kind: isOwnerOrder ? 'owner_order' : 'customer_sale',
      url: payload.url || '/',
      adminTab: payload.adminTab || '',
      storeId: payload.storeId,
      timestamp: payload.timestamp || Date.now(),
    },
  };

  event.waitUntil(
    Promise.all([
      self.registration.showNotification(payload.title, options),
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
        clientList.forEach((client) => {
          client.postMessage({
            type: isOwnerOrder ? 'SSAKDAFORM_OWNER_ORDER_PUSH' : 'SSAKDAFORM_SALE_PUSH',
            payload,
          });
        });
      }),
    ])
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const notifData = event.notification.data || {};
  const isOwnerOrder = notifData.kind === 'owner_order';
  const rawTarget = notifData.url || '/';

  if (isOwnerOrder) {
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
        for (const client of clientList) {
          try {
            const parsed = new URL(client.url);
            if (parsed.pathname === '/' && 'focus' in client) {
              client.postMessage({
                type: 'SSAKDAFORM_OPEN_ADMIN_TAB',
                tab: notifData.adminTab || 'custom',
              });
              return client.focus();
            }
          } catch {}
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(rawTarget);
        }
      })
    );
    return;
  }

  const sep = rawTarget.includes('?') ? '&' : '?';
  const targetUrl = rawTarget.includes('src=') ? rawTarget : rawTarget + sep + 'src=push';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.includes(rawTarget.split('?')[0]) && 'focus' in client) {
          client.postMessage({ type: 'SSAKDAFORM_OPEN_SALE_MODAL' });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
