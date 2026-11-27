// Minimal service worker so phones can install Asena Music to the home screen.
// It never caches the room: everything always comes live from the host.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
