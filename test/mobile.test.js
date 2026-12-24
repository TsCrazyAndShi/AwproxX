'use strict';
/** Phones: one full-screen OS app at a time, a tap opens an icon, the side menus slide in, and no page scrolls sideways. Needs Chrome or Edge. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, chrome, sleep } = require('./staff-ui-helpers');
const { gotoApp } = require('./helpers');

test('phone layout', { skip: chrome ? false : 'no Chrome found', timeout: 240000 }, async (t) => {
  const { KnownDevices } = require('puppeteer-core');
  const { make, browser, srv, people } = await setup(t);
  await make('olive', 'owner');
  const phone = async (path) => {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    page.problems = [];
    page.on('pageerror', (e) => page.problems.push(e.message));
    await page.emulate(KnownDevices['iPhone 13']);
    await page.setCookie(...[...people.olive.c.jar].map(([name, value]) => ({ name, value, url: srv.base })));
    await page.evaluateOnNewDocument(() => {
      localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'Sam', avatarColor: 10, mode: 'account', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0 }));
      localStorage.setItem('awx.os.welcomed', 'true');
    });
    await gotoApp(page, srv.base, path, { waitUntil: 'networkidle2' });
    const close = page.close.bind(page);
    page.close = () => close().then(() => ctx.close());
    return page;
  };
  const rectOf = (page, sel) => page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), width: Math.round(r.width) }; });

  await t.test('no page scrolls sideways', async () => {
    for (const path of ['/', '/home', '/os', '/awprox', '/ai', '/cloud', '/updates', '/admin']) {
      const page = await phone(path);
      const [scroll, width] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      assert.ok(scroll <= width, `${path}: ${scroll} > ${width}`);
      assert.deepEqual(page.problems, [], path);
      await page.close();
    }
  });

  await t.test('OS apps fill the screen and cannot be dragged, then act like windows again on a big screen', async () => {
    const page = await phone('/os');
    await page.waitForFunction(() => window.__os?.desktop, { timeout: 20000 });
    await page.evaluate(() => window.__os.desktop.launch('settings'));
    await page.waitForSelector('.wm-win.active .set-side');
    // Windows grow in from 97% over 160 ms: measure once that has finished.
    await page.waitForFunction(() => { const s = getComputedStyle(document.querySelector('.wm-win.active')); return s.transform === 'none' && s.opacity === '1'; }, { timeout: 3000 });
    const before = await rectOf(page, '.wm-win.active');
    const width = await page.evaluate(() => innerWidth);
    assert.deepEqual([before.left, before.width], [0, width], 'full width');
    assert.equal(await page.$eval('.wm-win.active .wm-btn.max', (e) => getComputedStyle(e).display), 'none');
    assert.ok((await rectOf(page, '.wm-win.active .set-side')).right <= width, 'Settings fits inside');
    const bar = await rectOf(page, '.wm-win.active .wm-bar');
    await page.mouse.move(bar.left + 60, bar.top + 20);
    await page.mouse.down();
    await page.mouse.move(bar.left + 160, bar.top + 220, { steps: 5 });
    await page.mouse.up();
    assert.deepEqual(await rectOf(page, '.wm-win.active'), before, 'dragging does nothing');
    await page.setViewport({ width: 1280, height: 800, isMobile: true, hasTouch: true, deviceScaleFactor: 3 }); // same flags, so no reload
    await sleep(300);
    assert.ok((await rectOf(page, '.wm-win.active')).width < 1280, 'a normal window again');
    await page.close();
  });

  await t.test('in Files one tap opens a folder, and a quick second tap does not open what is inside it', async () => { // iPhones send no double-click
    const page = await phone('/os');
    await page.waitForFunction(() => window.__os?.desktop, { timeout: 20000 });
    await page.evaluate(async () => {
      const { vfs } = await import('/js/os/vfs.js'); await vfs.init();
      const outer = await vfs.mkdir('root', 'AAA'); await vfs.mkdir(outer.id, 'BBB'); // each the first row of its folder
      window.__os.desktop.launch('files');
    });
    const first = '.wm-win.active .fm-row';
    await page.waitForFunction((s) => document.querySelector(s)?.textContent.includes('AAA') && getComputedStyle(document.querySelector('.wm-win.active')).transform === 'none', { timeout: 5000 }, first);
    const row = await rectOf(page, first);
    for (const taps of [1, 2]) {
      for (let i = 0; i < taps; i++) await page.touchscreen.tap(row.left + 80, row.top + 12);
      await page.waitForFunction((s) => document.querySelector(s)?.textContent.includes('BBB'), { timeout: 3000 }, first);
      await sleep(800);
      assert.match(await page.$eval('.wm-win.active .wm-title', (e) => e.textContent), /AAA$/, `${taps} tap(s)`);
      await (await page.$('.wm-win.active [aria-label="Up one folder"]')).tap();
      await page.waitForFunction((s) => document.querySelector(s)?.textContent.includes('AAA'), { timeout: 3000 }, first);
      await sleep(800);
    }
    await page.close();
  });

  await t.test('one tap opens a desktop icon, once', async () => {
    const page = await phone('/os');
    await page.waitForFunction(() => window.__os?.desktop, { timeout: 20000 });
    const notes = await page.evaluateHandle(() => [...document.querySelectorAll('.dicon')].find((d) => /Notes/.test(d.textContent)));
    await notes.tap();
    await page.waitForFunction(() => window.__os.desktop.wm.list.some((w) => w.appId === 'notes'), { timeout: 5000 });
    await sleep(800);
    assert.equal(await page.evaluate(() => window.__os.desktop.wm.list.filter((w) => w.appId === 'notes').length), 1);
    const dock = await rectOf(page, '.os-dock');
    assert.ok(dock.left >= 0 && dock.right <= await page.evaluate(() => innerWidth), 'the dock stays on screen');
    await page.close();
  });

  await t.test('Cloud Gaming hides its side menu behind the menu button', async () => {
    const page = await phone('/cloud');
    await page.waitForSelector('.hub-menu');
    assert.ok((await rectOf(page, '.hub-side')).right <= 0, 'hidden at first');
    await page.click('.hub-menu');
    await page.waitForFunction(() => document.querySelector('.hub-side').getBoundingClientRect().left >= 0, { timeout: 3000 });
    await page.close();
  });
});
