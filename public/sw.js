/* AWprox X service worker.
 * Routes Scramjet and Ultraviolet proxied requests. Every other request passes through untouched,
 * so the landing page, OS, cloud hub and APIs never depend on this worker.
 * It also notices file downloads (Content-Disposition: attachment) and tells open pages so the
 * Downloads list can show them. The browser itself still performs and manages the download.
 * Requests from proxied pages to known ad and tracking hosts are answered here at once (public/sw-block.js). */
importScripts('/sw-config.js'); // the engine versions, so a new engine never reuses files rewritten by the old one
importScripts('/sw-cache.js'); // defines AwxAssets
importScripts('/sw-block.js'); // defines AwxBlock
importScripts('/controller/controller.sw.js'); // defines $scramjetController
importScripts('/uv/uv.bundle.js');
importScripts('/uv/uv.config.js');
importScripts('/uv/uv.sw.js'); // defines UVServiceWorker

const uv = new UVServiceWorker();
let downloadChannel = null;

function realUrl(request, kind) {
  try {
    if (kind === 'uv') return __uv$config.decodeUrl(new URL(request.url).pathname.slice(__uv$config.prefix.length));
    // Scramjet: /~/sj/<controller>/<frame>/<encoded url>
    const parts = new URL(request.url).pathname.split('/');
    return decodeURIComponent(parts.slice(5).join('/'));
  } catch {
    return request.url;
  }
}

function announceDownload(request, response, kind) {
  try {
    const disposition = response.headers.get('content-disposition') || '';
    if (!/^\s*attachment/i.test(disposition)) return;
    const match = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
    const url = realUrl(request, kind);
    let name = match ? decodeURIComponent(match[1]) : '';
    if (!name) {
      try { name = decodeURIComponent(new URL(url).pathname.split('/').pop() || 'download'); } catch { name = 'download'; }
    }
    const size = Number(response.headers.get('content-length')) || 0;
    downloadChannel = downloadChannel || new BroadcastChannel('awx-downloads');
    downloadChannel.postMessage({ type: 'download', item: { url, name, size, mime: response.headers.get('content-type') || '', via: kind === 'uv' ? 'Ultraviolet' : 'Scramjet' } });
  } catch { /* never let bookkeeping break a request */ }
}

async function handle(request, run, kind) {
  const response = await run();
  if (request.mode === 'navigate' || request.destination === 'document' || request.destination === 'iframe') announceDownload(request, response, kind);
  return response;
}

self.addEventListener('fetch', (event) => {
  const kind = $scramjetController.shouldRoute(event) ? 'sj' : uv.route(event) ? 'uv' : '';
  if (!kind) return;
  const run = kind === 'sj' ? () => $scramjetController.route(event) : () => uv.fetch(event);
  const proxied = () => AwxAssets.serve(event, kind, () => handle(event.request, run, kind));
  // Only listed hosts wait for the on/off switch; everything else goes straight to the engine.
  if (!AwxBlock.blockedUrl(realUrl(event.request, kind))) event.respondWith(proxied());
  else event.respondWith(AwxBlock.enabled().then((on) => (on ? AwxBlock.answer(event.request) : proxied())));
});

self.addEventListener('activate', (event) => event.waitUntil(AwxAssets.cleanOld()));

// Only proxied addresses need this worker: Scramjet routes by '/~/sj/' and Ultraviolet by '/service/', nothing else.
// Where the browser supports it (Chrome 123+ static routing), every other request (the app's own pages, scripts, API
// calls, and all Rammerhead traffic) goes straight to the network without waking or queueing behind this worker.
// Browsers without it keep today's behaviour: the fetch handler simply lets those requests through.
self.addEventListener('install', (event) => {
  try {
    if (typeof event.addRoutes !== 'function') return;
    event.waitUntil(event.addRoutes({ condition: { not: { or: [{ urlPattern: '/~/sj/*' }, { urlPattern: '/service/*' }] } }, source: 'network' }).catch(() => {}));
  } catch { /* an older router without "not" or "or": nothing changes */ }
});
