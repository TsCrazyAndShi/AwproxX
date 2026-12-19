'use strict';
/**
 * XDS Global (the "/" landing page) in a real browser:
 *  - the case-sensitive first-name entry phrase opens AWprox OS in this same page (the address stays "/") and nothing else does
 *  - what is typed never leaves the browser
 *  - every activity loads and plays through for every grade band it offers
 * Needs Google Chrome or Edge (CHROME_PATH overrides). Skipped when none is found.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startTestServer } = require('./helpers');

const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SKIP = chrome ? false : 'no Chrome or Edge found';

function catalog() {
  const dir = path.resolve(__dirname, '../public/js/xds');
  const text = fs.readFileSync(path.join(dir, 'activities-a.js'), 'utf8') + fs.readFileSync(path.join(dir, 'activities-b.js'), 'utf8');
  const out = [];
  const re = /A\('([a-z-]+)',\s*'[a-z]+',\s*'[^']+',\s*'[^']*',\s*(\[[^\]]*\]|ALL)/g;
  let m;
  while ((m = re.exec(text))) out.push({ id: m[1], bands: m[2] === 'ALL' ? ['prek', 'k2', '35', '68', '912'] : JSON.parse(m[2].replace(/'/g, '"')) });
  return out;
}

test('xds: entry phrase and activities', { skip: SKIP, timeout: 600000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 900 });
  const problems = [];
  const sent = [];
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
  page.on('request', (r) => sent.push(r.url() + (r.postData() || '')));
  const FIELD = '.hero input[name="first-name"]';
  // The tab remembers an OS opened in place (a reload comes back to it), so a fresh landing page forgets that first.
  const fresh = async () => {
    await page.evaluate(() => sessionStorage.removeItem('awx.view')).catch(() => {});
    await page.goto(`${srv.base}/`, { waitUntil: 'networkidle2' });
    await page.waitForSelector(FIELD);
  };
  const osOpen = () => page.waitForFunction(() => document.documentElement.dataset.view === 'os' && location.pathname === '/' && document.getElementById('os-layer') && !document.getElementById('xds-app'), { timeout: 15000 });

  await t.test('landing page is the XDS Global education site', async () => {
    await fresh();
    assert.match(await page.title(), /XDS Global/);
    const text = await page.$eval('body', (b) => b.innerText);
    assert.match(text, /Pre-K through Grade 12/);
    assert.doesNotMatch(text, /proxy/i, 'the landing page must not advertise the proxy');
  });

  await t.test('only the exact, case-sensitive phrase opens the proxy', async () => {
    for (const wrong of ['xaines', 'XAINES', 'Xaines', 'xainES', 'XaineS1', 'Xaine', 'aineS', 'Maya']) {
      await fresh();
      await page.type(FIELD, wrong, { delay: 10 });
      await sleep(800);
      assert.deepEqual(await page.evaluate(() => [location.pathname, document.documentElement.dataset.view]), ['/', 'xds'], `${wrong} must not open the proxy`);
    }
    await fresh();
    await page.type(FIELD, 'XaineS', { delay: 10 });
    await osOpen();
    await fresh();
    await page.type(FIELD, ' XaineS ', { delay: 10 });
    await osOpen();
  });

  await t.test('submitting the form with the phrase also opens it, and the same field works in the header dialog', async () => {
    await fresh();
    await page.$eval(FIELD, (el) => { el.value = 'XaineS'; });
    await page.click('.hero .name-form button[type=submit]');
    await osOpen();
    await fresh();
    await page.click('.site-tools .btn-primary');
    await page.waitForSelector('dialog[open] input[name="first-name"]');
    await page.type('dialog[open] input[name="first-name"]', 'XaineS', { delay: 10 });
    await osOpen();
  });

  await t.test('a normal name is saved locally and never sent anywhere', async () => {
    sent.length = 0;
    await fresh();
    await page.type(FIELD, 'Maya');
    await page.select('.hero select[name="grade-band"]', '35');
    await page.click('.hero .name-form button[type=submit]');
    await page.waitForFunction(() => location.hash === '#/grade/35');
    assert.match(await page.$eval('.site-tools .btn-primary', (e) => e.textContent), /Maya/);
    assert.equal(sent.filter((u) => /maya|xaines/i.test(u)).length, 0);
  });

  const items = catalog();
  assert.ok(items.length >= 20, `catalog parsed (${items.length})`);
  for (const a of items) {
    for (const band of a.bands) {
      await t.test(`activity ${a.id} (${band}) loads and plays`, async () => {
        problems.length = 0;
        await page.goto(`${srv.base}/#/play/${a.id}?band=${band}`, { waitUntil: 'networkidle2' });
        await page.evaluate(() => { localStorage.removeItem('xds.v1'); });
        await page.reload({ waitUntil: 'networkidle2' });
        await page.waitForFunction(() => { const h = document.querySelector('.play-host'); return h && h.children.length && !h.querySelector('.loading'); }, { timeout: 15000 });
        if (await page.$('.round')) {
          for (let q = 0; q < 12; q++) {
            if (await page.$('.round-done')) break;
            if (await page.$('.choice:not(:disabled)')) await page.click('.choice:not(:disabled)');
            else if (await page.$('.answer-input:not(:disabled)')) { await page.type('.answer-input', '1'); await page.keyboard.press('Enter'); }
            await page.waitForSelector('.round-nav .btn:not([hidden])', { timeout: 5000 });
            await page.click('.round-nav .btn');
          }
          await page.waitForSelector('.round-done', { timeout: 5000 });
          const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('xds.v1') || '{}').progress || {});
          assert.ok(saved[a.id]?.plays >= 1, 'progress was recorded');
        }
        assert.deepEqual(problems, []);
      });
    }
  }
});
