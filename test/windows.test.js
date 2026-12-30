'use strict';
/**
 * Windows of AWprox OS (public/js/os/wm.js, wm-tools.js) with a real mouse and keyboard: resizing from any edge, snapping to halves and
 * quarters, the menu of layouts, the choice for the other half, all windows at a glance, the switcher, the title bar's menu, and what
 * a restart brings back. Needs Chrome or Edge; skipped otherwise.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { osServer, chrome, sleep } = require('./os-helpers');

test('AWprox OS windows', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const { open } = await osServer(t);
  const win = (page, app) => page.evaluate((a) => { const w = window.__os.desktop.wm.byApp(a)[0]; const r = w.el.getBoundingClientRect(); return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), snap: w.state.snap, max: w.state.maximized, min: w.state.minimized, active: window.__os.desktop.wm.activeId === w.id }; }, app);
  const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 2, `${what}: ${a}, expected about ${b}`);

  await t.test('resizing from an edge or a corner follows the pointer, and the other edges stay', async () => {
    const page = await open();
    await page.launch('notes');
    for (const [handle, dx, dy] of [['e', 60, 0], ['s', 0, 40], ['w', -50, 0], ['n', 0, -30], ['se', -40, -20], ['nw', 30, 20]]) {
      const before = await win(page, 'notes');
      const at = await page.box(`.wm-rs-${handle}`);
      await page.drag(at, { x: at.x + dx, y: at.y + dy });
      await sleep(80);
      const after = await win(page, 'notes');
      near(after.left, before.left + (handle.includes('w') ? dx : 0), `${handle}: left`);
      near(after.right, before.right + (handle.includes('e') ? dx : 0), `${handle}: right`);
      near(after.top, before.top + (handle.includes('n') ? dy : 0), `${handle}: top`);
      near(after.bottom, before.bottom + (handle.includes('s') ? dy : 0), `${handle}: bottom`);
    }
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('dragged to the side a window takes the half, the other half is offered to the other windows, and pulled away it gets its own size back', async () => {
    const page = await open();
    await page.launch('files'); await page.launch('notes');
    const own = await win(page, 'notes');
    const area = await page.evaluate(() => window.__os.desktop.bounds());
    const title = await page.box('.wm-win.active .wm-title');
    await page.mouse.move(title.x, title.y); await page.mouse.down(); await page.mouse.move(400, 300, { steps: 5 }); await page.mouse.move(2, 400, { steps: 5 });
    assert.equal(await page.$eval('.wm-snap', (e) => e.hidden), false, 'shows where it would go');
    await page.mouse.up();
    await page.waitForSelector('.wm-assist .wm-card');
    let w = await win(page, 'notes');
    assert.deepEqual([w.snap, w.left, w.right, w.bottom], ['left', 0, area.right / 2, area.bottom]);
    await page.click('.wm-assist .wm-card');
    w = await win(page, 'files');
    assert.deepEqual([w.snap, w.left, w.right, w.active], ['right', area.right / 2, area.right, true]);
    // The desktop gets narrower: both still have their halves.
    await page.setViewport({ width: 1100, height: 700 });
    await sleep(200);
    assert.deepEqual([(await win(page, 'notes')).right, (await win(page, 'files')).left, (await win(page, 'files')).right], [550, 550, 1100]);
    await page.setViewport({ width: 1280, height: 800 });
    await sleep(200);
    await page.evaluate(() => { const { wm } = window.__os.desktop; wm.focus(wm.byApp('notes')[0].id); });
    const t2 = await page.box('.wm-win.active .wm-title');
    await page.drag(t2, { x: 500, y: 260 });
    w = await win(page, 'notes');
    assert.equal(w.snap, '');
    near(w.right - w.left, own.right - own.left, 'its own width');
    near(w.bottom - w.top, own.bottom - own.top, 'its own height');
    await page.close();
  });

  await t.test('near a corner it takes the quarter, at the top the whole desktop, and the taskbar docks to the edge meanwhile', async () => {
    const page = await open();
    await page.launch('notes');
    const area = await page.evaluate(() => window.__os.desktop.bounds());
    const title = await page.box('.wm-win.active .wm-title');
    await page.drag(title, { x: 1279, y: 20 });
    let w = await win(page, 'notes');
    assert.deepEqual([w.snap, w.left, w.top, w.right, w.bottom], ['top-right', area.right / 2, 0, area.right, Math.round(area.bottom / 2)]);
    const t2 = await page.box('.wm-win.active .wm-title');
    await page.drag(t2, { x: 600, y: 1 });
    w = await win(page, 'notes');
    const bar = await page.box('.os-dock-wrap');
    assert.deepEqual([w.max, w.left, w.right, w.bottom], [true, 0, 1280, bar.top]);
    assert.deepEqual([bar.left, bar.right, bar.bottom], [0, 1280, 800], 'the taskbar is docked');
    await page.evaluate(() => { const { wm } = window.__os.desktop; wm.maximize(wm.active.id, false); });
    await sleep(300);
    assert.ok((await page.box('.os-dock-wrap')).bottom < 800, 'and floats again');
    await page.close();
  });

  await t.test('the keyboard: arrows snap, maximize and minimize; the menu of layouts; close', async () => {
    const page = await open();
    await page.launch('notes');
    const press = async (key) => { await page.chord('Alt', key); await sleep(60); return win(page, 'notes'); };
    assert.equal((await press('ArrowLeft')).snap, 'left');
    assert.equal((await press('ArrowUp')).snap, 'top-left');
    assert.equal((await press('ArrowRight')).snap, 'top-right');
    assert.equal((await press('ArrowDown')).snap, 'right');
    assert.equal((await press('ArrowLeft')).snap, '', 'back to its own place');
    assert.equal((await press('ArrowUp')).max, true);
    assert.equal((await press('ArrowDown')).max, false);
    await page.chord('Alt', 'KeyZ');
    await page.waitForSelector('.wm-layouts');
    assert.ok(await page.evaluate(() => document.activeElement.closest('.wm-layouts')), 'the menu has the keyboard');
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight'); // halves, two thirds and a third, thirds
    await page.keyboard.press('Enter');
    assert.equal((await win(page, 'notes')).snap, 'third-1');
    assert.equal((await press('ArrowDown')).snap, '');
    assert.equal((await press('ArrowDown')).min, true);
    await page.click('.os-dock-item[data-app="notes"]');
    assert.equal((await win(page, 'notes')).min, false);
    await page.chord('Alt', 'KeyW');
    assert.equal(await page.evaluate(() => window.__os.desktop.wm.list.length), 0);
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('resting on the maximize button offers layouts', async () => {
    const page = await open();
    await page.launch('notes');
    const max = await page.box('.wm-win.active .wm-btn.max');
    await page.mouse.move(max.x, max.y);
    await page.waitForSelector('.wm-layouts');
    await page.click('.wm-layouts button[aria-label="Snap to the right two thirds"]');
    const area = await page.evaluate(() => window.__os.desktop.bounds());
    const w = await win(page, 'notes');
    assert.deepEqual([w.snap, w.left, w.right], ['wide-right', Math.round(area.right / 3), area.right]);
    assert.equal(await page.$('.wm-layouts'), null, 'and is gone');
    await page.close();
  });

  await t.test('all windows at a glance: every one shows whole, and the chosen one comes to the front', async () => {
    const page = await open();
    for (const a of ['files', 'notes', 'terminal', 'about']) await page.launch(a);
    await page.evaluate(() => { const { wm } = window.__os.desktop; wm.minimize(wm.byApp('about')[0].id); });
    await page.click('.os-dock-view');
    await page.waitForSelector('.wm-view');
    const cards = await page.$$eval('.wm-view', (e) => e.map((x) => { const r = x.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }));
    assert.equal(cards.length, 3);
    for (const [i, a] of cards.entries()) {
      assert.ok(a[0] >= 0 && a[1] >= 0 && a[2] <= 1280 && a[3] <= 800, `on the screen: ${a}`);
      for (const b of cards.slice(i + 1)) assert.ok(a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1], 'no two overlap');
    }
    assert.equal(await page.$eval('.wm-away', (e) => e.textContent), 'About', 'the minimized one is offered below');
    await page.click('.wm-view-pick[aria-label^="Files"]');
    assert.equal((await win(page, 'files')).active, true);
    assert.equal(await page.$('.wm-view'), null);
    assert.equal(await page.evaluate(() => window.__os.desktop.wm.list.some((w) => w.el.style.transform || w.el.inert)), false, 'the windows are themselves again');
    // Esc changes nothing, and a window can be closed from here.
    await page.chord('Alt', 'KeyO');
    await page.waitForSelector('.wm-view');
    await page.keyboard.press('Escape');
    assert.deepEqual([await page.$('.wm-view'), (await win(page, 'files')).active], [null, true]);
    await page.chord('Alt', 'KeyO');
    await page.waitForSelector('.wm-view');
    await page.evaluate(() => document.querySelector('.wm-view-x[aria-label="Close window: Terminal"]').click());
    await page.waitForFunction(() => document.querySelectorAll('.wm-view').length === 2);
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('the taskbar ends the glance at all windows: running, new and minimized apps', async () => {
    const page = await open();
    for (const a of ['files', 'notes']) await page.launch(a);
    const glance = async (app) => {
      await page.chord('Alt', 'KeyO');
      await page.waitForSelector('.wm-view');
      await page.click(`.os-dock-item[data-app="${app}"]`);
      await page.waitForFunction((a) => window.__os.desktop.wm.byApp(a).length, {}, app);
      await sleep(120);
      return page.evaluate(() => ({ left: document.querySelectorAll('.wm-view, .wm-shade').length, bent: window.__os.desktop.wm.list.some((w) => w.el.style.transform || w.el.inert), front: window.__os.desktop.wm.active?.appId }));
    };
    assert.deepEqual(await glance('files'), { left: 0, bent: false, front: 'files' });
    assert.deepEqual(await glance('settings'), { left: 0, bent: false, front: 'settings' });
    assert.deepEqual(await glance('settings'), { left: 0, bent: false, front: 'files' }, 'a second click on the one in front minimizes it, as ever');
    // A title that changes meanwhile ends nothing.
    await page.chord('Alt', 'KeyO');
    await page.waitForSelector('.wm-view');
    await page.evaluate(() => { const { wm } = window.__os.desktop; wm.setTitle(wm.list[0], 'Another title'); });
    assert.ok(await page.$('.wm-view'));
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('the offer for the other half leaves nothing behind that takes a later Esc', async () => {
    const page = await open();
    for (const a of ['files', 'notes']) await page.launch(a);
    await page.evaluate(() => {
      const { wm, tools } = window.__os.desktop;
      window.__esc = 0; document.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.__esc++; });
      tools.assist(wm.list[0], 'left'); tools.assist(wm.list[0], 'top-left'); // a quarter has no other half
    });
    assert.equal(await page.$('.wm-assist'), null);
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => window.__esc), 1);
    await page.close();
  });

  await t.test('Alt and ` go through the windows, the last used first; the one shown when Alt is let go counts', async () => {
    const page = await open();
    for (const a of ['files', 'notes', 'terminal']) await page.launch(a);
    await page.keyboard.down('Alt'); await page.keyboard.press('Backquote');
    assert.equal(await page.$eval('.wm-switch .on', (e) => e.textContent), 'Notes');
    await page.keyboard.press('Backquote'); await page.keyboard.up('Alt');
    assert.equal((await win(page, 'files')).active, true);
    assert.equal(await page.$('.wm-switch'), null);
    // Alt may be let go in another program, which nobody tells the page: the switcher does not stay, and nothing is chosen.
    await page.keyboard.down('Alt'); await page.keyboard.press('Backquote');
    assert.ok(await page.$('.wm-switch'));
    await page.evaluate(() => { document.hasFocus = () => false; window.dispatchEvent(new Event('blur')); });
    await page.waitForFunction(() => !document.querySelector('.wm-switch'));
    assert.equal((await win(page, 'files')).active, true);
    await page.keyboard.up('Alt');
    await page.close();
  });

  await t.test('the title bar\'s menu keeps a window on top and moves it with the arrow keys', async () => {
    const page = await open();
    await page.launch('files'); await page.launch('calculator');
    const pick = async (label) => { const at = await page.box('.wm-win.active .wm-icon'); await page.mouse.click(at.x, at.y, { button: 'right' }); await page.waitForSelector('.menu'); await page.evaluate((l) => [...document.querySelectorAll('.menu [role=menuitem]')].find((b) => b.textContent.startsWith(l)).click(), label); };
    await pick('Always on top');
    await page.evaluate(() => { const { wm } = window.__os.desktop; wm.focus(wm.byApp('files')[0].id); });
    const order = await page.evaluate(() => { const { wm } = window.__os.desktop; return ['calculator', 'files'].map((a) => Number(wm.byApp(a)[0].el.style.zIndex)); });
    assert.ok(order[0] > order[1], 'the calculator stays above the window in front');
    const before = await win(page, 'files');
    await pick('Move with the arrow keys');
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowDown'); await page.chord('Shift', 'ArrowRight');
    await page.keyboard.press('Enter');
    let after = await win(page, 'files');
    assert.deepEqual([after.left - before.left, after.top - before.top], [36, 32]);
    await pick('Move with the arrow keys');
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Escape');
    after = await win(page, 'files');
    assert.equal(after.left - before.left, 36, 'Esc undoes it');
    await page.close();
  });

  await t.test('"Show the desktop" puts every window away and brings them back', async () => {
    const page = await open();
    for (const a of ['files', 'notes', 'terminal']) await page.launch(a);
    await page.evaluate(() => { const { wm } = window.__os.desktop; wm.focus(wm.byApp('files')[0].id); });
    const stack = () => page.evaluate(() => window.__os.desktop.wm.stack.map((w) => w.appId));
    assert.deepEqual(await stack(), ['files', 'terminal', 'notes']);
    await page.chord('Alt', 'KeyD');
    assert.deepEqual([(await win(page, 'files')).min, (await win(page, 'notes')).min], [true, true]);
    await page.chord('Alt', 'KeyD');
    assert.deepEqual([(await win(page, 'files')).min, (await win(page, 'notes')).min], [false, false]);
    assert.deepEqual(await stack(), ['files', 'terminal', 'notes'], 'one above the other as they were');
    await page.close();
  });

  await t.test('a restart brings back what was open: snapped, maximized and on top as it was', async () => {
    const page = await open();
    await page.launch('files'); await page.launch('notes'); await page.launch('calculator');
    await page.evaluate(() => { const { wm } = window.__os.desktop; wm.snap(wm.byApp('files')[0], 'left'); wm.maximize(wm.byApp('notes')[0].id, true); wm.setOnTop(wm.byApp('calculator')[0].id, true); window.__os.desktop.saveSession(); });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__os?.desktop?.wm.list.length === 3, { timeout: 20000 });
    await sleep(300);
    assert.deepEqual([(await win(page, 'files')).snap, (await win(page, 'notes')).max], ['left', true]);
    assert.equal(await page.evaluate(() => window.__os.desktop.wm.byApp('calculator')[0].state.top), true);
    // The maximized one still knows the size it had.
    await page.evaluate(() => { const { wm } = window.__os.desktop; wm.maximize(wm.byApp('notes')[0].id, false); });
    const w = await win(page, 'notes');
    assert.ok(w.right - w.left < 1000 && w.right - w.left > 400, `${w.right - w.left} wide`);
    assert.deepEqual(page.problems, []);
    await page.close();
  });
});
