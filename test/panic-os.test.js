'use strict';
/** Panic key inside the OS, the close and leave actions, and the settings recorder. Needs Chrome or Edge. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers');
const { chrome, sleep, COMBO, chord, state, panic, opener } = require('./panic-helpers');

test('panic key: OS apps, close, leave and the recorder', { skip: chrome ? false : 'no Chrome found', timeout: 150000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const open = opener(browser, srv.base);

  await t.test('pressed inside an OS app, the whole desktop goes blank', async () => {
    const page = await open('/os', panic(), { seedOs: true });
    await page.waitForSelector('.os-dock', { timeout: 20000 });
    await page.evaluate(() => window.__os.desktop.launch('updates'));
    await page.waitForSelector('iframe[title="Update log"]');
    const frame = await (await page.$('iframe[title="Update log"]')).contentFrame();
    await frame.waitForSelector('.up-item');
    await frame.click('body');
    await chord(page, COMBO);
    await sleep(300);
    assert.equal((await state(page)).cover, true, 'the top window is covered');
    assert.equal(await frame.evaluate(() => Boolean(document.getElementById('awx-panic'))), false, 'not just the app');
    await chord(page, COMBO);
    await sleep(300);
    assert.equal((await state(page)).cover, false);
    await page.close();
  });

  await t.test('leave replaces the tab with the chosen page', async () => {
    const page = await open('/home', panic({ action: 'leave', url: `${srv.base}/updates` }));
    await chord(page, COMBO);
    await page.waitForFunction(() => location.pathname === '/updates', { timeout: 8000 });
    await page.close();
  });

  await t.test('close shuts a tab that a page opened', async () => {
    const page = await open('/home', panic({ action: 'close' }));
    // Only "/" can be opened as a page of its own. (A tab opened from an app copies this tab's session, so it shows the
    // same app inside the XDS Global page; either way the panic key is there.) Not the opener's exact address: Chrome
    // never lets a tab opened at its opener's own address close itself.
    const target = browser.waitForTarget((x) => x.opener() !== null && x.url() === `${srv.base}/?tab=1`, { timeout: 8000 });
    await page.evaluate(() => window.open('/?tab=1'));
    const popup = await (await target).page();
    await popup.waitForFunction(() => typeof window.__awxPanic === 'function' && document.documentElement.dataset.view, { timeout: 15000 });
    await chord(popup, COMBO).catch(() => {}); // the tab closes while the key is still being released
    await sleep(800);
    assert.equal(popup.isClosed(), true, 'the opened tab closed');
    await page.close();
  });

  await t.test('the settings panel records a new shortcut and rejects a bare key', async () => {
    const page = await open('/home', panic());
    await page.evaluate(async () => { const m = await import('/js/ui/panic-ui.js'); const p = m.panicPanel(); p.id = 'panel'; document.body.prepend(p); });
    const combo = () => page.evaluate(() => JSON.parse(localStorage.getItem('awx.prefs.v1'))['panic.config'].combo);
    await page.click('#panel .panic-combo');
    await page.keyboard.press('KeyJ');
    await sleep(150);
    assert.equal(await combo(), 'Alt+Shift+KeyX', 'a bare key is not accepted');
    await chord(page, ['Control', 'KeyJ']);
    await sleep(200);
    assert.equal(await combo(), 'Ctrl+KeyJ');
    assert.equal(await page.$eval('#panel .panic-combo', (e) => e.textContent), 'Ctrl+J');
    await chord(page, ['Control', 'KeyJ']);
    await sleep(250);
    assert.equal((await state(page)).cover, true, 'the new shortcut works');
    await chord(page, ['Control', 'KeyJ']);
    const backup = () => page.evaluate(() => JSON.parse(localStorage.getItem('awx.prefs.v1'))['panic.config'].backupCombo);
    await page.click('#panel .panic-backup-combo');
    await chord(page, ['Control', 'KeyJ']);
    await sleep(150);
    assert.equal(await backup(), 'Alt+Shift+KeyC', "the panic key's shortcut is not taken twice");
    await chord(page, ['Control', 'KeyK']);
    await sleep(200);
    assert.equal(await backup(), 'Ctrl+KeyK');
    assert.equal(await page.$eval('#panel .panic-backup-combo', (e) => e.textContent), 'Ctrl+K');
    assert.deepEqual(page.problems, []);
    await page.close();
  });
});
