'use strict';
/** Panic key: shortcut rules, hide and restore, the neutral tab title, media, and the backup key's Chromebook screen. Needs Chrome or Edge. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers');
const { chrome, sleep, COMBO, BACKUP, chord, state, panic, opener } = require('./panic-helpers');

test('panic key', { skip: chrome ? false : 'no Chrome found', timeout: 150000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const open = opener(browser, srv.base);

  await t.test('shortcut rules: it needs Ctrl, Alt or Meta, or an F key', async () => {
    const page = await open('/home');
    const r = await page.evaluate(async () => { const m = await import('/js/core/panic.js'); return { bare: m.validCombo('KeyX'), shift: m.validCombo('Shift+KeyX'), alt: m.validCombo('Alt+KeyX'), f9: m.validCombo('F9'), junk: m.validCombo('Alt+Key X!'), dup: m.validCombo('Alt+Alt+KeyX'), url1: m.validLeaveUrl('https://example.com/a'), url2: m.validLeaveUrl('javascript:alert(1)'), url3: m.validLeaveUrl('about:blank') }; });
    assert.deepEqual(r, { bare: false, shift: false, alt: true, f9: true, junk: false, dup: false, url1: true, url2: false, url3: true });
    await page.close();
  });

  await t.test('it is off by default', async () => {
    const page = await open('/home');
    const before = await state(page);
    await chord(page, COMBO);
    await chord(page, BACKUP);
    await sleep(200);
    assert.deepEqual(await state(page), before);
    await page.close();
  });

  await t.test('hide covers the page, swaps title and icon, and the same key brings it back', async () => {
    const page = await open('/home', panic());
    const before = await state(page);
    await chord(page, COMBO);
    await sleep(250);
    const hidden = await state(page);
    assert.deepEqual([hidden.cover, hidden.inert, hidden.title], [true, true, 'New Tab']);
    assert.notEqual(hidden.icon, before.icon, 'the real icon is gone');
    assert.match(hidden.icon, /^data:image\/svg\+xml/);
    await chord(page, COMBO);
    await sleep(300);
    assert.deepEqual(await state(page), before, 'everything is restored');
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('with a tab cloak on, hiding shows the cloak instead of a blank tab', async () => {
    const page = await open('/home', { ...panic(), 'cloak.config': { on: true, title: 'Homework', icon: 'notes', href: '' } });
    await chord(page, COMBO);
    await sleep(250);
    assert.equal((await state(page)).title, 'Homework');
    await chord(page, COMBO);
    await page.close();
  });

  await t.test('media is paused while hidden and resumed after', async () => {
    const page = await open('/home', panic());
    await page.evaluate(() => { const v = document.createElement('video'); window.__calls = []; Object.defineProperty(v, 'paused', { get: () => false }); v.pause = () => window.__calls.push('pause'); v.play = () => { window.__calls.push('play'); return Promise.resolve(); }; document.body.append(v); });
    await chord(page, COMBO);
    await sleep(200);
    await chord(page, COMBO);
    await sleep(200);
    assert.deepEqual(await page.evaluate(() => window.__calls), ['pause', 'play']);
    await page.close();
  });

  await t.test('the backup key shows a Chromebook-style desktop in full screen, and the same key brings the page back', async () => {
    const page = await open('/home', panic({ on: false, backup: true }));
    const before = await state(page);
    await chord(page, BACKUP);
    await sleep(300);
    const shown = await page.evaluate(() => {
      const c = document.querySelector('#awx-panic .cros');
      return c && { full: document.fullscreenElement?.id || null, apps: c.querySelectorAll('.cros-shelf .cros-app').length, time: c.querySelector('.cros-time').textContent, date: c.querySelector('.cros-date').textContent, closed: c.querySelector('.cros-bubble').hidden };
    });
    assert.ok(shown, 'the desktop is up');
    assert.equal(shown.full, 'awx-panic', 'full screen, so no browser bars show');
    assert.ok(shown.apps >= 5, 'apps on the shelf');
    assert.match(shown.time, /^\d{1,2}:\d{2}$/);
    assert.ok(shown.date, 'the date shows');
    assert.equal(shown.closed, true, 'the launcher starts closed');
    assert.equal((await state(page)).title, 'New Tab');
    await page.click('#awx-panic .cros-launcher');
    assert.equal(await page.$eval('#awx-panic .cros-bubble', (e) => e.hidden), false, 'the launcher opens');
    await chord(page, BACKUP);
    await sleep(300);
    assert.deepEqual(await state(page), before, 'everything is restored');
    assert.equal(await page.evaluate(() => document.fullscreenElement), null, 'full screen ends');
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('the other key switches screens and never shows the page in between', async () => {
    const page = await open('/home', panic({ backup: true }));
    const look = async () => { await sleep(250); return page.evaluate(() => { const c = document.getElementById('awx-panic'); return c ? (c.querySelector('.cros') ? 'cros' : 'blank') : 'page'; }); };
    await chord(page, COMBO);
    assert.equal(await look(), 'blank');
    await chord(page, BACKUP);
    assert.equal(await look(), 'cros');
    await chord(page, COMBO);
    assert.equal(await look(), 'blank');
    await chord(page, COMBO);
    assert.equal(await look(), 'page');
    await page.close();
  });
});
