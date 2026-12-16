/* The service worker the removed Scramjet and Ultraviolet engines used (scope "/"). A browser that still has it gets this
 * version on its next update check: it deletes the speed cache that worker kept, then removes itself. The AWprox engine
 * has its own workers (public/ax/sw.js). */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('awx-assets-') && name !== 'awx-assets-control') await caches.delete(name);
  await self.registration.unregister();
})()));
