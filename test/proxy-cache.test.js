'use strict';
/** The proxy speed cache in both engines: what it keeps, what it must never keep, and that pages still work from it. Needs Chrome or Edge. */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { startTestServer, gotoApp } = require('./helpers');
const { chrome, sleep } = require('./panic-helpers');
const assets = require('../public/sw-cache.js');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const PUBLIC = 'public, max-age=600';
const FILES = {
  '/cached.js': ['text/javascript', PUBLIC, 'window.__cached = 1;'],
  '/private.js': ['text/javascript', 'private, max-age=600', 'window.__private = 1;'],
  '/nostore.js': ['text/javascript', 'no-store', 'window.__nostore = 1;'],
  '/mod.js': ['text/javascript', PUBLIC, "import { v } from './dep.js'; window.__mod = v;"],
  '/dep.js': ['text/javascript', PUBLIC, 'export const v = 42;'],
  '/cached.css': ['text/css', PUBLIC, "#box { color: rgb(1, 2, 3); background-image: url('/bg.png'); }"],
  '/bg.png': ['image/png', PUBLIC, PNG],
  '/pic.png': ['image/png', PUBLIC, PNG],
};
const PAGE = '<!doctype html><title>cache</title><link rel="stylesheet" href="/cached.css"><script src="/cached.js"></script><script src="/private.js"></script><script src="/nostore.js"></script><script type="module" src="/mod.js"></script><div id="box">x</div><img id="pic" src="/pic.png">';

function site() {
  const hits = {};
  const server = http.createServer((q, s) => {
    const p = new URL(q.url, 'http://x').pathname;
    hits[p] = (hits[p] || 0) + 1;
    const f = FILES[p];
    if (f) { s.writeHead(200, { 'content-type': f[0], 'cache-control': f[1] }); return s.end(f[2]); }
    s.writeHead(p === '/' ? 200 : 404, { 'content-type': 'text/html', 'cache-control': 'no-store' });
    return s.end(p === '/' ? PAGE : 'nope');
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ hits, url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() })));
}

test('the caching rules', () => {
  const h = (o) => new Headers(o);
  const now = Date.now();
  assert.equal(assets.lifetime(h({ 'cache-control': 'public, max-age=60' }), now).fresh, 60000);
  for (const cc of ['no-store', 'no-cache', 'private, max-age=60', 'max-age=0']) assert.equal(assets.lifetime(h({ 'cache-control': cc }), now), null, cc);
  assert.equal(assets.lifetime(h({ 'cache-control': 'max-age=60', vary: 'Cookie' }), now), null, 'varies by login');
  assert.equal(assets.lifetime(h({ 'cache-control': 'max-age=60', vary: '*' }), now), null);
  assert.equal(assets.lifetime(h({}), now), null, 'no freshness information: do not guess');
  assert.equal(assets.lifetime(h({ 'cache-control': 'max-age=999999999' }), now).fresh, 7 * 86400000, 'kept a week at most');
  assert.equal(assets.keyFor('http://h/~/sj/a/b/x%3Ay?q=1', 'sj', 'script', 'no-cors').url, assets.keyFor('http://h/~/sj/c/d/x%3Ay?q=1', 'sj', 'script', 'no-cors').url, 'every Scramjet tab shares one copy');
  assert.equal(assets.keyFor('http://h/~/sj/a/b/x', 'sj', 'script', 'no-cors').prefix, '/~/sj/a/b/');
  assert.notEqual(assets.keyFor('http://h/service/x', 'uv', 'script', 'cors').url, assets.keyFor('http://h/service/x', 'uv', 'style', 'cors').url, 'a script and a style never share an entry');
});

