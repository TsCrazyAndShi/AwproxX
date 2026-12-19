'use strict';
/** Tab cloak: title and icon on every page, the settings panel, and the about:blank tab. Needs Chrome or Edge. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { startTestServer, gotoApp } = require('./helpers');

const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const look = (page) => page.evaluate(() => ({ title: document.title, icon: document.querySelector('link[rel~="icon"]')?.getAttribute('href') || '' }));

test('tab cloak', { skip: chrome ? false : 'no Chrome found', timeout: 150000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const open = async (path, cloak) => {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    page.problems = [];
    page.on('pageerror', (e) => page.problems.push(e.message));
    // every page starts from known storage: the given cloak, or none, so tests do not leak into each other
    await page.evaluateOnNewDocument((c) => { if (c) localStorage.setItem('awx.prefs.v1', JSON.stringify({ 'cloak.config': c })); else localStorage.removeItem('awx.prefs.v1'); }, cloak || null);
    await gotoApp(page, srv.base, path, { waitUntil: 'networkidle2' });
    return page;
  };

  await t.test('a saved cloak is applied on every page and survives the page changing its own title', async () => {
    const cloak = { on: true, title: 'Reading list', icon: 'book', href: '' };
    for (const path of ['/', '/home', '/ai', '/updates', '/cloud']) {
      const page = await open(path, cloak);
      await sleep(300);
      const l = await look(page);
      assert.equal(l.title, 'Reading list', `${path} title`);
      assert.match(l.icon, /^data:image\/svg\+xml/, `${path} icon`);
      assert.deepEqual(page.problems, [], path);
      await page.close();
    }
    const xds = await open('/', cloak);
    await xds.evaluate(() => { location.hash = '#/about'; });
    await sleep(500);
    assert.equal((await look(xds)).title, 'Reading list', 'XDS changes its title per page but the cloak holds');
    await xds.close();
  });

  await t.test('without a cloak, titles are untouched', async () => {
    const page = await open('/home');
    assert.match((await look(page)).title, /AWprox/);
    await page.close();
  });

  await t.test('the settings panel changes the tab live and turns off cleanly', async () => {
    const page = await open('/home');
    const original = await look(page);
    await page.evaluate(async () => { const m = await import('/js/ui/cloak-ui.js'); const p = m.tabCloakPanel(); p.id = 'panel'; document.body.prepend(p); });
    await page.click('#panel .toggle input');
    await page.type('#panel input[aria-label="Tab title"]', 'Class notes');
    await sleep(200);
    assert.equal((await look(page)).title, 'Class notes');
    await page.evaluate(() => [...document.querySelectorAll('#panel .cloak-icon')].find((b) => /Calendar/.test(b.textContent)).click());
    await sleep(200);
    const on = await look(page);
    assert.match(on.icon, /^data:image\/svg\+xml/);
    assert.equal(await page.$eval('#panel .cloak-tab-title', (e) => e.textContent), 'Class notes');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('awx.prefs.v1'))['cloak.config']);
    assert.deepEqual([saved.on, saved.title, saved.icon], [true, 'Class notes', 'calendar']);
    await page.evaluate(() => { document.title = 'The page tried to rename itself'; });
    await sleep(300);
    assert.equal((await look(page)).title, 'Class notes', 'the cloak is re-applied');
    await page.click('#panel .toggle input');
    await sleep(300);
    assert.deepEqual(await look(page), original, 'turning it off restores the page');
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('unsafe icon addresses are refused', async () => {
    const page = await open('/home');
    await page.evaluate(async () => { const m = await import('/js/ui/cloak-ui.js'); const p = m.tabCloakPanel(); p.id = 'panel'; document.body.prepend(p); });
    for (const bad of ['javascript:alert(1)', '//evil.test/i.png', 'data:text/html,<b>x</b>']) {
      await page.evaluate(() => { document.querySelector('#panel input[aria-label="Icon address"]').value = ''; });
      await page.type('#panel input[aria-label="Icon address"]', bad);
      await page.evaluate(() => [...document.querySelectorAll('#panel button')].find((b) => /Use address/.test(b.textContent)).click());
    }
    const cfg = await page.evaluate(() => JSON.parse(localStorage.getItem('awx.prefs.v1') || '{}')['cloak.config']);
    assert.ok(!cfg || cfg.icon !== 'custom', 'nothing unsafe was saved');
    await page.close();
  });

  await t.test('the about:blank tab shows the cloak and loads the page in a frame', async () => {
    const page = await open('/home', { on: true, title: 'Homework', icon: 'notes', href: '' });
    await page.evaluate(async () => { const m = await import('/js/ui/cloak-ui.js'); const p = m.tabCloakPanel(); p.id = 'panel'; document.body.prepend(p); });
    const popupTarget = browser.waitForTarget((x) => x.opener() && x.url() === 'about:blank', { timeout: 8000 });
    await page.evaluate(() => [...document.querySelectorAll('#panel button')].find((b) => /about:blank/.test(b.textContent)).click());
    const popup = await (await popupTarget).page();
    await popup.waitForFunction(() => document.querySelector('iframe')?.src, { timeout: 8000 });
    assert.equal(popup.url(), 'about:blank');
    assert.equal(await popup.title(), 'Homework');
    assert.match(await popup.$eval('link[rel~="icon"]', (l) => l.getAttribute('href')), /^data:image\/svg\+xml/);
    // Home is open inside the XDS Global page, so the frame brings it up the same way (at "/?resume", never at an app
    // address, which says "page does not exist").
    assert.match(await popup.evaluate(() => document.querySelector('iframe').src), /\/\?resume$/);
    await popup.waitForFunction(() => { try { const d = document.querySelector('iframe').contentDocument; return d.documentElement.dataset.view === 'home' && d.body.innerText.length > 100; } catch { return false; } }, { polling: 200, timeout: 15000 });
    assert.ok(true, 'the real page loaded inside the frame, and it rendered');
    await popup.close();
    await page.close();
  });

  await t.test('the blob: tab shows the cloak, loads the page in a frame, and that page is in charge of the tab', async () => {
    const page = await open('/home', { on: true, title: 'Notes <b>&', icon: 'notes', href: '' });
    await page.evaluate(async () => { const m = await import('/js/ui/cloak-ui.js'); const p = m.tabCloakPanel(); p.id = 'panel'; document.body.prepend(p); });
    const popupTarget = browser.waitForTarget((x) => x.opener() && x.url().startsWith('blob:'), { timeout: 8000 });
    await page.evaluate(() => [...document.querySelectorAll('#panel button')].find((b) => /blob:/.test(b.textContent)).click());
    const popup = await (await popupTarget).page();
    await popup.waitForFunction(() => document.querySelector('iframe')?.src, { timeout: 8000 });
    assert.match(popup.url(), /^blob:http/);
    assert.equal(await popup.title(), 'Notes <b>&', 'the title is text, not markup');
    assert.match(await popup.evaluate(() => document.querySelector('iframe').src), /\/\?resume$/);
    await popup.waitForFunction(() => { try { const w = document.querySelector('iframe').contentWindow; return w.document.documentElement.dataset.view === 'home' && typeof w.__awxPanic === 'function'; } catch { return false; } }, { polling: 200, timeout: 15000 });
    await popup.close();
    await page.close();
  });
});
