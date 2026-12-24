'use strict';
/**
 * Site shortcuts (public/js/proxy/shortcuts.js): YouTube, Discord, TikTok and the other built-in sites on the browser's
 * new tab page and the AWprox OS desktop, with icons shipped in /img/sites (never fetched from the sites by the browser),
 * and an editable list (add, rename, remove, restore) kept as a setting. Needs Chrome or Edge.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { startTestServer, gotoApp } = require('./helpers');
const { chrome } = require('./panic-helpers');

const SITES = ['YouTube', 'Discord', 'TikTok', 'Instagram', 'Reddit', 'Spotify', 'Twitch', 'X', 'Google', 'Wikipedia', 'GitHub'];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** A website on this machine: its pages by path (a Buffer is a PNG), and the paths asked for. */
function fakeSite(pages) {
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    const body = pages[req.url];
    if (body == null) res.writeHead(404).end();
    else res.writeHead(200, { 'content-type': Buffer.isBuffer(body) ? 'image/png' : 'text/html' }).end(body);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ origin: `http://127.0.0.1:${server.address().port}`, hits, close: () => server.close() })));
}

test('site shortcuts on the new tab page and the AWprox OS desktop', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  // Local test sites are allowed; example.com (added below) is refused, so nothing here reaches the internet.
  const srv = await startTestServer({ PROXY_ALLOW_PRIVATE: 'true', PROXY_ALLOW_LOOPBACK: 'true', PROXY_BLOCKED_HOSTNAMES: 'example\\.com$' });
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  // One site names its icon in the page (and has no /favicon.ico); the other has only /favicon.ico.
  const named = await fakeSite({ '/': '<!doctype html><title>Named</title><link rel="icon" href="/brand/logo.png">', '/brand/logo.png': PNG });
  const plain = await fakeSite({ '/': '<!doctype html><title>Plain</title>', '/favicon.ico': PNG });
  t.after(async () => { await browser.close(); await srv.stop(); named.close(); plain.close(); });
  const problems = [];
  const outside = [];
  const open = async (path, seed) => {
    const page = await (await browser.createBrowserContext()).newPage();
    await page.setViewport({ width: 1280, height: 800 });
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('request', (r) => { if (!r.url().startsWith(srv.base) && !/^(data|blob|about):/.test(r.url())) outside.push(r.url()); });
    if (seed) await page.evaluateOnNewDocument(seed);
    await gotoApp(page, srv.base, path);
    // Until the engine runs, its boot screen covers the new tab page and takes the clicks.
    if (path === '/awprox') await page.waitForFunction(async () => (await import('/js/proxy/runtime.js')).runtime.status === 'ready', { timeout: 30000, polling: 100 });
    return page;
  };
  const labels = (page) => page.$$eval('.pb-newtab .pb-tile-title', (els) => els.map((e) => e.textContent));
  const tile = (page, name) => page.evaluateHandle((n) => [...document.querySelectorAll('.pb-newtab .pb-tile')].find((b) => b.querySelector('.pb-tile-title')?.textContent === n), name);
  const menu = async (page, name, item) => {
    await (await tile(page, name)).click({ button: 'right' });
    await page.waitForSelector('.menu [role=menuitem]', { timeout: 5000 });
    await page.evaluate((l) => [...document.querySelectorAll('.menu [role=menuitem]')].find((b) => b.textContent.includes(l)).click(), item);
  };
  const prompt = async (page, text) => {
    await page.waitForSelector('.modal input', { timeout: 5000 });
    await page.$eval('.modal input', (i) => { i.value = ''; });
    await page.type('.modal input', text);
    await page.click('.modal .btn-primary');
  };

  await t.test('new tab: the built-in sites, in order, with icons shipped with AWprox', async () => {
    const page = await open('/awprox');
    await page.waitForSelector('.pb-newtab .pb-tile', { timeout: 20000 });
    assert.deepEqual(await labels(page), [...SITES, 'Add']);
    await page.waitForFunction(() => [...document.querySelectorAll('.pb-newtab .pb-tile img')].length === 11 && [...document.querySelectorAll('.pb-newtab .pb-tile img')].every((i) => i.complete && i.naturalWidth > 0), { timeout: 10000, polling: 100 });
    assert.equal(await page.$eval('.pb-newtab .pb-tile img', (i) => new URL(i.src).pathname), '/img/sites/youtube.webp');
    assert.deepEqual(outside, [], 'no icon came from the sites themselves');
    await (await tile(page, 'Discord')).click();
    assert.equal(await page.evaluate(() => window.__awproxBrowser.active.url || window.__awproxBrowser.active.pendingUrl), 'https://discord.com/app');
    await page.close();
  });

  await t.test('editing: add, rename, move and remove a shortcut, then restore the built-in list', async () => {
    const page = await open('/awprox');
    await page.waitForSelector('.pb-newtab .pb-tile', { timeout: 20000 });
    await (await tile(page, 'Add')).click();
    await prompt(page, 'example.com');
    await page.waitForFunction(() => [...document.querySelectorAll('.pb-newtab .pb-tile-title')].some((e) => e.textContent === 'example.com'), { timeout: 5000 });
    await menu(page, 'example.com', 'Rename');
    await prompt(page, 'Example');
    await page.waitForFunction(() => [...document.querySelectorAll('.pb-newtab .pb-tile-title')].some((e) => e.textContent === 'Example'), { timeout: 5000 });
    await menu(page, 'Example', 'Move left');
    await page.waitForFunction(() => { const l = [...document.querySelectorAll('.pb-newtab .pb-tile-title')].map((e) => e.textContent); return l.indexOf('Example') === l.indexOf('GitHub') - 1; }, { timeout: 5000 });
    await menu(page, 'YouTube', 'Remove');
    await page.waitForFunction(() => ![...document.querySelectorAll('.pb-newtab .pb-tile-title')].some((e) => e.textContent === 'YouTube'), { timeout: 5000 });
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('awx.prefs.v1'))['browser.shortcuts'].map((s) => s.name));
    assert.deepEqual(saved, [...SITES.slice(1, 10), 'Example', 'GitHub'], 'kept as a setting (it follows the account)');
    await menu(page, 'Discord', 'Restore');
    await page.waitForFunction((n) => document.querySelectorAll('.pb-newtab .pb-tile').length === n, { timeout: 5000 }, SITES.length + 1);
    assert.deepEqual(await labels(page), [...SITES, 'Add']);
    await page.close();
  });

  await t.test('the OS desktop shows the same shortcuts, and one opens like an app: a window of its own with only the site, as a game opens', async () => {
    const site = await fakeSite({
      '/': '<!doctype html><title>Site app</title><a id="next" href="/two">Two</a> <a id="away" href="/away" target="_blank">Away</a>',
      '/two': '<!doctype html><title>Two</title>',
      '/away': '<!doctype html><title>Away</title>',
    });
    t.after(() => site.close());
    const id = `site:${site.origin}/`;
    const page = await open('/os', () => {
      if (window.top !== window) return; // this runs in every new frame too (the sites, the Browser): it would wipe the settings made below
      localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'Sam', avatarColor: 10, mode: 'guest', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: 1 }));
      localStorage.setItem('awx.os.welcomed', 'true');
      localStorage.setItem('awx.prefs.v1', JSON.stringify({ 'startup.boot': false }));
    });
    await page.waitForFunction(() => window.__os?.desktop, { timeout: 30000 });
    await page.waitForFunction((names) => names.every((n) => [...document.querySelectorAll('.dicon-label')].some((e) => e.textContent === n)), { timeout: 15000, polling: 100 }, SITES);
    const icon = await page.evaluate(() => { const b = [...document.querySelectorAll('.dicon')].find((d) => d.textContent === 'TikTok'); return new URL(b.querySelector('img').src).pathname; });
    assert.equal(icon, '/img/sites/tiktok.webp');
    assert.equal(await page.evaluate(async () => (await import('/js/os/apps.js')).APP_BY_ID.get('site:https://www.tiktok.com/')?.img), '/img/sites/tiktok.webp', 'its window and taskbar button show the same icon');

    await page.evaluate(async (url) => (await import('/js/proxy/shortcuts.js')).shortcuts.add('Site app', url), `${site.origin}/`);
    await page.waitForFunction(() => [...document.querySelectorAll('.dicon-label')].some((e) => e.textContent === 'Site app'), { timeout: 5000 });
    const openIt = () => page.evaluate(() => [...document.querySelectorAll('.dicon')].find((d) => d.querySelector('.dicon-label')?.textContent === 'Site app').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    const win = (i) => `window.__os.desktop.wm.byApp(${JSON.stringify(id)})[${i}]`;
    const frame = (i) => `${win(i)}.body.querySelector('.site-frame')`;
    const showing = (i, title) => page.waitForFunction(`(() => { try { return ${frame(i)}.contentDocument.title === ${JSON.stringify(title)}; } catch { return false; } })()`, { timeout: 20000, polling: 100 });
    await openIt();
    await showing(0, 'Site app');
    await page.waitForFunction(`${win(0)}.body.querySelector('.site-veil').hidden`, { timeout: 10000, polling: 100 }); // the page has its title a moment before it is all there
    assert.deepEqual(await page.evaluate(`(() => {
      const w = ${win(0)};
      return { windows: window.__os.desktop.wm.byApp(${JSON.stringify(id)}).length, title: w.title, browser: window.__os.desktop.wm.byApp('browser').length, loaded: w.body.querySelector('.site-veil').hidden, browserBars: Boolean(w.body.querySelector('input, .pb-tabs')), taskbar: Boolean(document.querySelector('.os-dock-item[data-app="' + CSS.escape(${JSON.stringify(id)}) + '"]')) };
    })()`), { windows: 1, title: 'Site app', browser: 0, loaded: true, browserBars: false, taskbar: true });
    await new Promise((r) => setTimeout(r, 800)); // past the double-click guard
    await openIt();
    assert.equal(await page.evaluate(`window.__os.desktop.wm.byApp(${JSON.stringify(id)}).length`), 1, 'opening it again brings its window forward');

    // Back goes back in its own window, even when another window changed page since (history.back() would move that one).
    await page.evaluate(`${frame(0)}.contentDocument.getElementById('next').click()`);
    await showing(0, 'Two');
    await page.evaluate((app) => window.__os.desktop.launch(app, {}, { fresh: true }), id);
    await showing(1, 'Site app');
    await page.evaluate(`${frame(1)}.contentDocument.getElementById('next').click()`);
    await showing(1, 'Two');
    await page.evaluate(`${win(0)}.body.querySelector('[aria-label="Back"]').click()`);
    await showing(0, 'Site app');
    assert.equal(await page.evaluate(`${frame(1)}.contentDocument.title`), 'Two', 'the other window stayed where it was');

    const loads = () => site.hits.filter((p) => p === '/').length;
    const before = loads();
    await page.evaluate(`${win(0)}.body.querySelector('[aria-label="Reload"]').click()`);
    for (let i = 0; i < 100 && loads() === before; i++) await new Promise((r) => setTimeout(r, 100));
    assert.ok(loads() > before, 'Reload loads the page again');
    await showing(0, 'Site app');

    // A link that opens a new tab opens it in the Browser.
    await page.evaluate(`${frame(0)}.contentDocument.getElementById('away').click()`);
    await page.waitForFunction(() => window.__os.desktop.wm.byApp('browser').length === 1, { timeout: 10000 });
    const src = await page.evaluate(() => document.querySelector('iframe[title="AWprox browser"]').getAttribute('src'));
    assert.equal(new URL(src, 'http://x').searchParams.get('url'), `${site.origin}/away`);

    // Choosing Tor unloads the site at once (nothing may keep going out directly); a guest cannot use Tor, and the window says so.
    await page.evaluate(async () => (await import('/js/core/prefs.js')).prefs.set('proxy.profile', 'tor'));
    const unloaded = (app) => window.__os?.desktop?.wm.byApp(app).length === 2 && window.__os.desktop.wm.byApp(app).every((w) => !w.body.querySelector('.site-frame') && /Sign in to use Tor/.test(w.body.querySelector('.site-veil').textContent));
    await page.waitForFunction(unloaded, { timeout: 15000, polling: 100 }, id);

    // After a restart both windows come back (still with Tor chosen, so still without loading the site directly).
    await page.evaluate(() => window.__os.desktop.saveSession());
    const again = await page.browserContext().newPage();
    again.on('pageerror', (e) => problems.push(e.message));
    await page.close();
    await gotoApp(again, srv.base, '/os');
    await again.waitForFunction(unloaded, { timeout: 30000, polling: 100 }, id);
    await again.close();
  });

  const hasIcon = (el) => Boolean(el?.querySelector('img')?.src.startsWith('data:image/png'));

  await t.test('a shortcut or bookmark for a site not opened yet shows its icon, fetched through the proxy', async () => {
    const page = await open('/awprox');
    await page.waitForSelector('.pb-newtab .pb-tile', { timeout: 20000 });
    await (await tile(page, 'Add')).click();
    await prompt(page, `${named.origin}/`);
    await page.waitForFunction(`(${hasIcon})([...document.querySelectorAll('.pb-newtab .pb-tile')].find((b) => b.dataset.tip?.startsWith(${JSON.stringify(named.origin)})))`, { timeout: 15000, polling: 100 });
    await page.evaluate(async (url) => {
      const { prefs } = await import('/js/core/prefs.js');
      const { bookmarks } = await import('/js/proxy/library.js');
      prefs.set('browser.showBookmarksBar', true);
      bookmarks.add({ url, title: 'Plain' });
    }, `${plain.origin}/`);
    await page.waitForFunction(`(${hasIcon})([...document.querySelectorAll('.pb-bm')].find((b) => b.textContent.includes('Plain')))`, { timeout: 15000, polling: 100 });
    assert.ok(named.hits.includes('/brand/logo.png'), `the icon the page names: ${named.hits}`);
    assert.ok(plain.hits.includes('/favicon.ico'), `the site's /favicon.ico: ${plain.hits}`);
    assert.deepEqual(outside, [], 'through the proxy, never from the sites by the browser');
    await page.close();
  });

  await t.test('the OS desktop shows the icon of a shortcut added on another device', async () => {
    const page = await open('/os', `(${(url) => {
      localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'Sam', avatarColor: 10, mode: 'guest', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: 1 }));
      localStorage.setItem('awx.os.welcomed', 'true');
      localStorage.setItem('awx.prefs.v1', JSON.stringify({ 'startup.boot': false, 'browser.shortcuts': [{ name: 'Named', url }] }));
    }})(${JSON.stringify(`${named.origin}/`)})`);
    await page.waitForFunction(`(${hasIcon})([...document.querySelectorAll('.dicon')].find((d) => d.querySelector('.dicon-label')?.textContent === 'Named'))`, { timeout: 20000, polling: 100 });
    await page.close();
  });

  await t.test('with the Tor connection chosen, no icon is fetched for a site not opened yet (that would go around Tor)', async () => {
    const hidden = await fakeSite({ '/': '<!doctype html><title>Hidden</title>', '/favicon.ico': PNG });
    t.after(() => hidden.close());
    const page = await open('/os', `(${(url) => {
      localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'Sam', avatarColor: 10, mode: 'guest', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: 1 }));
      localStorage.setItem('awx.os.welcomed', 'true');
      localStorage.setItem('awx.prefs.v1', JSON.stringify({ 'startup.boot': false, 'proxy.profile': 'tor', 'browser.shortcuts': [{ name: 'Hidden', url }] }));
    }})(${JSON.stringify(`${hidden.origin}/`)})`);
    await page.waitForFunction(() => [...document.querySelectorAll('.dicon')].some((d) => d.querySelector('.dicon-label')?.textContent === 'Hidden'), { timeout: 20000, polling: 100 });
    await new Promise((r) => setTimeout(r, 1500));
    assert.deepEqual(hidden.hits, []);
    await page.close();
  });

  assert.deepEqual(problems, []);
});
