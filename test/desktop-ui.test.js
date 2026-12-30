'use strict';
/**
 * The desktop around the windows (public/js/os/desktop.js, start.js, flyouts.js, desktop-icons.js, clip.js, keys.js): Start and its
 * search, quick settings, notifications, the taskbar and the icons. Needs Chrome or Edge; skipped otherwise.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { osServer, chrome, sleep } = require('./os-helpers');

test('AWprox OS desktop', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const { open } = await osServer(t);
  const windows = (page) => page.evaluate(() => window.__os.desktop.wm.list.map((w) => w.appId));

  await t.test('Start finds apps, settings, files and actions, works sums out, and the keyboard is enough', async () => {
    const page = await open();
    await page.evaluate(async () => { const { vfs } = await import('/js/os/vfs.js'); await vfs.writeFile(vfs.dir('Documents').id, 'Holiday plan.txt', 'sea'); });
    const search = async (text) => {
      if (!(await page.evaluate(() => window.__os.desktop.launcherOpen))) await page.chord('Alt', 'Space');
      await page.waitForSelector('.os-l-search');
      await page.$eval('.os-l-search', (e) => e.select());
      await page.keyboard.type(text);
      await sleep(60);
      return page.$eval('.os-l-body', (e) => e.innerText);
    };
    assert.match(await search('calc'), /^Apps\s+Calculator/, 'the best match is first');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__os.desktop.wm.byApp('calculator').length === 1);
    assert.equal(await page.evaluate(() => window.__os.desktop.launcherOpen), false);
    assert.match(await search('12*(3+4)'), /84/);
    assert.match(await search('holiday'), /Files\s+Holiday plan\.txt\s+This device \/ Documents/);
    assert.match(await search('lock scr'), /Actions\s+Lock[\s\S]*Settings\s+Lock screen PIN/);
    assert.match(await search('zzzz'), /Search the web for "zzzz"/);
    // A setting opens where it is, and is pointed at.
    await search('taskbar size');
    await page.evaluate(() => [...document.querySelectorAll('.os-l-row')].find((b) => /^Taskbar size/.test(b.textContent)).click());
    await page.waitForSelector('.wm-win.active [data-setting="dock.size"].found');
    // The first Esc empties the search, the second closes Start and gives the keyboard back.
    await search('no');
    await page.keyboard.press('Escape');
    assert.equal(await page.$eval('.os-l-search', (e) => e.value), '');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => window.__os.desktop.launcherOpen), false);
    // The arrow keys go through the tiles.
    await page.chord('Alt', 'Space');
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowRight');
    assert.equal(await page.$eval('.os-l-body .sel', (e) => e.textContent), 'Browser');
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('Esc closes Start from anywhere in it, and it does not stay open behind the keyboard', async () => {
    const page = await open();
    const isOpen = () => page.evaluate(() => window.__os.desktop.launcherOpen);
    await page.chord('Alt', 'Space');
    await page.keyboard.press('Tab');
    assert.ok(await page.evaluate(() => document.activeElement.closest('.os-l-panel') && !document.activeElement.matches('.os-l-search')), 'on something in Start');
    assert.equal(await isOpen(), true);
    await page.keyboard.press('Escape');
    assert.equal(await isOpen(), false);
    await page.chord('Alt', 'Space');
    await page.focus('.os-tray');
    assert.equal(await isOpen(), false, 'the keyboard went on to something else');
    await page.chord('Alt', 'Space');
    await page.click('.os-dock-item[data-app="notes"]');
    await page.waitForFunction(() => window.__os.desktop.wm.byApp('notes').length === 1);
    assert.equal(await isOpen(), false);
    // Its own menus belong to it.
    await page.chord('Alt', 'Space');
    await page.click('.os-l-panel [aria-label="Power"]');
    await page.waitForSelector('.menu');
    assert.equal(await isOpen(), true);
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('on a Mac, Option writes characters: in a text it is left alone, elsewhere it is Alt', async () => {
    const page = await open();
    await page.launch('notes');
    await page.click('.wm-win.active [aria-label="New note"]');
    await page.waitForFunction(() => /Untitled note/.test(document.activeElement.value)); // the new note is open and has the keyboard
    await page.evaluate(() => Object.defineProperty(navigator, 'platform', { get: () => 'MacIntel' }));
    await page.chord('Alt', 'KeyL'); await page.chord('Alt', 'ArrowLeft');
    await sleep(120);
    assert.deepEqual(await page.evaluate(() => [Boolean(document.querySelector('.lock')), window.__os.desktop.wm.active.state.snap]), [false, '']);
    await page.chord('Alt', 'Space');
    assert.equal(await page.evaluate(() => window.__os.desktop.launcherOpen), true, 'Start opens from everywhere');
    await page.keyboard.press('Escape');
    await page.focus('.os-clock');
    await page.chord('Alt', 'KeyL');
    await page.waitForSelector('.lock');
    await page.close();
  });

  await t.test('a tablet that is turned gets the status bar of its new shape, and back', async () => {
    const page = await open({ size: [844, 390] });
    const bar = () => page.evaluate(() => [...document.querySelector('.os-status').children].map((e) => e.className.split(' ')[0]));
    const wide = await bar();
    assert.deepEqual(wide, ['os-status-right', 'os-clock']);
    await page.setViewport({ width: 390, height: 844 });
    await page.waitForFunction(() => document.querySelector('.os-status').childElementCount === 3);
    assert.deepEqual(await bar(), ['os-status-left', 'os-clock', 'os-status-right']);
    assert.ok(await page.$('.os-status .os-logo-btn'), 'with the button for Start');
    await page.setViewport({ width: 844, height: 390 });
    await page.waitForFunction(() => document.querySelector('.os-status').childElementCount === 2);
    assert.deepEqual(await bar(), wide);
    await page.close();
  });

  await t.test('"All apps" lists every app from A to Z', async () => {
    const page = await open();
    await page.click('.os-dock-launcher');
    await page.evaluate(() => [...document.querySelectorAll('.os-l-more')].find((b) => /All apps/.test(b.textContent)).click());
    const names = await page.$$eval('.os-l-row', (e) => e.map((x) => x.textContent));
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
    for (const app of ['About', 'Files', 'Settings', 'Terminal']) assert.ok(names.includes(app), app);
    await page.close();
  });

  await t.test('quick settings show how things are, change them, and say why something cannot be used', async () => {
    const page = await open();
    await page.click('.os-tray');
    await page.waitForSelector('.os-quick');
    const tile = (name) => page.evaluate((n) => { const b = [...document.querySelectorAll('.os-q-tile')].find((x) => x.textContent === n); return { on: b.getAttribute('aria-pressed') === 'true', disabled: b.disabled, title: b.title }; }, name);
    const press = (name) => page.evaluate((n) => [...document.querySelectorAll('.os-q-tile')].find((x) => x.textContent === n).click(), name);
    assert.equal((await tile('Glass')).on, true);
    await press('Glass');
    assert.deepEqual([(await tile('Glass')).on, await page.evaluate(() => document.documentElement.classList.contains('no-glass'))], [false, true]);
    await press('Dark theme');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
    await page.waitForFunction(() => [...document.querySelectorAll('.os-q-tile')].find((x) => x.textContent === 'Tor').title === 'Sign in to use Tor.');
    assert.equal((await tile('Tor')).disabled, true);
    await page.keyboard.press('Escape');
    assert.equal(await page.$('.os-quick'), null);
    await page.click('.os-tray'); await page.click('.os-tray');
    assert.equal(await page.$('.os-quick'), null, 'a second click closes it');
    await page.close();
  });

  await t.test('notifications: a note that slides in, a dot until they are read, and quiet with "Do not disturb"', async () => {
    const page = await open();
    const notify = (title) => page.evaluate((x) => { window.__os.notify({ title: x, body: 'Body', appId: 'notes', onClick: () => { window.__clicked = x; } }); }, title);
    await notify('First');
    await page.waitForSelector('.os-toast');
    assert.ok(await page.$('.os-bell .os-dot'));
    await page.click('.os-toast');
    assert.equal(await page.evaluate(() => window.__clicked), 'First');
    await notify('Second');
    await page.click('.os-clock');
    assert.deepEqual(await page.$$eval('.os-notif .os-n-title', (e) => e.map((x) => x.textContent)), ['Second', 'First']);
    assert.equal(await page.$('.os-toast'), null, 'the notes do not lie on top of the list they are in');
    await notify('Meanwhile');
    await page.waitForFunction(() => document.querySelector('.os-notif .os-n-title')?.textContent === 'Meanwhile');
    assert.equal(await page.$('.os-toast'), null);
    assert.equal(await page.$('.os-bell .os-dot'), null, 'read');
    assert.equal(await page.$eval('.os-cal-d.today', (e) => e.textContent), String(new Date().getDate()));
    await page.click('.os-notif [aria-label="Turn do not disturb on"]');
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.querySelectorAll('.os-toast').forEach((e) => e.remove()));
    await notify('Third');
    await sleep(80);
    assert.equal(await page.$('.os-toast'), null, 'no note slides in');
    assert.ok(await page.$('.os-bell .os-dot'), 'but it is kept');
    await page.close();
  });

  await t.test('notifications in a short window can still be read, and Esc gives the keyboard back', async () => {
    const page = await open({ size: [1280, 460] });
    for (const title of ['One', 'Two', 'Three']) await page.evaluate((x) => { window.__os.notify({ title: x, body: 'Body', appId: 'notes' }); }, title);
    await page.focus('.os-bell'); await page.keyboard.press('Enter');
    await page.waitForSelector('.os-notif');
    const box = await page.evaluate(() => { const p = document.querySelector('.os-popover'); const n = document.querySelector('.os-notif').getBoundingClientRect(); const r = p.getBoundingClientRect(); return { notes: Math.round(n.height), top: r.top, bottom: r.bottom, scrolls: p.scrollHeight > p.clientHeight && getComputedStyle(p).overflowY }; });
    assert.ok(box.notes >= 120, `the list is ${box.notes} px high`);
    assert.ok(box.top >= 0 && box.bottom <= 460, JSON.stringify(box));
    assert.equal(box.scrolls, 'auto', 'the calendar is reached by scrolling');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('.os-bell')), true);
    await page.close();
  });

  await t.test('the Viewer\'s taskbar button offers nothing that needs a file it does not have', async () => {
    const page = await open();
    await page.evaluate(async () => { const { vfs } = await import('/js/os/vfs.js'); const n = await vfs.writeFile(vfs.dir('Pictures').id, 'dot.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>', 'image/svg+xml'); await window.__os.openFile(n); });
    await page.waitForSelector('.os-dock-item[data-app="viewer"]');
    await page.click('.os-dock-item[data-app="viewer"]', { button: 'right' });
    await page.waitForSelector('.menu');
    const items = await page.$$eval('.menu [role=menuitem]', (e) => e.map((x) => x.textContent));
    assert.deepEqual(items, ['dot.svg', 'Close window']);
    await page.close();
  });

  await t.test('icons go where they are put and stay there; two change places', async () => {
    const page = await open();
    const at = (label) => page.evaluate((l) => { const b = [...document.querySelectorAll('.dicon')].find((d) => d.textContent === l); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 30 }; }, label);
    const [device, games] = [await at('This device'), await at('Games')];
    await page.drag(device, { x: 640, y: 300 });
    const put = await at('This device');
    assert.ok(Math.abs(put.x - 640) < 60 && Math.abs(put.y - 300) < 70, JSON.stringify(put));
    await page.drag(await at('Browser'), games);
    assert.deepEqual(await at('Browser'), games);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.dicon');
    await sleep(300);
    assert.deepEqual([await at('This device'), await at('Browser')], [put, games]);
    assert.deepEqual(await windows(page), [], 'dragging opened nothing');
    await page.close();
  });

  await t.test('files on the desktop: a frame selects them, and they are copied and pasted, also into a folder', async () => {
    const page = await open();
    await page.evaluate(async () => { const { vfs } = await import('/js/os/vfs.js'); const d = vfs.dir('Desktop').id; await vfs.writeFile(d, 'a.txt', 'A'); await vfs.writeFile(d, 'b.txt', 'B'); await vfs.mkdir(d, 'Box'); });
    const list = (folder) => page.evaluate(async (f) => { const { vfs } = await import('/js/os/vfs.js'); return vfs.list(f ? vfs.byName(vfs.dir('Desktop').id, f).id : vfs.dir('Desktop').id).map((n) => n.name); }, folder);
    await page.waitForFunction(() => [...document.querySelectorAll('.dicon-label')].some((e) => e.textContent === 'b.txt'));
    const spot = (l) => page.evaluate((x) => { const r = [...document.querySelectorAll('.dicon')].find((d) => d.textContent === x).getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, x: r.x + r.width / 2, y: r.y + 30 }; }, l);
    const [a, b] = [await spot('a.txt'), await spot('b.txt')];
    await page.drag({ x: Math.max(a.right, b.right) + 40, y: Math.min(a.top, b.top) + 4 }, { x: Math.min(a.left, b.left) + 20, y: Math.max(a.bottom, b.bottom) - 10 });
    const picked = await page.$$eval('.dicon.sel', (e) => e.map((x) => x.textContent));
    assert.ok(picked.includes('a.txt') && picked.includes('b.txt'), picked.join());
    await page.mouse.click(a.x, a.y);
    await page.chord('Control', 'KeyC'); await page.chord('Control', 'KeyV');
    await page.waitForFunction(() => [...document.querySelectorAll('.dicon-label')].some((e) => e.textContent === 'a (2).txt'));
    await page.drag(await spot('b.txt'), await spot('Box'));
    await page.waitForFunction(() => ![...document.querySelectorAll('.dicon-label')].some((e) => e.textContent === 'b.txt'));
    assert.deepEqual(await list('Box'), ['b.txt']);
    // Out of the Files app onto the folder's icon: into it, not beside it.
    const id = await page.evaluate(async () => { const { vfs } = await import('/js/os/vfs.js'); return (await vfs.writeFile(vfs.dir('Documents').id, 'c.txt', 'C')).id; });
    await page.evaluate((i) => {
      const d = new DataTransfer(); d.setData('text/x-awx-nodes', i);
      [...document.querySelectorAll('.dicon')].find((e) => e.textContent === 'Box').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d }));
    }, id);
    await sleep(200);
    assert.deepEqual(await list('Box'), ['b.txt', 'c.txt']);
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('the taskbar: buttons change places by dragging, and its settings take effect at once', async () => {
    const page = await open();
    const order = () => page.$$eval('.os-dock-item[data-app]', (e) => e.map((x) => x.dataset.app));
    const before = await order();
    const [first, third] = [await page.box(`.os-dock-item[data-app="${before[0]}"]`), await page.box(`.os-dock-item[data-app="${before[2]}"]`)];
    await page.drag(first, { x: third.x + 12, y: third.y });
    assert.deepEqual((await order()).slice(0, 3), [before[1], before[2], before[0]]);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('awx.prefs.v1'))['dock.pinned'].slice(0, 3)), [before[1], before[2], before[0]]);
    assert.deepEqual(await windows(page), [], 'and no app opened');
    const set = (id, v) => page.evaluate(async (i, x) => { (await import('/js/core/prefs.js')).prefs.set(i, x); await new Promise((r) => { setTimeout(r, 60); }); }, id, v);
    await set('dock.size', 'large');
    assert.equal((await page.box('.os-dock-wrap')).height, 62);
    await set('dock.align', 'left');
    assert.ok((await page.box('.os-dock-launcher')).left < 40);
    await set('dock.style', 'full');
    assert.deepEqual([(await page.box('.os-dock-wrap')).left, (await page.box('.os-dock-wrap')).bottom], [0, 800]);
    await set('desktop.iconSize', 'large');
    assert.equal((await page.box('.dicon .app-tile')).width, 64);
    await page.close();
  });

  await t.test('several windows of one app: its button shows them, and each can be opened or closed there', async () => {
    const page = await open();
    await page.launch('files'); await page.launch('files', {}, { fresh: true });
    await page.click('.os-dock-item[data-app="files"]');
    await page.waitForSelector('.os-peek-card');
    assert.equal((await page.$$('.os-peek-card')).length, 2);
    await page.click('.os-peek-x');
    await page.waitForFunction(() => window.__os.desktop.wm.list.length === 1);
    await page.close();
  });

  await t.test('the list of shortcuts opens with Alt and /, and Alt with a number opens a taskbar app', async () => {
    const page = await open();
    await page.chord('Alt', 'Slash');
    await page.waitForSelector('.os-keys');
    assert.ok((await page.$$('.os-keys kbd')).length > 30);
    await page.keyboard.press('Escape');
    await page.chord('Alt', 'Digit1');
    await page.waitForFunction(() => window.__os.desktop.wm.list.length === 1);
    assert.deepEqual(await windows(page), ['files']);
    await page.close();
  });

  await t.test('a click inside a website counts as being there, though its page tells nothing', async () => {
    const page = await open({ prefs: { 'security.lockMinutes': '5' } });
    await page.evaluate(() => { const f = document.createElement('iframe'); f.setAttribute('sandbox', 'allow-scripts'); f.srcdoc = '<p>a website'; f.style.cssText = 'position:fixed;left:400px;top:200px;width:300px;height:200px;z-index:99999;background:#fff'; document.body.append(f); });
    await page.mouse.move(550, 300);
    await page.evaluate(() => { const d = window.__os.desktop; const own = d.resetIdle; window.__still = 0; d.resetIdle = function again() { window.__still++; own.call(d); }; });
    // Puppeteer's evaluate counts as a click to Chrome (it passes userGesture), so the page is read without from here on.
    const cdp = await page.createCDPSession();
    const still = async () => (await cdp.send('Runtime.evaluate', { expression: 'window.__still' })).result.value;
    await sleep(5600); // a click counts for five seconds
    const quiet = await still();
    await sleep(1300);
    assert.equal(await still(), quiet, 'nobody there');
    await page.mouse.click(550, 300);
    await sleep(1300);
    assert.ok(await still() > quiet, 'the click inside the website counts');
    await page.close();
  });

  await t.test('labels are dark on a light wallpaper and white on a dark one', async () => {
    const page = await open({ prefs: { 'appearance.theme': 'light' } });
    await page.waitForFunction(() => document.querySelector('.os-desktop').classList.contains('bright'));
    await page.evaluate(async () => { (await import('/js/core/prefs.js')).prefs.set('wallpaper.id', 'graphite'); });
    await page.waitForFunction(() => !document.querySelector('.os-desktop').classList.contains('bright'));
    await page.close();
  });
});
