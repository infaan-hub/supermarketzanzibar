// Minimal service worker for Web Push device notifications.
// Registered on demand by lib/push-client.ts when a signed-in user allows
// notifications. Shows an OS/browser notification for every push and
// focuses/opens the app at the payload URL when it is clicked.

self.addEventListener("push", (event) => {
  let payload = { title: "Marketplace Zanzibar", body: "", url: "/" };
  try {
    if (event.data) {
      payload = { ...payload, ...event.data.json() };
    }
  } catch {
    // Non-JSON payload: keep defaults.
  }

  const title = payload.title || "Marketplace Zanzibar";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: payload.url || "/",
      data: { url: payload.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || "/";

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          if ("focus" in client) {
            return client
              .focus()
              .then(() => {
                if ("navigate" in client) {
                  return client.navigate(targetUrl).catch(() => undefined);
                }
                return undefined;
              })
              .catch(() => undefined);
          }
        }
        return self.clients.openWindow(targetUrl);
      }),
  );
});