for (const engine of ['ultraviolet', 'scramjet']) {
  test(`speed cache: ${engine}`, { skip: chrome ? false : 'no Chrome found', timeout: 120000 }, async (t) => {
    const puppeteer = require('puppeteer-core');
    const target = await site();
    const srv = await startTestServer({ PROXY_ALLOW_LOOPBACK: 'true', PROXY_ALLOW_PRIVATE: 'true', PROXY_CONNECTIONS_PER_IP: '200' });
    const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
    t.after(async () => { await browser.close(); await srv.stop(); target.close(); });
    const ctx = await browser.createBrowserContext();
    const openTab = async () => {
      const page = await ctx.newPage();
      page.problems = [];
      page.on('pageerror', (e) => page.problems.push(e.message));
      await gotoApp(page, srv.base, `/awprox?engine=${engine}`, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.__awproxBrowser?.ready, { polling: 40, timeout: 30000 });
      return page;
    };
    const load = async (page) => {
      await page.evaluate(() => { try { window.__awproxBrowser.active.iframe.contentWindow.__old = 1; } catch { /* no frame */ } });
      await page.evaluate((u) => window.__awproxBrowser.navigate(u), target.url);
      await page.waitForFunction(() => { try { const w = window.__awproxBrowser.active.iframe.contentWindow; const d = w.document; return !w.__old && w.__mod === 42 && d.readyState === 'complete' && d.getElementById('pic')?.complete && d.getElementById('pic').naturalWidth === 1; } catch { return false; } }, { polling: 30, timeout: 20000 });
    };
    const entries = (page) => page.evaluate(async () => (await (await import('/js/proxy/runtime.js')).runtime.assetCacheInfo()).entries);
    const settled = async (page, n) => { for (let i = 0; i < 80; i++) { if ((await entries(page)) >= n) return; await sleep(50); } throw new Error(`cache never reached ${n} entries`); };

    const page = await openTab();
    await load(page);
    await settled(page, 6);
    await sleep(150);
    const once = { ...target.hits };

    await t.test('a repeat visit does not re-download cacheable files, but always re-fetches private ones', async () => {
      await load(page);
      for (const p of ['/cached.js', '/mod.js', '/dep.js', '/cached.css', '/pic.png']) assert.equal(target.hits[p], once[p], `${p} came from the cache`);
      // Exactly the six public files are stored. (The browser may still reuse a private file from its own short-lived memory cache.)
      assert.equal(await entries(page), 6, 'private and no-store files are never kept');
      assert.ok(target.hits['/nostore.js'] > once['/nostore.js'], 'no-store files are never kept');
      assert.ok(target.hits['/'] > once['/'], 'the page itself is never kept');
    });

    await t.test('a brand-new tab reuses the files and everything still works', async () => {
      const before = { ...target.hits };
      const tab2 = await openTab();
      await load(tab2);
      for (const p of ['/cached.js', '/mod.js', '/dep.js', '/cached.css', '/pic.png']) assert.equal(target.hits[p], before[p], `${p} came from the cache`);
      const r = await tab2.evaluate(() => { const w = window.__awproxBrowser.active.iframe.contentWindow; const cs = w.getComputedStyle(w.document.getElementById('box')); return { color: cs.color, bg: cs.backgroundImage, here: w.location.pathname, cached: w.__cached }; });
      assert.equal(r.color, 'rgb(1, 2, 3)', 'the stylesheet applied');
      assert.equal(r.cached, 1, 'the script ran');
      if (engine === 'scramjet') assert.ok(r.bg.includes(r.here.split('/').slice(0, 5).join('/')), 'addresses inside the file point at this tab');
      assert.deepEqual(tab2.problems, []);
      await tab2.close();
    });

    await t.test('incognito tabs add nothing, and clearing empties it', async () => {
      await page.evaluate(async () => { const { runtime } = await import('/js/proxy/runtime.js'); await runtime.clearAssetCache(); window.__awproxBrowser.newTab({ activate: true, incognito: true }); await runtime.pauseAssetCache(); });
      assert.equal(await entries(page), 0, 'cleared');
      await load(page);
      await sleep(500);
      assert.equal(await entries(page), 0, 'nothing from an incognito tab was stored');
      assert.deepEqual(page.problems, []);
    });
  });
}
