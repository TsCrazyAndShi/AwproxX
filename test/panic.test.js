'use strict';
/** Panic key: shortcut rules, hide and restore, the neutral tab title, media, and the settings recorder. Needs Chrome or Edge. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers');
const { chrome, sleep, COMBO, chord, state, panic, opener } = require('./panic-helpers');

test('panic key', { skip: chrome ? false : 'no Chrome found', timeout: 150000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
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
});
