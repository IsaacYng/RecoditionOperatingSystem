// Installable app + notifications. Network first, so a new upload shows at once; the copy is used only when offline.
const CACHE = "rms-shell-1";
const keep = (url) => url.startsWith(self.registration.scope) || url.startsWith("https://www.gstatic.com/firebasejs/");
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(clients.claim()));
self.addEventListener("fetch", (e) => {
  const r = e.request;
  if (r.method !== "GET" || !keep(r.url)) return;
  e.respondWith(fetch(r).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(r, copy)); }
    return res;
  }).catch(async () => (await caches.match(r)) || Response.error()));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: "window" }).then((list) => (list[0] ? list[0].focus() : clients.openWindow("./"))));
});
