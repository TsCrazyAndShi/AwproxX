'use strict';
/** New app features in the OS: Notes (search inside notes, pin, duplicate) and the Calculator unit converter. Needs Chrome or Edge. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers');
const { chrome, sleep, opener } = require('./panic-helpers');

test('notes and calculator features', { skip: chrome ? false : 'no Chrome found', timeout: 150000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const page = await opener(browser, srv.base)('/os', null, { seedOs: true });
  await page.waitForSelector('.os-dock', { timeout: 20000 });
  const titles = () => page.evaluate(() => [...document.querySelectorAll('.notes-item-title')].map((e) => e.textContent));
  const click = (selector, text) => page.evaluate((s, tx) => [...document.querySelectorAll(s)].find((b) => (b.getAttribute('aria-label') || b.textContent).trim() === tx).click(), selector, text);

  await t.test('Notes: search looks inside notes, pinned notes stay on top, notes can be duplicated', async () => {
    await page.evaluate(async () => {
      const { vfs } = await import('/js/os/vfs.js'); await vfs.init();
      const id = vfs.dir('Notes').id;
      await vfs.writeFile(id, 'Groceries.md', '# Groceries\nmilk and bread', 'text/markdown');
      await new Promise((r) => setTimeout(r, 20));
      await vfs.writeFile(id, 'Ideas.md', '# Ideas\nbuild a rocket', 'text/markdown');
      window.__os.desktop.launch('notes');
    });
    await page.waitForSelector('.notes-item');
    await sleep(500);
    assert.deepEqual(await titles(), ['Ideas', 'Groceries'], 'newest first');
    await page.type('.notes input[type="search"]', 'bread');
    await sleep(300);
    assert.deepEqual(await titles(), ['Groceries'], 'found by what is written inside, not just the title');
    await page.evaluate(() => { const i = document.querySelector('.notes input[type="search"]'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.evaluate(() => [...document.querySelectorAll('.notes-item')].find((b) => /Groceries/.test(b.textContent)).click());
    await sleep(300);
    await click('.notes-toolbar button', 'Pin note');
    await sleep(500);
    assert.deepEqual(await titles(), ['Groceries', 'Ideas'], 'the pinned note moved to the top');
    assert.equal(await page.evaluate(() => Boolean(document.querySelector('.notes-item svg'))), true, 'and shows a pin');
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('.notes-toolbar button')].some((b) => b.getAttribute('aria-label') === 'Unpin note')));
    await click('.notes-toolbar button', 'Duplicate note');
    await sleep(700);
    assert.ok((await titles()).includes('Groceries copy'), 'a copy was made');
    assert.equal(await page.evaluate(async () => { const { vfs } = await import('/js/os/vfs.js'); const n = vfs.list(vfs.dir('Notes').id).find((x) => x.name === 'Groceries copy.md'); return vfs.readText(n.id); }), '# Groceries\nmilk and bread');
  });

  await t.test('Calculator: the converter converts and the keypad comes back', async () => {
    await page.evaluate(() => window.__os.desktop.launch('calculator'));
    await page.waitForSelector('.calc-tools');
    await click('.calc-tools button', 'Convert');
    await page.waitForSelector('.calc-conv:not([hidden])');
    assert.equal(await page.evaluate(() => document.querySelector('.calc-keys').hidden), true);
    await page.evaluate(() => { const v = document.querySelector('.calc-conv input'); v.value = '5000'; v.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(await page.$eval('.calc-conv-out', (e) => e.textContent), '5 km', 'meters to kilometers by default');
    await page.select('.calc-conv select[aria-label="Kind of unit"]', 'Temperature');
    await page.select('.calc-conv select[aria-label="Convert from"]', '°C');
    await page.select('.calc-conv select[aria-label="Convert to"]', '°F');
    await page.evaluate(() => { const v = document.querySelector('.calc-conv input'); v.value = '100'; v.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(await page.$eval('.calc-conv-out', (e) => e.textContent), '212 °F');
    await page.evaluate(() => { const v = document.querySelector('.calc-conv input'); v.value = 'abc'; v.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(await page.$eval('.calc-conv-out', (e) => e.textContent), 'Enter a number');
    await click('.calc-tools button', 'Calculator');
    assert.equal(await page.evaluate(() => document.querySelector('.calc-keys').hidden), false);
    assert.deepEqual(page.problems, []);
  });
});
