'use strict';
/**
 * Desktop animations, bouncy (Settings > Appearance > Animations). Windows spring open, wind up before they close, fly
 * into their taskbar button when minimized and spring back out, and spring between sizes when maximized. Taskbar buttons
 * keep their element between paints, pop in when new and hop when their app opens. Start's tiles pop in one after another
 * and Start slides away. Menus, notifications and desktop icons spring. A device that asks for less motion, or AWprox's
 * own Animations switch, turns all of it off. Needs Chrome or Edge; skipped otherwise.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { startTestServer, gotoApp } = require('./helpers');

const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
const SPRING = /linear\(/;

test('desktop animations', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]); // this PC asks every page for less motion
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'Sam', avatarColor: 10, mode: 'guest', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: Date.now() }));
    localStorage.setItem('awx.os.welcomed', 'true');
    localStorage.removeItem('awx.os.session');
  });
  await gotoApp(page, srv.base, '/os', { waitUntil: 'networkidle2' });
  await page.waitForSelector('.os-dock-item[data-app="notes"]', { timeout: 20000 });

  const anims = (sel) => page.$$eval(sel, (els) => els.map((el) => ({ name: getComputedStyle(el).animationName, delay: parseFloat(getComputedStyle(el).animationDelay) })));
  const openWin = async (app) => {
    await page.evaluate((a) => window.__os.desktop.launch(a), app);
    await page.waitForFunction((a) => window.__os.desktop.wm.byApp(a).some((w) => w.el.classList.contains('shown')), { timeout: 10000 }, app);
  };
  const closeAll = async () => {
    await page.evaluate(() => { const { wm } = window.__os.desktop; for (const w of wm.list) wm.close(w.id); });
    await page.waitForFunction(() => !document.querySelector('.wm-win'), { timeout: 3000 });
  };

  await t.test('desktop icons and taskbar buttons pop in, one after another, when the desktop first shows', async () => {
    const icons = await anims('.os-icons .dicon');
    assert.ok(icons.length >= 4 && icons.every((a) => a.name === 'icon-pop'), JSON.stringify(icons));
    assert.ok(icons[3].delay > icons[0].delay, 'icons pop one after another');
    const dock = await anims('.os-dock-item');
    assert.ok(dock.length >= 4 && dock.every((a) => a.name === 'dock-pop'), JSON.stringify(dock));
    assert.ok(dock[3].delay > dock[0].delay, 'taskbar buttons pop one after another');
  });

  await t.test('windows spring open, wind up as they close, and fly into their taskbar button and back', async () => {
    await openWin('notes');
    const opened = await page.evaluate(() => { const s = getComputedStyle(window.__os.desktop.wm.byApp('notes')[0].el); return { timing: s.transitionTimingFunction, durations: s.transitionDuration }; });
    assert.match(opened.timing, SPRING, 'opening springs');
    assert.ok(Math.max(...opened.durations.split(',').map(parseFloat)) >= 0.45, `long enough to see the bounce: ${opened.durations}`);

    const min = await page.evaluate(() => {
      const win = window.__os.desktop.wm.byApp('notes')[0];
      const r = win.el.getBoundingClientRect();
      const b = document.querySelector('.os-dock-item[data-app="notes"]').getBoundingClientRect();
      win.el.querySelector('.wm-btn.min').click();
      const to = ['--to-x', '--to-y'].map((v) => parseFloat(win.el.style.getPropertyValue(v)));
      return { landX: r.left + r.width / 2 + to[0], landY: r.top + r.height / 2 + to[1], btnX: b.left + b.width / 2, btnY: b.top + b.height / 2, name: getComputedStyle(win.el).animationName };
    });
    assert.ok(Math.abs(min.landX - min.btnX) < 2 && Math.abs(min.landY - min.btnY) < 2, `lands on its taskbar button: ${JSON.stringify(min)}`);
    assert.equal(min.name, 'win-minimize', 'winds up, then swoops into the taskbar');
    await page.waitForFunction(() => window.__os.desktop.wm.byApp('notes')[0].el.classList.contains('min'), { timeout: 3000 });

    const restored = await page.evaluate(() => {
      document.querySelector('.os-dock-item[data-app="notes"]').click();
      return window.__os.desktop.wm.byApp('notes')[0].el.getAnimations().some((a) => a.id === 'win-restore');
    });
    assert.equal(restored, true, 'springs back out of its taskbar button');

    const turned = await page.evaluate(async () => {
      const el = window.__os.desktop.wm.byApp('notes')[0].el;
      await new Promise((r) => setTimeout(r, 600)); // the spring above has settled
      el.querySelector('.wm-btn.min').click();
      el.getAnimations().find((a) => a.animationName === 'win-minimize').currentTime = 250; // partway to the taskbar
      document.querySelector('.os-dock-item[data-app="notes"]').click();
      const back = el.getAnimations().find((a) => a.id === 'win-restore');
      return back ? new DOMMatrix(back.effect.getKeyframes()[0].transform).a : null;
    });
    assert.ok(turned > 0.2 && turned < 0.99, `restored on its way down, it turns back from where it is: ${turned}`);

    const closing = await page.evaluate(() => { const el = window.__os.desktop.wm.byApp('notes')[0].el; el.querySelector('.wm-btn.close').click(); return el.getAnimations().map((a) => a.id || a.animationName); });
    assert.ok(closing.includes('win-close') && !closing.includes('win-restore'), `winds up, then shrinks away, even while still springing back: ${closing}`);
    await page.waitForFunction(() => !document.querySelector('.wm-win'), { timeout: 3000 });
  });

  await t.test('maximize and restore spring between the two sizes', async () => {
    await openWin('notes');
    const flips = await page.evaluate(async () => {
      const el = window.__os.desktop.wm.byApp('notes')[0].el;
      const flip = () => el.getAnimations().some((a) => a.id === 'win-flip');
      el.querySelector('.wm-btn.max').click();
      const grow = flip();
      await new Promise((r) => setTimeout(r, 700));
      el.querySelector('.wm-btn.max').click();
      return { grow, shrink: flip(), maximized: el.classList.contains('maximized') };
    });
    assert.deepEqual(flips, { grow: true, shrink: true, maximized: false });
    await closeAll();
  });

  await t.test('taskbar buttons stay put between paints, pop in when new and hop when their app opens', async () => {
    const kept = await page.evaluate(() => {
      document.querySelector('.os-dock-item[data-app="notes"]').kept = true;
      window.__os.desktop.renderDock();
      return document.querySelector('.os-dock-item[data-app="notes"]').kept === true;
    });
    assert.equal(kept, true, 'a repaint keeps the button, so its transitions can play');

    await openWin('about'); // not pinned: its button is new
    assert.deepEqual(await anims('.os-dock-item[data-app="about"]'), [{ name: 'dock-pop', delay: 0 }], 'a new button pops in at once');

    await openWin('notes');
    const hop = await page.$eval('.os-dock-item[data-app="notes"]', (el) => ({ cls: el.classList.contains('bounce'), name: getComputedStyle(el.querySelector('.app-tile')).animationName }));
    assert.deepEqual(hop, { cls: true, name: 'dock-bounce' }, 'a pinned app hops as it opens');
    await closeAll();
  });

  await t.test("Start's tiles pop in one after another, and Start slides away when it closes", async () => {
    await page.click('.os-dock-launcher');
    await page.waitForSelector('.os-l-grid .os-l-app');
    const tiles = await anims('.os-l-grid .os-l-app');
    assert.ok(tiles.length >= 4 && tiles.every((a) => a.name === 'tile-pop'), JSON.stringify(tiles));
    assert.ok(tiles[3].delay > tiles[0].delay, 'one after another');
    const shut = await page.evaluate(() => {
      document.querySelector('.os-l-search').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const l = document.querySelector('.os-launcher');
      return { hidden: l.hidden, closing: l.classList.contains('closing') };
    });
    assert.deepEqual(shut, { hidden: false, closing: true }, 'Start stays a moment to slide away');
    await page.waitForFunction(() => document.querySelector('.os-launcher').hidden, { timeout: 3000 });
  });

  await t.test('menus, notifications and desktop icons spring', async () => {
    await page.mouse.click(1200, 700, { button: 'right' }); // the empty desktop, near the corner, so the menu is moved to fit
    await page.waitForSelector('.menu');
    const menu = await page.$eval('.menu', (el) => {
      const s = getComputedStyle(el); // its box from left/top: getBoundingClientRect would measure it mid-spring, scaled
      return { name: s.animationName, timing: s.animationTimingFunction, origin: s.transformOrigin.split(' ').map(parseFloat), pointer: [1200 - parseFloat(s.left), 700 - parseFloat(s.top)],
        right: parseFloat(s.left) + el.offsetWidth, bottom: parseFloat(s.top) + el.offsetHeight, screen: [innerWidth, innerHeight] };
    });
    assert.ok(menu.right <= menu.screen[0] - 7 && menu.bottom <= menu.screen[1] - 7, `fits on screen once it has grown: ${JSON.stringify(menu)}`);
    assert.equal(menu.name, 'menu-pop');
    assert.match(menu.timing, SPRING);
    assert.ok(Math.abs(menu.origin[0] - menu.pointer[0]) < 1 && Math.abs(menu.origin[1] - menu.pointer[1]) < 1, `grows out of the pointer: ${JSON.stringify(menu)}`);
    await page.keyboard.press('Escape');

    await page.evaluate(() => window.__os.desktop.notify({ title: 'Hello', body: 'Springy' }));
    const note = await page.$eval('.os-toast', (el) => ({ name: getComputedStyle(el).animationName, timing: getComputedStyle(el).animationTimingFunction }));
    assert.equal(note.name, 'toast-slide');
    assert.match(note.timing, SPRING);
    await page.evaluate(async () => (await import('/js/core/ui.js')).toast('Saved'));
    assert.match(await page.$eval('.toast', (el) => getComputedStyle(el).animationTimingFunction), SPRING);

    const hop = await page.$eval('.dicon[data-key="app:notes"]', (el) => {
      el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      return { cls: el.classList.contains('launch'), name: getComputedStyle(el.firstElementChild).animationName };
    });
    assert.deepEqual(hop, { cls: true, name: 'icon-launch' }, 'a desktop icon hops as it opens');
    await page.waitForFunction(() => window.__os.desktop.wm.byApp('notes').length === 1, { timeout: 10000 });
    await closeAll();
  });

  await t.test('less motion on the device, or the Animations switch off, turns all of it off', async () => {
    const check = async () => {
      await openWin('notes');
      const r = await page.evaluate(() => {
        const { desktop } = window.__os;
        const el = desktop.wm.byApp('notes')[0].el;
        el.querySelector('.wm-btn.max').click();
        const tile = getComputedStyle(document.querySelector('.os-dock-item[data-app="notes"] .app-tile'));
        desktop.openLauncher();
        const tiles = getComputedStyle(document.querySelector('.os-l-grid .os-l-app')).animationName;
        desktop.closeLauncher();
        return { flip: el.getAnimations().some((a) => a.id === 'win-flip'), hop: parseFloat(tile.animationDuration) >= 0.01, tiles, startHidden: document.querySelector('.os-launcher').hidden };
      });
      await closeAll();
      return r;
    };
    const off = { flip: false, hop: false, tiles: 'none', startHidden: true };
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.waitForFunction(() => document.documentElement.classList.contains('reduce-motion'));
    assert.deepEqual(await check(), off, 'the device asks for less motion');
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    await page.evaluate(async () => (await import('/js/core/prefs.js')).prefs.set('appearance.animations', false));
    await page.waitForFunction(() => document.documentElement.classList.contains('reduce-motion'));
    assert.deepEqual(await check(), off, 'the Animations switch is off');
    await page.evaluate(async () => (await import('/js/core/prefs.js')).prefs.set('appearance.animations', true));
  });
});
