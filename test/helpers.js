'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../server/app');

// Browser tests launch Chrome with --force-prefers-reduced-motion, so the computer's own animation setting (Windows
// "Show animations") cannot change what they see, such as boot screens or windows still springing open. animations.test.js turns motion on itself.

/**
 * Boots an isolated server (temp database, fast password hashing, random port).
 * TEST_DATABASE_URL=postgres://... or mysql://... runs any test on that database server instead of SQLite: a new, empty
 * database for every test server (npm run test:databases does it for all server tests).
 */
async function startTestServer(env = {}, overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awx-test-'));
  const other = process.env.TEST_DATABASE_URL && !('DATABASE_URL' in env) ? await require('./db-servers').freshDatabase(process.env.TEST_DATABASE_URL) : null;
  const app = await createApp({
    ...overrides,
    env: {
      PORT: '0',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'silent',
      DATA_DIR: dir,
      SQLITE_PATH: path.join(dir, 'test.db'),
      ...(other && { DATABASE_URL: other.url }),
      SCRYPT_N: '1024',
      RATE_LIMIT_SCALE: '1000',
      STATIC_PRECOMPRESS: 'false', // test/static-speed.test.js turns it on
      ASSET_VERSIONS: 'false', // tests import modules by their plain address; test/assets.test.js turns versions on
      ...env,
    },
  });
  const { port } = await app.start();
  const base = `http://127.0.0.1:${port}`;
  return {
    app,
    base,
    port,
    dir,
    async stop() {
      await app.stop();
      await other?.drop();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Minimal cookie-jar HTTP client. */
function client(base) {
  const jar = new Map();
  const request = async (p, { method = 'GET', body, headers = {}, raw } = {}) => {
    const h = { origin: base, ...headers };
    if (body !== undefined && !raw) h['content-type'] = 'application/json';
    if (jar.size) h.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(base + p, { method, headers: h, body: raw ? body : body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
    for (const line of res.headers.getSetCookie?.() || []) {
      const [pair, ...attrs] = line.split(';');
      const i = pair.indexOf('=');
      const name = pair.slice(0, i).trim();
      const value = pair.slice(i + 1).trim();
      const expired = attrs.some((a) => /^\s*expires=/i.test(a) && new Date(a.split('=')[1]).getTime() < Date.now()) || attrs.some((a) => /^\s*max-age=0/i.test(a));
      if (expired || !value) jar.delete(name);
      else jar.set(name, value);
    }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: res.status, json, text, headers: res.headers };
  };
  request.jar = jar;
  request.get = (p, o) => request(p, { ...o, method: 'GET' });
  request.post = (p, body, o) => request(p, { ...o, method: 'POST', body });
  request.put = (p, body, o) => request(p, { ...o, method: 'PUT', body });
  request.patch = (p, body, o) => request(p, { ...o, method: 'PATCH', body });
  request.del = (p, o) => request(p, { ...o, method: 'DELETE' });
  return request;
}

const APP_PATH = /^\/(?:os|awprox|cloud|home|ai|updates|admin)\/?(?:[?#]|$)/;

/**
 * page.goto for an app address. Only XDS Global ("/") can be visited: the apps run inside it (server/views.js). So an
 * app address opens "/" with the tab marked the way the entry phrase marks it, and the app comes up as after a reload.
 * Each call marks one load only; later reloads behave as they would for a person.
 */
let seed = 0;
async function gotoApp(page, base, path, options = { waitUntil: 'networkidle2' }) {
  if (!APP_PATH.test(path)) return page.goto(`${base}${path}`, options);
  const n = ++seed;
  await page.evaluateOnNewDocument((p, k) => {
    try {
      if (window.top !== window || location.pathname !== '/' || Number(sessionStorage.getItem('awx.test.seed') || 0) >= k) return;
      sessionStorage.setItem('awx.test.seed', String(k));
      sessionStorage.setItem('awx.view', p);
      sessionStorage.setItem('awx.view.go', '1'); // as go() does: a plain visit to "/" would not bring an app back
    } catch { /* another site */ }
  }, path, n);
  return page.goto(`${base}/`, options);
}

// What a browser sends when an AWprox OS window (a frame on this site) loads an app address: the only direct way in.
const FRAMED = { 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'navigate' };

/**
 * How clearly an element's text stands out (WCAG contrast; 4.5 reads well) from its own background over `grounds`, the lowest color
 * first. It runs in the page: `await page.evaluate(\`window.contrastOf = ${contrastOf}\`)`.
 */
function contrastOf(el, ...grounds) {
  const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const light = (...colors) => {
    for (const c of colors) { pen.fillStyle = c; pen.fillRect(0, 0, 1, 1); }
    const [r, g, b] = [...pen.getImageData(0, 0, 1, 1).data].map((v) => (v <= 10 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
  };
  el.style.transition = 'none';
  const under = [...grounds, getComputedStyle(el).backgroundColor];
  const [a, b] = [light(...under), light(...under, getComputedStyle(el).color)];
  return Math.max(a, b) / Math.min(a, b);
}

module.exports = { startTestServer, client, gotoApp, FRAMED, contrastOf };
