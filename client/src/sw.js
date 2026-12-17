// src/sw.js
import { precacheAndRoute } from 'workbox-precaching';
import { notificationUrl } from './utils/notificationLinks';

// Force the waiting service worker to become the active service worker
self.skipWaiting();

// Tell the new active service worker to take control of the page immediately
self.addEventListener('activate', function(event) {
  event.waitUntil(clients.claim());
});

// 1. OFFLINE CACHING (The Robot)
// Vite will automatically inject all your offline files into this variable during the build.
precacheAndRoute(self.__WB_MANIFEST);

// -----------------------------------------
// 2. PUSH NOTIFICATIONS (The Mailman)
// -----------------------------------------
self.addEventListener('push', function(event) {
  let data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch (e) {
      console.error("Push data was not JSON. Falling back to text.");
      data = { title: "CuTe Learning", body: event.data.text(), link: "/" };
    }
  }

  const options = {
    body: data.body || 'You have a new message!',
    icon: "https://res.cloudinary.com/da6jhcsmm/image/upload/v1773202841/CuTe_Logo_dlmvw9.png",
    badge: "https://res.cloudinary.com/da6jhcsmm/image/upload/v1774941782/badge_t5uyws.png",
    vibrate: [100, 50, 100],
    data: { url: data.link || '/', notifId: data.notifId || null }
  };

  event.waitUntil(self.registration.showNotification(data.title || 'Alert', options));
});

self.addEventListener('notificationclick', function(event) {
  event.notification.close();

  // Same rules as the in-app bell (src/utils/notificationLinks.ts)
  const rawLink = event.notification.data?.url || '/';
  const notifId = event.notification.data?.notifId || null;

  event.waitUntil(
    // includeUncontrolled: true ensures we find the tab even if it just refreshed
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function(clientList) {
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          // The app is open: let it open the link itself, exactly like a click on the bell
          // (no page reload; the chat bubble opens in place)
          client.postMessage({ type: 'open-notification', link: rawLink, notifId });
          return client.focus();
        }
      }

      // The app is closed: open it on the right page
      if (clients.openWindow) {
        const target = notificationUrl(rawLink);
        let url = /^https?:\/\//i.test(target) ? target : self.location.origin + target;
        if (notifId && url.startsWith(self.location.origin)) {
          url += (url.includes('?') ? '&' : '?') + 'notif=' + encodeURIComponent(notifId);
        }
        return clients.openWindow(url);
      }
    })
  );
});
