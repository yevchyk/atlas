/*
 * Shows notes about battles while the game is closed. Nothing is cached here: the game itself always
 * comes from the server.
 */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const windows = () => self.clients.matchAll({ type: "window", includeUncontrolled: true });

self.addEventListener("push", (event) => {
  const note = event.data?.json() ?? {};
  event.waitUntil(
    (async () => {
      const open = await windows();
      // Whoever has the game before their eyes sees the news there.
      const seen = open.find((c) => c.visibilityState === "visible");
      if (seen) return seen.postMessage({ type: "note", ref: note.ref });
      return self.registration.showNotification(note.title ?? "Atlas", {
        body: note.text ?? "",
        icon: "/icon-192.png",
        lang: "uk",
        // A newer note about the same battle takes the place of the older one, and still makes a sound.
        tag: note.ref ?? "atlas",
        renotify: true,
        data: { ref: note.ref },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const ref = event.notification.data?.ref;
  event.waitUntil(
    (async () => {
      const [first] = await windows();
      if (!first) return self.clients.openWindow(ref ? `/#/battles/${ref}` : "/#/battles");
      first.postMessage({ type: "open", ref });
      return first.focus();
    })(),
  );
});
