'use strict';
/** BareMux: loading pages through the shared connection, header fidelity, a second tab reusing it, the profile control, and the
 *  Ultraviolet cold-start hang. Uses a local site as the destination. Needs Chrome or Edge. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, gotoApp } = require('./helpers');
const { createTarget } = require('../scripts/bench/target');
const { chrome, sleep } = require('./panic-helpers');

test('BareMux and proxy startup', { skip: chrome ? false : 'no Chrome found', timeout: 280000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const target = await createTarget();
  const srv = await startTestServer({ PROXY_ALLOW_LOOPBACK: 'true', PROXY_ALLOW_PRIVATE: 'true', PROXY_CONNECTIONS_PER_IP: '200' });
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  t.after(async () => { await browser.close(); await srv.stop(); target.close(); });
  let version = 0;
  const open = async (ctx, engine, prefs = {}) => {
    const v = ++version;
    const page = await ctx.newPage();
    page.problems = [];
    page.on('pageerror', (e) => page.problems.push(e.message));
    await page.evaluateOnNewDocument((p) => { if (!localStorage.getItem('awx.prefs.v1')) localStorage.setItem('awx.prefs.v1', JSON.stringify(p)); }, prefs);
    await gotoApp(page, srv.base, `/awprox?url=${encodeURIComponent(`http://127.0.0.1:${target.port}/?v=${v}`)}&engine=${engine}`, { waitUntil: 'domcontentloaded' });
    for (let i = 0; i < 400; i++) { if (target.beacons.some((b) => b.v === String(v))) return page; await sleep(50); }
    throw new Error(`the page never finished loading (${engine})`);
  };
  const proxied = (page) => page.frames().find((f) => f.url().includes('/~/sj/') || f.url().includes('/service/'));

  await t.test('Ultraviolet starts reliably from cold (no lost first request)', async () => {
    for (let i = 0; i < 6; i++) { const ctx = await browser.createBrowserContext(); const page = await open(ctx, 'ultraviolet'); await page.close(); await ctx.close(); }
  });

  await t.test('Scramjet over the shared BareMux connection loads pages and keeps cookies and headers intact', async () => {
    for (const connection of ['direct', 'baremux']) {
      const ctx = await browser.createBrowserContext();
      const page = await open(ctx, 'scramjet', { 'proxy.connection': connection });
      // Scramjet files a new cookie in the background, so a request sent in the same instant can miss it. Give it a moment.
      const sent = await proxied(page).evaluate(async () => {
        document.cookie = 'sid=abc123; path=/';
        for (let i = 0; ; i++) {
          const seen = await (await fetch('/headers', { headers: { 'x-awx-test': 'yes' } })).json();
          if (String(seen.cookie || '').includes('sid=abc123') || i >= 40) return seen;
          await new Promise((ok) => setTimeout(ok, 50));
        }
      });
      assert.equal(sent['x-awx-test'], 'yes', `${connection}: custom header arrived`);
      assert.match(String(sent.cookie || ''), /sid=abc123/, `${connection}: cookie arrived`);
      const key = await page.evaluate(() => localStorage.getItem('awx.mux.key'));
      if (connection === 'baremux') assert.match(key || '', /^3[|]wisp[|]epoxy[|]ws:/, 'the shared worker was pointed at the server');
      assert.deepEqual(page.problems, [], connection);
      await ctx.close();
    }
  });

  await t.test('a second tab finds the shared connection already set up', async () => {
    const ctx = await browser.createBrowserContext();
    const first = await open(ctx, 'scramjet', { 'proxy.connection': 'baremux' });
    const second = await open(ctx, 'scramjet', { 'proxy.connection': 'baremux' });
    const reused = await second.evaluate(async () => { const { runtime } = await import('/js/proxy/runtime.js'); const key = localStorage.getItem('awx.mux.key'); return { already: await runtime.muxAlreadySet(key), name: await runtime.bareMux.getTransport() }; });
    assert.equal(reused.already, true);
    assert.ok(reused.name, 'the worker still has its transport');
    assert.deepEqual([first.problems, second.problems], [[], []]);
    await ctx.close();
  });

  await t.test('each server can choose Direct or BareMux in the connection panel', async () => {
    const ctx = await browser.createBrowserContext();
    const page = await open(ctx, 'scramjet');
    const id = await page.evaluate(async () => {
      const { profiles } = await import('/js/proxy/profiles.js');
      const p = profiles.add({ name: 'Test server', kind: 'wisp', url: 'ws://127.0.0.1:9/wisp/', transport: 'epoxy', mux: 'baremux' });
      window.__awproxBrowser.toggleConnect();
      return p.id;
    });
    await page.waitForSelector('.cp-conn select');
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('.cp-row')].some((r) => /Test server/.test(r.textContent) && [...r.querySelectorAll('.chip')].some((c) => c.textContent === 'BareMux'))), true, 'the BareMux chip shows');
    assert.equal(await page.evaluate(async (i) => (await import('/js/proxy/profiles.js')).profiles.get(i).mux, id), true);
    await page.evaluate(async (i) => { (await import('/js/proxy/profiles.js')).profiles.update(i, { mux: 'direct' }); }, id);
    assert.equal(await page.evaluate(async (i) => (await import('/js/proxy/profiles.js')).profiles.get(i).mux, id), false);
    await page.evaluate(async (i) => { (await import('/js/proxy/profiles.js')).profiles.update(i, { mux: 'default' }); }, id);
    assert.equal(await page.evaluate(async (i) => 'mux' in (await import('/js/proxy/profiles.js')).profiles.get(i), id), false, 'default follows Settings');
    await ctx.close();
  });
});
