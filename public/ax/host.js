/* AWprox engine: the script of /ax/host, a page AWprox keeps hidden in its own pages. It lives where websites do (at their own
 * address, with PROXY_SUBDOMAIN) and does there what AWprox's page cannot do from its address: start the engine's workers, set
 * the ad blocking switches they read (public/sw-block.js), sign in for Tor and I2P (server/awx-pass.js), and clear what sites
 * kept in this browser. AWprox asks by message (public/js/proxy/runtime.js) and gets an answer to each. */
const FLAGS = 'awx-assets-control';
const SITES = /^https?:\/\/[^|]*\|/; // how public/ax/site.js names what a site keeps
const workers = {};

/** Registers the worker for one kind of address ("ax", "axt", "axi") and waits until it runs. */
async function start(route) {
  const scope = `/${route}/`;
  workers[route] ||= navigator.serviceWorker.register(`${scope}sw.js`, { scope, updateViaCache: 'none' });
  let reg;
  try { reg = await workers[route]; } catch (err) { delete workers[route]; throw err; }
  const worker = reg.active || reg.waiting || reg.installing;
  if (!worker) throw new Error('The service worker did not install.');
  if (worker.state === 'activated') return;
  await new Promise((resolve, reject) => {
    const check = () => {
      if (worker.state === 'activated') resolve();
      else if (worker.state === 'redundant') { if (reg.active) resolve(); else reject(new Error('The service worker was replaced before it started.')); }
    };
    worker.addEventListener('statechange', check);
    check();
  });
}

const jobs = {
  async worker({ route }) {
    if (!window.isSecureContext) throw new Error('The proxy needs a secure page (https:// or http://localhost). Open AWprox over https.');
    if (!('serviceWorker' in navigator)) throw new Error('This browser does not support service workers, which the proxy needs.');
    await start(route);
  },
  /** `off`: ad blocking is switched off; `pause`: it rests until then. Only what is given changes. */
  async block({ off, pause }) {
    const c = await caches.open(FLAGS);
    const put = (key, value) => (value ? c.put(`/__awx_block/${key}`, new Response(String(value))) : c.delete(`/__awx_block/${key}`));
    if (off !== undefined) await put('off', off ? 1 : 0);
    if (pause !== undefined) await put('pause', pause);
  },
  async enter({ ticket }) {
    const r = await fetch('/ax/enter', { method: 'POST', body: ticket });
    if (!r.ok) throw new Error('The sign-in for the proxy did not work. Reload AWprox and try again.');
  },
  /** `clear`: once AWprox closes, do then what that moment allows; clear() does the rest when it opens again. */
  async leave({ clear }) { leaving = clear; },
  async clear() {
    // The engine keeps sites' cookies under engine paths, some out of scripts' reach: a new generation leaves them all behind at once
    // (public/ax/cookies.js).
    document.cookie = `awx_axg=${Date.now().toString(36)}; path=/; max-age=31536000; SameSite=Lax`;
    for (const s of [localStorage, sessionStorage]) for (const k of Object.keys(s)) if (SITES.test(k)) s.removeItem(k);
    for (const { name } of (await indexedDB.databases?.()) || []) if (SITES.test(name)) indexedDB.deleteDatabase(name);
    for (const name of await caches.keys()) if (SITES.test(name)) await caches.delete(name);
    const files = await navigator.storage?.getDirectory?.().catch(() => null);
    if (files?.keys) for await (const name of files.keys()) if (/^aHR0c/.test(name)) await files.removeEntry(name, { recursive: true }).catch(() => {}); // base64 of "http..."
  },
};

let app = ''; // AWprox's own address, once it has asked for something
let leaving = false;
addEventListener('pagehide', () => { if (leaving) jobs.clear(); });
addEventListener('message', async (e) => {
  if (e.source !== parent || e.data?.awx !== 'host' || !Object.hasOwn(jobs, e.data.do)) return;
  app = e.origin;
  let error = '';
  try { await jobs[e.data.do](e.data); } catch (err) { error = err.message || String(err); }
  parent.postMessage({ awx: 'host', id: e.data.id, error }, e.origin);
});
navigator.serviceWorker?.addEventListener('message', (e) => { if (app && e.data?.awx === 'download') parent.postMessage(e.data, app); }); // from public/ax/sw.js
parent.postMessage({ awx: 'host', id: 0, error: '' }, '*'); // ready
