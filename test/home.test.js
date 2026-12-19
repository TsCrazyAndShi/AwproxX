'use strict';
/** The AWprox home page (/home): boot, educational content and links to every mode. Needs Chrome or Edge. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { startTestServer, gotoApp } = require('./helpers');

const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));

test('home: educational page with links to every mode', { skip: chrome ? false : 'no Chrome found', timeout: 90000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]); // the animation respects this setting
  await gotoApp(page, srv.base, `/home`, { waitUntil: 'domcontentloaded' });

  await t.test('a short boot animation plays once, then the page shows', async () => {
    await page.waitForSelector('.hm-boot', { timeout: 3000 });
    await page.waitForFunction(() => !document.querySelector('.hm-boot'), { timeout: 5000 });
    await page.reload({ waitUntil: 'networkidle2' });
    assert.equal(await page.evaluate(() => Boolean(document.querySelector('.hm-boot'))), false, 'not repeated in the same visit');
  });

  await t.test('it explains proxies honestly and covers every required topic', async () => {
    const text = await page.evaluate(() => document.body.innerText);
    for (const topic of ['What is a proxy', 'How AWprox works', 'Browser proxying and cloud gaming', 'Privacy and safety', 'Setup in six steps', 'Limitations', 'Questions']) assert.match(text, new RegExp(topic), topic);
    assert.match(text, /does not guarantee anonymity/i);
    assert.match(text, /cannot bypass every restriction/i);
    assert.equal(await page.evaluate(() => document.querySelectorAll('svg.diagram').length), 2);
  });

  await t.test('buttons link to the browser, the OS and Cloud Gaming, and they open inside the XDS Global page', async () => {
    for (const sel of ['a[href="/awprox"]', 'a[data-app="os"]', 'a[href="/cloud"]']) {
      assert.ok(await page.evaluate((s) => document.querySelectorAll(s).length >= 2, sel), `${sel} linked`);
    }
    // The OS has no address at all: its buttons point at "/" and open it there.
    assert.equal(await page.evaluate(() => document.querySelectorAll('a[href="/os"]').length), 0, 'nothing links to /os');
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('a[data-app="os"]')].every((a) => a.getAttribute('href') === '/')));
    await page.evaluate(() => document.querySelector('a[href="/cloud"]').click());
    await page.waitForFunction(() => document.documentElement.dataset.view === 'cloud', { timeout: 15000 });
    assert.equal(await page.evaluate(() => location.pathname), '/', 'the address stays the XDS one');
    await gotoApp(page, srv.base, '/home', { waitUntil: 'networkidle2' });
    await page.waitForFunction(() => document.documentElement.dataset.view === 'home' && !document.querySelector('.hm-boot'), { timeout: 15000 });
  });

  await t.test('the page is usable on a phone', async () => {
    await page.setViewport({ width: 390, height: 800 });
    await page.reload({ waitUntil: 'networkidle2' });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'no horizontal scrolling');
  });

  assert.deepEqual(problems, []);
});
