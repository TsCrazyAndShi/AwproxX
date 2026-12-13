'use strict';
/**
 * Site shortcuts (public/js/proxy/shortcuts.js): YouTube, Discord, TikTok and the other built-in sites on the browser's
 * new tab page and the AWprox OS desktop, with icons shipped in /img/sites (never fetched from the sites by the browser),
 * and an editable list (add, rename, remove, restore) kept as a setting. Needs Chrome or Edge.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, gotoApp } = require('./helpers');
const { chrome } = require('./panic-helpers');

const SITES = ['YouTube', 'Discord', 'TikTok', 'Instagram', 'Reddit', 'Spotify', 'Twitch', 'X', 'Google', 'Wikipedia', 'GitHub'];

test('site shortcuts on the new tab page and the AWprox OS desktop', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const problems = [];
  const outside = [];
  const open = async (path, seed) => {
    const page = await (await browser.createBrowserContext()).newPage();
    await page.setViewport({ width: 1280, height: 800 });
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('request', (r) => { if (!r.url().startsWith(srv.base) && !/^(data|blob|about):/.test(r.url())) outside.push(r.url()); });
    if (seed) await page.evaluateOnNewDocument(seed);
    await gotoApp(page, srv.base, path);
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

  await t.test('the OS desktop shows the same shortcuts, and one opens the site in a Browser window', async () => {
    const page = await open('/os', () => {
      localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'Sam', avatarColor: 10, mode: 'guest', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: 1 }));
      localStorage.setItem('awx.os.welcomed', 'true');
      localStorage.setItem('awx.prefs.v1', JSON.stringify({ 'startup.boot': false }));
    });
    await page.waitForFunction(() => window.__os?.desktop, { timeout: 30000 });
    await page.waitForFunction((names) => names.every((n) => [...document.querySelectorAll('.dicon-label')].some((e) => e.textContent === n)), { timeout: 15000, polling: 100 }, SITES);
    const icon = await page.evaluate(() => { const b = [...document.querySelectorAll('.dicon')].find((d) => d.textContent === 'TikTok'); return new URL(b.querySelector('img').src).pathname; });
    assert.equal(icon, '/img/sites/tiktok.webp');
    await page.evaluate(() => [...document.querySelectorAll('.dicon')].find((d) => d.textContent === 'TikTok').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    await page.waitForFunction(() => window.__os.desktop.wm.byApp('browser').length === 1, { timeout: 10000 });
    const src = await page.evaluate(() => document.querySelector('iframe[title="AWprox browser"]').getAttribute('src'));
    assert.equal(new URL(src, 'http://x').searchParams.get('url'), 'https://www.tiktok.com/');
    await page.close();
  });

  assert.deepEqual(problems, []);
});
