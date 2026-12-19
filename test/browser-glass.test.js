'use strict';
/**
 * The AWprox browser's "Glass" look and its incognito tabs (public/js/proxy/browser.js, browser-pages.js):
 *  - a page that is loading shows a turning ring on its tab and a line over the page until it is in;
 *  - the incognito button opens a violet incognito tab with its own new tab page;
 *  - pages opened in incognito leave no history and no saved site icon (a normal tab keeps both).
 *  - the first start of the proxy engine shows a boot screen with the real steps, gone once it is ready.
 * Uses two local websites. Needs Chrome or Edge.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { startTestServer, gotoApp } = require('./helpers');
const { chrome } = require('./panic-helpers');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

/** A website with an icon; /slow answers after 1.5 s. */
function site() {
  const server = http.createServer((req, res) => {
    if (req.url === '/icon.png') { res.writeHead(200, { 'content-type': 'image/png' }); res.end(PNG); return; }
    const page = () => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<!doctype html><title>Local page</title><link rel="icon" href="/icon.png"><p>hello</p>'); };
    if (req.url === '/slow') setTimeout(page, 1500);
    else page();
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

test('the Glass browser: loading feedback and incognito tabs', { skip: chrome ? false : 'no Chrome found', timeout: 120000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const [a, b] = await Promise.all([site(), site()]);
  const srv = await startTestServer({ PROXY_ALLOW_LOOPBACK: 'true', PROXY_ALLOW_PRIVATE: 'true', PROXY_CONNECTIONS_PER_IP: '200' });
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); a.close(); b.close(); });
  const origin = (s) => `http://127.0.0.1:${s.address().port}`;
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.evaluateOnNewDocument(() => {
    window.__boot = { seen: false, steps: [] };
    new MutationObserver(() => {
      const step = document.querySelector('.pb-boot:not(.out) .pb-boot-step')?.textContent;
      if (step === undefined) return;
      window.__boot.seen = true;
      if (step && !window.__boot.steps.includes(step)) window.__boot.steps.push(step);
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  await gotoApp(page, srv.base, '/awprox');
  await page.waitForFunction(async () => (await import('/js/proxy/runtime.js')).runtime.status === 'ready', { timeout: 30000, polling: 100 });

  await t.test('the first start of the proxy engine shows a boot screen with its real steps, then it goes', async () => {
    await page.waitForFunction(() => !document.querySelector('.pb-boot'), { timeout: 2000, polling: 50 });
    const boot = await page.evaluate(() => window.__boot);
    assert.ok(boot.seen, 'the boot screen showed');
    assert.ok(boot.steps.some((s) => /^Starting /.test(s)), boot.steps.join(' | '));
    assert.ok(!boot.steps.some((s) => s.includes('127.0.0.1')), `no server address: ${boot.steps.join(' | ')}`);
  });
  const open = async (url) => {
    await page.click('.pb-omni-input', { clickCount: 3 });
    await page.type('.pb-omni-input', url);
    await page.keyboard.press('Enter');
  };
  const pageIn = () => page.waitForFunction(() => document.querySelector('iframe.pb-frame:not([hidden])')?.contentDocument?.title === 'Local page', { timeout: 15000, polling: 100 });

  await t.test('a page that is loading shows it on its tab and over the page, until it is in', async () => {
    await open(`${origin(a)}/slow`);
    await page.waitForFunction(() => document.querySelector('.pb-tab.active .awl-ring') && document.querySelector('.pb-viewport > .awl-progress.on'), { timeout: 1200, polling: 50 });
    await pageIn();
    await page.waitForFunction(() => !document.querySelector('.pb-tab.active .awl-ring') && document.querySelector('.pb-viewport > .awl-progress.done'), { timeout: 3000, polling: 50 });
  });

  await t.test('the incognito button opens a violet incognito tab with its own new tab page', async () => {
    await page.click('.pb-incog');
    await page.waitForFunction(() => document.querySelector('.pb').classList.contains('incog') && /You.re incognito/.test(document.querySelector('.pb-newtab h1')?.textContent || ''), { timeout: 5000, polling: 50 });
    assert.ok(await page.$('.pb-tab.active.incognito'));
  });

  await t.test('pages opened in incognito leave no history and no saved site icon', async () => {
    await open(`${origin(b)}/`);
    await pageIn();
    // A normal tab keeps both, so the check can tell the difference.
    await page.click('.pb-tabs .pb-iconbtn[aria-label="New tab"]');
    await open(`${origin(a)}/`);
    await page.waitForFunction(async (o) => Boolean((await import('/js/proxy/site-icons.js')).cachedIcon(o)), { timeout: 15000, polling: 200 }, origin(a));
    const seen = await page.evaluate(async (o) => ({
      icon: (await import('/js/proxy/site-icons.js')).cachedIcon(o),
      history: (await import('/js/proxy/library.js')).history.recent(50).map((e) => e.url),
    }), origin(b));
    assert.equal(seen.icon, '', 'no icon kept for the site opened in incognito');
    assert.ok(!seen.history.some((u) => u.startsWith(origin(b))), 'not in history');
    assert.ok(seen.history.some((u) => u.startsWith(origin(a))), 'the normal tab is in history');
  });

  assert.deepEqual(problems, []);
});
