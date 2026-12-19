'use strict';
/**
 * One page for everything (server/views.js, public/js/core/views.js):
 *  - every app address is public/index.html filled in with that app's view; the template is never served on its own
 *  - the XDS Global entry phrase opens AWprox OS in the same page: the address and history stay on the XDS address
 *  - the proxy works inside that OS, other apps open in place, a reload comes back, and the panic key ends it
 *  - AWprox OS has no address of its own: /os leads to the landing page, and OS buttons elsewhere open it there
 * Needs Chrome or Edge for the browser part.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { startTestServer, client, FRAMED, gotoApp } = require('./helpers');
const { chrome, sleep, chord } = require('./panic-helpers');
const { VIEWS, viewFor, renderView } = require('../server/views');

const PUBLIC = path.join(__dirname, '..', 'public');

test('every app address is index.html filled in with its view', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.stop());
  const c = client(srv.base);
  assert.deepEqual(fs.readdirSync(PUBLIC).filter((f) => f.endsWith('.html')), ['index.html'], 'the only page file');
  assert.ok(!fs.existsSync(path.join(PUBLIC, 'app')), 'no per-app page files');
  const paths = { xds: '/', awprox: '/awprox', cloud: '/cloud/', home: '/home', ai: '/ai', updates: '/updates', admin: '/admin' };
  assert.equal(viewFor('/os'), null, 'the OS has no address of its own');
  for (const view of VIEWS) {
    // A view opened in place is asked for at "/" with a header (the only way to get the OS); the other apps also load
    // at their addresses as AWprox OS windows (frames on this site), never as a page of their own.
    const r = view.id === 'os' ? await c.get('/', { headers: { 'x-awx-view': 'os' } }) : await c.get(paths[view.id], { headers: view.id === 'xds' ? {} : FRAMED });
    if (view.id !== 'os') assert.equal(viewFor(paths[view.id])?.id, view.id);
    assert.equal(r.status, 200, view.id);
    assert.match(r.text, new RegExp(`<html lang="en" data-view="${view.id}"`));
    assert.ok(r.text.includes(`<title>${view.title.replace(/&/g, '&#38;')}</title>`), `${view.id} title`);
    assert.ok(r.text.includes(`<script type="module" src="${view.entry}" data-page-entry></script>`), `${view.id} starts its own app (marked as its own)`);
    assert.ok(r.text.includes(`<script src="${view.preboot}" data-page-preboot></script>`), `${view.id} theme script (marked as its own)`);
    for (const css of view.styles) assert.ok(r.text.includes(`<link rel="stylesheet" href="${css}">`), `${view.id} ${css}`);
    assert.ok(!r.text.includes('<!--view:'), 'every placeholder filled in');
  }
  const raw = await c.get('/index.html');
  assert.equal(raw.status, 301);
  assert.equal(raw.headers.get('location'), '/');
  assert.equal((await c.get('/app/os.html')).status, 404);
  assert.throws(() => renderView('<html><body></body></html>', VIEWS[0]), /missing/);
});

test('the entry phrase runs AWprox OS in the same page as XDS Global', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const site = http.createServer((_q, s) => { s.writeHead(200, { 'content-type': 'text/html' }); s.end('<!doctype html><title>Target</title><p>hello from the target site</p>'); });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const srv = await startTestServer({ PROXY_ALLOW_LOOPBACK: 'true', PROXY_ALLOW_PRIVATE: 'true', PROXY_CONNECTIONS_PER_IP: '200' });
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); site.close(); });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.evaluateOnNewDocument((base) => {
    localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'Sam', avatarColor: 10, mode: 'guest', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: 1 }));
    localStorage.setItem('awx.os.welcomed', 'true');
    localStorage.setItem('awx.prefs.v1', JSON.stringify({ 'startup.boot': false, 'appearance.animations': false, 'panic.config': { on: true, combo: 'Alt+Shift+KeyX', action: 'leave', url: `${base}/`, silence: true } }));
  }, srv.base);
  const view = () => page.evaluate(() => ({ path: location.pathname, view: document.documentElement.dataset.view }));

  await page.goto(`${srv.base}/`, { waitUntil: 'networkidle2' });
  const historyBefore = await page.evaluate(() => history.length);

  await t.test('the phrase opens the OS here: same address, no new history entry, nothing left of XDS', async () => {
    await page.waitForSelector('.hero input[name="first-name"]', { timeout: 15000 });
    await page.type('.hero input[name="first-name"]', 'XaineS', { delay: 10 });
    await page.waitForFunction(() => window.__os?.desktop, { timeout: 20000 });
    assert.deepEqual(await view(), { path: '/', view: 'os' });
    const s = await page.evaluate(() => ({
      history: history.length,
      title: document.title,
      xds: Boolean(document.getElementById('xds-app') || document.querySelector('link[href*="xds-"]')),
      os: Boolean(document.querySelector('link[href*="os-desktop.css"]')),
      theme: document.documentElement.dataset.theme,
    }));
    assert.equal(s.history, historyBefore, 'the history only ever shows the XDS address');
    assert.equal(s.title, 'Awprox X - OS');
    assert.equal(s.xds, false, 'XDS Global\'s page and styles are gone');
    assert.equal(s.os, true);
    assert.equal(s.theme, 'dark');
  });

  await t.test('the proxy works inside it', async () => {
    await page.evaluate((u) => window.__os.desktop.launch('browser', { url: u }), `http://127.0.0.1:${site.address().port}/`);
    let text = '';
    for (let i = 0; i < 150 && !text.includes('hello from the target'); i++) {
      // A proxied page names its site (public/ax/rt.js); inside a frame its address shows the site's own path, not /ax/.
      for (const f of page.frames()) text = await f.evaluate((t) => (typeof window.__awxEngine === 'string' ? document.body?.innerText || '' : t), text).catch(() => text);
      if (!text.includes('hello from the target')) await sleep(200);
    }
    assert.match(text, /hello from the target site/);
    await page.evaluate(() => { const { wm } = window.__os.desktop; for (const w of wm.byApp('browser')) wm.close(w.id); });
    await page.waitForFunction(() => window.__os.desktop.wm.byApp('browser').length === 0);
    assert.deepEqual(await view(), { path: '/', view: 'os' });
  });

  await t.test('a reload comes back to the OS, still at the XDS address', async () => {
    await page.reload({ waitUntil: 'networkidle2' });
    await page.waitForFunction(() => window.__os?.desktop, { timeout: 20000 });
    assert.deepEqual(await view(), { path: '/', view: 'os' });
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).visibility), 'visible');
  });

  await t.test('other apps open in place, and links back to the OS work', async () => {
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('reduce-motion')), true, 'the OS applies Reduce motion');
    await page.evaluate(async () => (await import('/js/core/views.js')).go('/home'));
    await page.waitForFunction(() => document.documentElement.dataset.view === 'home' && document.querySelector('a[data-app="os"]'), { timeout: 15000 });
    assert.deepEqual(await view(), { path: '/', view: 'home' });
    // Moving between apps loads the new one cleanly: display settings still apply, nothing of the OS is left over.
    const s = await page.evaluate(() => ({
      reduce: document.documentElement.classList.contains('reduce-motion'),
      osStyles: document.querySelectorAll('link[href*="os-desktop.css"]').length,
      titles: document.querySelectorAll('title').length,
    }));
    assert.deepEqual(s, { reduce: true, osStyles: 0, titles: 1 });
    await page.evaluate(() => document.querySelector('a[data-app="os"]').click());
    await page.waitForFunction(() => document.documentElement.dataset.view === 'os' && window.__os?.desktop, { timeout: 20000 });
    assert.deepEqual(await view(), { path: '/', view: 'os' });
  });

  await t.test('the panic key leaves, and the XDS address is XDS Global again', async () => {
    await chord(page, ['Alt', 'Shift', 'KeyX']);
    await page.waitForFunction(() => document.documentElement.dataset.view === 'xds' && document.querySelector('.hero input[name="first-name"]'), { timeout: 15000 });
    assert.equal(await page.evaluate(() => sessionStorage.getItem('awx.view')), null);
    assert.match(await page.title(), /XDS Global/);
  });

  await t.test('typing the address again in that tab shows XDS Global, not the OS', async () => {
    await page.type('.hero input[name="first-name"]', 'XaineS', { delay: 10 });
    await page.waitForFunction(() => window.__os?.desktop, { timeout: 20000 });
    await page.goto(`${srv.base}/`, { waitUntil: 'networkidle2' }); // a plain visit, not a reload
    await page.waitForSelector('.hero input[name="first-name"]');
    assert.deepEqual(await view(), { path: '/', view: 'xds' });
    assert.equal(await page.evaluate(() => sessionStorage.getItem('awx.view')), null, 'and the tab no longer remembers it');
  });

  await t.test('/os no longer opens the OS: it leads to the landing page', async () => {
    await page.goto(`${srv.base}/os`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('.hero input[name="first-name"]');
    assert.deepEqual(await view(), { path: '/', view: 'xds' });
  });

  await t.test('no other AWprox address can be visited either: each says the page does not exist', async () => {
    for (const p of ['/awprox', '/awprox?url=example.com', '/cloud', '/home', '/ai', '/updates', '/admin', '/games']) {
      const r = await page.goto(`${srv.base}${p}`, { waitUntil: 'domcontentloaded' });
      assert.equal(r.status(), 404, p);
      assert.match(await page.title(), /Page not found \| XDS Global/, p);
      assert.equal(await page.evaluate(() => Boolean(document.querySelector('script[type="module"]'))), false, `${p}: no app starts`);
    }
  });

  await t.test('during maintenance the phrase shows the XDS-style notice in place, and its home button leads back', async () => {
    await srv.app.ctx.site.update({ maintenance: true, maintenanceText: '' });
    try {
      await page.evaluate(() => sessionStorage.removeItem('awx.view'));
      await page.goto(`${srv.base}/`, { waitUntil: 'networkidle2' });
      await page.type('.hero input[name="first-name"]', 'XaineS', { delay: 10 });
      await page.waitForFunction(() => document.title === 'Back soon | XDS Global', { timeout: 15000 });
      const s = await page.evaluate(() => ({ path: location.pathname, visible: getComputedStyle(document.documentElement).visibility, text: document.querySelector('.page-head').innerText }));
      assert.equal(s.path, '/');
      assert.equal(s.visible, 'visible', 'the notice is not left hidden by the landing page\'s reload guard');
      assert.match(s.text, /Back soon/);
      await page.click('.row-wrap .btn-primary');
      await page.waitForFunction(() => document.documentElement.dataset.view === 'xds' && document.querySelector('.hero input[name="first-name"]'), { timeout: 15000 });
      assert.equal(await page.evaluate(() => sessionStorage.getItem('awx.view')), null);
      // Its other links (only the #part differs from this address) lead into XDS Global too.
      await page.type('.hero input[name="first-name"]', 'XaineS', { delay: 10 });
      await page.waitForFunction(() => document.title === 'Back soon | XDS Global', { timeout: 15000 });
      await page.click('.row-wrap a[href="/#/grades"]');
      await page.waitForFunction(() => document.documentElement.dataset.view === 'xds' && location.hash === '#/grades' && document.title.startsWith('Grade bands'), { timeout: 15000 });
    } finally {
      await srv.app.ctx.site.update({ maintenance: false });
    }
  });

  assert.deepEqual(problems, []);
});

test('in the about:blank tab cloak the OS comes up, and the panic key covers the whole OS from inside a window', { skip: chrome ? false : 'no Chrome found', timeout: 120000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const page = await browser.newPage();
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'Sam', avatarColor: 10, mode: 'guest', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: 1 }));
    localStorage.setItem('awx.os.welcomed', 'true');
    localStorage.setItem('awx.prefs.v1', JSON.stringify({ 'startup.boot': false, 'panic.config': { on: true, combo: 'Alt+Shift+KeyX', action: 'hide', url: '', silence: true } }));
  });
  await gotoApp(page, srv.base, '/os');
  await page.waitForFunction(() => window.__os?.desktop, { polling: 250, timeout: 20000 });
  // Once the new tab opens, this one is in the background, where animation-frame polling never runs: poll on a timer.
  // The cloak is opened from this page, which keeps a handle on the new tab to look inside it (same site throughout).
  await page.evaluate(async () => { const m = await import('/js/core/cloak.js'); const real = window.open; window.open = (...a) => (window.__pop = real.apply(window, a)); m.openCloaked(); window.open = real; });
  await page.waitForFunction(() => { try { return Boolean(window.__pop.document.querySelector('iframe').contentWindow.__os?.desktop); } catch { return false; } }, { polling: 250, timeout: 20000 });
  const where = await page.evaluate(() => { const f = window.__pop.document.querySelector('iframe'); return [window.__pop.location.href, f.contentWindow.location.pathname, f.contentDocument.documentElement.dataset.view]; });
  assert.deepEqual(where, ['about:blank', '/', 'os'], 'the OS in the about:blank tab, never at an app address');
  await page.evaluate(() => window.__pop.document.querySelector('iframe').contentWindow.__os.desktop.launch('ai'));
  await page.waitForFunction(() => { try { const ai = window.__pop.document.querySelector('iframe').contentDocument.querySelector('iframe.app-frame[src*="/ai?embed"]'); return ai.contentDocument.readyState === 'complete' && Boolean(ai.contentDocument.querySelector('#app > *')); } catch { return false; } }, { polling: 250, timeout: 20000 });
  // The panic key pressed while an OS window (the AI app) has the focus.
  await page.evaluate(() => { const w = window.__pop.document.querySelector('iframe').contentDocument.querySelector('iframe.app-frame[src*="/ai?embed"]').contentWindow; w.dispatchEvent(new w.KeyboardEvent('keydown', { code: 'KeyX', key: 'X', altKey: true, shiftKey: true, bubbles: true, cancelable: true })); });
  await page.waitForFunction(() => Boolean(window.__pop.document.querySelector('iframe').contentDocument.getElementById('awx-panic')), { polling: 100, timeout: 5000 });
  assert.equal(await page.evaluate(() => Boolean(window.__pop.document.querySelector('iframe').contentDocument.querySelector('iframe.app-frame[src*="/ai?embed"]').contentDocument.getElementById('awx-panic'))), false, 'the cover is over the whole OS, not inside one window');
});

// Behind Cloudflare (Web Analytics), every HTML page gets the same extra <script type="module"> added on the way. That
// once made the entry phrase reload the page over and over: the switch took the shared beacon for "this app already
// ran here". This puts the same kind of script into every page the browser receives.
test('a CDN that adds its own script to every page does not stop the OS opening, or make it reload', { skip: chrome ? false : 'no Chrome found', timeout: 120000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const BEACON = '<script defer type="module" src="https://static.cloudflareinsights.com/beacon.min.js/v1" data-cf-beacon="{}" crossorigin="anonymous"></script>';
  const open = async ({ answerWithLanding = false } = {}) => {
    const page = await browser.newPage();
    await page.evaluateOnNewDocument(() => {
      localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'Sam', avatarColor: 10, mode: 'guest', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: 1 }));
      localStorage.setItem('awx.os.welcomed', 'true');
    });
    await page.setRequestInterception(true);
    page.unreachable = new Set(); // in-place requests for these apps fail as if the server could not be reached
    page.on('request', async (req) => {
      const inPlace = req.headers()['x-awx-view'];
      if (inPlace && page.unreachable.has(inPlace)) return req.abort('connectionrefused');
      if (req.resourceType() !== 'document' && !inPlace) return req.continue();
      try {
        // A misbehaving cache in between could even answer the in-place request with the landing page itself.
        const headers = answerWithLanding ? { ...req.headers(), 'x-awx-view': '' } : req.headers();
        const r = await fetch(req.url(), { headers, redirect: 'manual' });
        let body = await r.text();
        if (/text\/html/.test(r.headers.get('content-type') || '')) body = body.replace('</body>', `${BEACON}</body>`);
        await req.respond({ status: r.status, headers: Object.fromEntries(r.headers), body });
      } catch { await req.continue().catch(() => {}); }
    });
    page.loads = 0;
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) page.loads++; });
    await page.goto(`${srv.base}/`, { waitUntil: 'networkidle2' });
    return page;
  };

  await t.test('the phrase opens the OS in the same page, without reloading', async () => {
    const page = await open();
    const before = page.loads;
    await page.type('.hero input[name="first-name"]', 'XaineS', { delay: 10 });
    await page.waitForFunction(() => window.__os?.desktop, { timeout: 20000 });
    await sleep(1500);
    assert.equal(page.loads - before, 0, 'no page load at all');
    assert.equal(await page.evaluate(() => location.pathname), '/');
    // A deliberate reload still comes back to the OS, once.
    await page.reload({ waitUntil: 'networkidle2' });
    await page.waitForFunction(() => window.__os?.desktop, { timeout: 20000 });
    const settled = page.loads;
    await sleep(2000);
    assert.equal(page.loads, settled, 'and it stays put');
    await page.close();
  });

  await t.test('if another app cannot be reached, the OS stays open and says so', async () => {
    const page = await open();
    await page.type('.hero input[name="first-name"]', 'XaineS', { delay: 10 });
    await page.waitForFunction(() => window.__os?.desktop, { timeout: 20000 });
    page.unreachable.add('home');
    const before = page.loads;
    await page.evaluate(async () => (await import('/js/core/views.js')).go('/home'));
    await page.waitForFunction(() => /Could not open that/.test(document.body.innerText), { timeout: 8000 });
    assert.equal(page.loads, before, 'no page load');
    assert.deepEqual(await page.evaluate(() => [document.documentElement.dataset.view, Boolean(window.__os?.desktop), sessionStorage.getItem('awx.view')]), ['os', true, '/os']);
    await page.close();
  });

  await t.test('even an answer with the wrong page cannot start a reload loop', async () => {
    const page = await open({ answerWithLanding: true });
    const before = page.loads;
    await page.type('.hero input[name="first-name"]', 'XaineS', { delay: 10 });
    await sleep(5000);
    assert.ok(page.loads - before <= 1, `${page.loads - before} page loads in 5 s`);
    assert.equal(await page.evaluate(() => [document.documentElement.dataset.view, getComputedStyle(document.documentElement).visibility].join(' ')), 'xds visible', 'back on a usable landing page');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('awx.view')), null);
    await page.close();
  });
});
