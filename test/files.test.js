'use strict';
/**
 * Files and the Viewer (public/js/os/apps/files.js, viewer.js, os/clip.js): sorting, search below a folder, copying and moving, the
 * keyboard, the details, and pictures in a window of their own. Needs Chrome or Edge; skipped otherwise.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { osServer, chrome, sleep } = require('./os-helpers');

test('AWprox OS Files', { skip: chrome ? false : 'no Chrome found', timeout: 120000 }, async (t) => {
  const { open } = await osServer(t);
  const fill = (page) => page.evaluate(async () => {
    const { vfs } = await import('/js/os/vfs.js');
    const docs = vfs.dir('Documents').id; const school = await vfs.mkdir(docs, 'School');
    await vfs.writeFile(school.id, 'Essay about boats.md', '# Boats', 'text/markdown');
    await vfs.writeFile(docs, 'long.txt', 'x'.repeat(5000)); await vfs.writeFile(docs, 'short.txt', 'x'); await vfs.writeFile(docs, 'Table.csv', 'a,b', 'text/csv');
    const pic = (color) => new Promise((r) => { const c = document.createElement('canvas'); c.width = 400; c.height = 200; const g = c.getContext('2d'); g.fillStyle = color; g.fillRect(0, 0, 400, 200); c.toBlob(r); });
    for (const [n, color] of [['blue.png', 'blue'], ['red.png', 'red']]) await vfs.writeFile(vfs.dir('Pictures').id, n, await pic(color), 'image/png');
    return { docs, school: school.id, pics: vfs.dir('Pictures').id };
  });
  const names = (page) => page.$$eval('.wm-win.active .fm-name', (e) => e.map((x) => x.textContent));
  const click = async (page, name, opts) => { const at = await page.evaluate((n) => { const r = [...document.querySelectorAll('.wm-win.active [data-id]')].find((e) => e.querySelector('.fm-name').textContent === n).getBoundingClientRect(); return [r.x + 70, r.y + 14]; }, name); await page.mouse.click(...at, opts); };
  const title = (page) => page.$eval('.wm-win.active .wm-title', (e) => e.textContent);

  await t.test('columns sort both ways, folders stay first, and search looks below the folder', async () => {
    const page = await open();
    const { docs } = await fill(page);
    await page.launch('files', { folder: docs });
    assert.deepEqual(await names(page), ['School', 'long.txt', 'short.txt', 'Table.csv']);
    await page.click('[aria-label="Sort by size"]');
    assert.deepEqual(await names(page), ['School', 'long.txt', 'Table.csv', 'short.txt']);
    await page.click('[aria-label="Sort by size"]');
    assert.deepEqual(await names(page), ['School', 'short.txt', 'Table.csv', 'long.txt']);
    await page.click('.fm-crumb');
    await page.type('.fm-filter', 'boats');
    await page.waitForFunction(() => document.querySelectorAll('.fm-name').length === 1);
    assert.deepEqual([await names(page), await page.$eval('.fm-where', (e) => e.textContent), await page.$eval('.fm-status', (e) => e.textContent)], [['Essay about boats.md'], 'Documents / School', '1 item found']);
    await page.close();
  });

  await t.test('copy, cut and paste, with a folder and everything in it', async () => {
    const page = await open();
    const { docs, pics, school } = await fill(page);
    const inside = (id) => page.evaluate(async (i) => { const { vfs } = await import('/js/os/vfs.js'); return vfs.list(i).map((n) => n.name); }, id);
    await page.launch('files', { folder: docs });
    await click(page, 'School'); await page.chord('Control', 'KeyC');
    await page.launch('files', { folder: pics }); await page.focus('.fm-content'); await page.chord('Control', 'KeyV');
    await page.waitForFunction(() => [...document.querySelectorAll('.fm-name')].some((e) => e.textContent === 'School'));
    const copy = await page.evaluate(async (p) => { const { vfs } = await import('/js/os/vfs.js'); return vfs.byName(p, 'School').id; }, pics);
    assert.notEqual(copy, school);
    assert.deepEqual([await inside(copy), await inside(school)], [['Essay about boats.md'], ['Essay about boats.md']]);
    await page.launch('files', { folder: docs });
    await click(page, 'short.txt'); await page.keyboard.down('Control'); await click(page, 'Table.csv'); await page.keyboard.up('Control');
    assert.match(await page.$eval('.fm-status', (e) => e.textContent), /2 selected/);
    await page.focus('.fm-content'); await page.chord('Control', 'KeyX');
    assert.equal((await page.$$('.fm .cut')).length, 2);
    await click(page, 'School', { count: 2 });
    await page.waitForFunction(() => /School$/.test(document.querySelector('.wm-win.active .wm-title').textContent));
    await page.click('.fm [aria-label="Paste"]');
    await page.waitForFunction(() => document.querySelectorAll('.fm-name').length === 3);
    assert.deepEqual(await inside(docs), ['School', 'long.txt']);
    assert.equal(await page.$eval('.fm [aria-label="Paste"]', (e) => e.disabled), true, 'what was cut is pasted once');
    // A folder does not go into itself.
    await page.click('[aria-label="Up one folder"]'); await click(page, 'School'); await page.chord('Control', 'KeyC'); await click(page, 'School', { count: 2 });
    await page.waitForFunction(() => /School$/.test(document.querySelector('.wm-win.active .wm-title').textContent));
    await page.focus('.fm-content'); await page.chord('Control', 'KeyV');
    await page.waitForFunction(() => /cannot be copied into itself/.test(document.querySelector('.toasts')?.textContent));
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('the keyboard goes through the list, opens, goes up, and finds a name that is typed', async () => {
    const page = await open();
    const { docs } = await fill(page);
    await page.launch('files', { folder: docs });
    await page.focus('.fm-content');
    const at = () => page.$eval('.fm-row.at .fm-name', (e) => e.textContent);
    await page.keyboard.press('ArrowDown'); assert.equal(await at(), 'School');
    await page.keyboard.press('End'); assert.equal(await at(), 'Table.csv');
    await page.keyboard.type('sh'); assert.equal(await at(), 'short.txt');
    await page.chord('Shift', 'ArrowUp');
    assert.deepEqual(await page.$$eval('.fm-row.sel .fm-name', (e) => e.map((x) => x.textContent)), ['long.txt', 'short.txt']);
    await page.keyboard.press('Home'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => /School$/.test(document.querySelector('.wm-title').textContent));
    await page.keyboard.press('Backspace');
    assert.deepEqual([await title(page), await at()], ['Files - Documents', 'School'], 'back on the folder it came from');
    assert.equal(await page.evaluate(() => document.getElementById(document.querySelector('.fm-content').getAttribute('aria-activedescendant'))?.querySelector('.fm-name').textContent), 'School', 'a screen reader hears it');
    await page.close();
  });

  await t.test('system folders cannot be cut, renamed or deleted from the bar', async () => {
    const page = await open();
    await page.launch('files');
    await click(page, 'Documents');
    for (const label of ['Cut', 'Rename', 'Delete']) assert.equal(await page.$eval(`.fm [aria-label="${label}"]`, (e) => e.disabled), true, label);
    assert.equal(await page.$eval('.fm [aria-label="Copy"]', (e) => e.disabled), false);
    // Nor with a key or by dragging: apps look for them by their names.
    await page.focus('.fm-content'); await page.keyboard.press('F2');
    await sleep(120);
    assert.equal(await page.$('.modal'), null);
    const [renamed, moved] = await page.evaluate(async () => {
      const { vfs } = await import('/js/os/vfs.js');
      const no = (work) => work.then(() => 'done', (e) => e.message);
      return [await no(vfs.rename(vfs.dir('Notes').id, 'Mine')), await no(vfs.move(vfs.dir('Notes').id, vfs.dir('Documents').id))];
    });
    assert.match(renamed, /system folder/); assert.match(moved, /system folder/);
    await page.close();
  });

  await t.test('a system folder that an earlier version let go is back after a restart, with what is in it', async () => {
    const page = await open();
    await page.evaluate(async () => {
      const { vfs } = await import('/js/os/vfs.js');
      const notes = vfs.dir('Notes');
      await vfs.writeFile(notes.id, 'Mine.md', '# Mine', 'text/markdown');
      await vfs._put({ ...vfs.dir('Notes'), parent: vfs.dir('Documents').id });
      await vfs._put({ ...vfs.dir('Music'), name: 'Songs' });
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.os-dock');
    assert.deepEqual(await page.evaluate(async () => { const { vfs } = await import('/js/os/vfs.js'); return [vfs.list(vfs.dir('Notes').id).map((n) => n.name), Boolean(vfs.dir('Music')), Boolean(vfs.dir('Songs'))]; }), [['Mine.md'], true, false]);
    await page.launch('notes');
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('dropping a search result on the results moves nothing', async () => {
    const page = await open();
    const { school } = await fill(page);
    await page.launch('files');
    const drop = (id) => page.evaluate((i) => { const d = new DataTransfer(); d.setData('text/x-awx-nodes', i); document.querySelector('.fm-content').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: d })); return new Promise((r) => { setTimeout(r, 150); }); }, id);
    const essay = await page.evaluate(async (s) => { const { vfs } = await import('/js/os/vfs.js'); return vfs.list(s)[0].id; }, school);
    const parent = () => page.evaluate(async (i) => { const { vfs } = await import('/js/os/vfs.js'); return vfs.get(i).parent; }, essay);
    await page.type('.fm-filter', 'boats');
    await page.waitForFunction(() => document.querySelectorAll('.fm-name').length === 1);
    await drop(essay);
    assert.equal(await parent(), school);
    await page.$eval('.fm-filter', (e) => { e.value = ''; e.dispatchEvent(new Event('input')); });
    await page.waitForFunction(() => document.querySelectorAll('.fm-name').length > 5);
    await drop(essay);
    assert.notEqual(await parent(), school, 'without a search it goes into the folder on screen');
    await page.close();
  });

  await t.test('a text file keeps its name and its kind while it is written', async () => {
    const page = await open();
    const { docs } = await fill(page);
    await page.launch('files', { folder: docs });
    await page.focus('.fm-content');
    await page.click('.fm-new');
    await page.waitForSelector('.menu');
    await page.evaluate(() => [...document.querySelectorAll('.menu [role=menuitem]')].find((b) => /Text file/i.test(b.textContent)).click());
    await page.waitForSelector('.modal input');
    await page.$eval('.modal input', (e) => e.select());
    await page.keyboard.type('shopping list.txt'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('.fm-name')].some((e) => e.textContent === 'shopping list.txt'));
    await page.evaluate(async (d) => { const { vfs } = await import('/js/os/vfs.js'); await window.__os.openFile(vfs.byName(d, 'shopping list.txt')); }, docs);
    await page.waitForSelector('.wm-win.active textarea');
    await page.focus('.wm-win.active textarea'); await page.keyboard.type('milk');
    const file = () => page.evaluate(async (d) => { const { vfs } = await import('/js/os/vfs.js'); const n = vfs.list(d).find((x) => /shopping|milk/.test(x.name)); return [n.name, n.mime, await vfs.readText(n.id)]; }, docs);
    await page.waitForFunction(async (d) => { const { vfs } = await import('/js/os/vfs.js'); const n = vfs.list(d).find((x) => /shopping|milk/.test(x.name)); return (await vfs.readText(n.id)) === 'milk'; }, { polling: 100, timeout: 8000 }, docs);
    await sleep(300);
    assert.deepEqual(await file(), ['shopping list.txt', 'text/plain', 'milk']);
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('details show a preview, and are remembered', async () => {
    const page = await open();
    const { docs, pics } = await fill(page);
    await page.launch('files', { folder: docs });
    await click(page, 'Table.csv');
    await page.click('.fm [aria-label="Details"]');
    await page.waitForFunction(() => document.querySelector('.fm-details pre')?.textContent === 'a,b');
    assert.match(await page.$eval('.fm-details', (e) => e.innerText), /Table\.csv[\s\S]*CSV file[\s\S]*3 B[\s\S]*This device \/ Documents/);
    await page.launch('files', { folder: pics }, { fresh: true });
    await click(page, 'red.png');
    await page.waitForSelector('.wm-win.active .fm-details .fm-pre img');
    await page.close();
  });

  await t.test('a picture opens in a window of its own, and the arrow keys go on to the next', async () => {
    const page = await open();
    const { pics } = await fill(page);
    await page.launch('files', { folder: pics });
    await click(page, 'blue.png', { count: 2 });
    await page.waitForFunction(() => document.querySelector('.vw-bar')?.textContent.includes('400 x 200'));
    assert.equal(await title(page), 'blue.png');
    const width = () => page.$eval('.vw img', (e) => Math.round(e.getBoundingClientRect().width));
    assert.equal(await width(), 400);
    await page.keyboard.press('+'); assert.equal(await width(), 500);
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('.wm-win.active .wm-title').textContent === 'red.png');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.querySelector('.wm-win.active .wm-title').textContent === 'blue.png');
    // It is back after a restart.
    await page.evaluate(() => window.__os.desktop.saveSession());
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => [...document.querySelectorAll('.wm-title')].some((e) => e.textContent === 'blue.png'), { timeout: 20000 });
    assert.deepEqual(page.problems, []);
    await page.close();
  });
});
