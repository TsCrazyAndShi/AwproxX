'use strict';
/** A browser with no storage room left: AWprox OS starts, says what it could not keep, and shows nothing as saved that is gone after a reload. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startTestServer } = require('./helpers');
const { chrome, sleep, opener } = require('./panic-helpers');
const { roomIn, askAgain, refuseAfter, listing } = require('./room-helpers');

const options = { skip: chrome ? false : 'no Chrome found', timeout: 150000 };
const REASON = 'This browser has no room left.';
const FOLDERS = ['Desktop', 'Documents', 'Downloads', 'Music', 'Notes', 'Pictures', 'Videos'];

/** A server and a browser; each `open` is a browser of its own (nothing stored yet) with room for `bytes`. */
async function start(t) {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const open = async (bytes, address, { prefs = { 'startup.boot': false }, before = [] } = {}) => {
    const context = await browser.createBrowserContext();
    const room = await roomIn(context, srv.base);
    await room(bytes);
    const page = await opener({ newPage: async () => { const p = await context.newPage(); for (const f of before) await p.evaluateOnNewDocument(f); return p; } }, srv.base)(address, prefs, { seedOs: address === '/os' });
    page.setDefaultTimeout(20000);
    return { page, room, context };
  };
  return { srv, open };
}

/** Waits for the desktop and the end of the start: one left before that counts as failed. */
const desktop = (page) => page.waitForFunction(() => document.querySelector('.os-dock') && !localStorage.getItem('awx.os.boot.pending'));
const restart = async (page) => { await page.reload({ waitUntil: 'networkidle2' }); await desktop(page); };
const persistent = (page) => page.evaluate(async () => (await import('/js/os/vfs.js')).vfs.persistent);
const icons = (page) => page.$$eval('.dicon[data-key^="node:"]', (b) => b.map((e) => e.textContent));
const launch = (page, app) => page.evaluate((id) => window.__os.desktop.launch(id).then(() => {}), app);
/** A right-click on the empty desktop, then this line of the menu. */
const menu = async (page, label) => {
  await page.mouse.click(1240, 690, { button: 'right' });
  await page.waitForSelector('.menu');
  await page.evaluate((l) => [...document.querySelectorAll('.menu button')].find((b) => b.textContent === l).click(), label);
};
/** Waits for the error message with this title and the reason, and takes it away. */
const says = async (page, title) => {
  await page.waitForFunction((t, r) => [...document.querySelectorAll('.toast.err')].some((e) => e.textContent.includes(t) && e.textContent.includes(r)), {}, title, REASON);
  await page.$$eval('.toast', (all) => all.forEach((e) => e.remove()));
};

test('what is saved without room is refused with the reason', options, async (t) => {
  const { open } = await start(t);

  await t.test('a store says no when the browser drops it afterwards, and has it once there is room', async () => {
    const { page, room } = await open(1, '/home');
    const save = () => page.evaluate(async () => {
      const store = (await import('/js/core/storage.js')).createIdbStore('test');
      const said = await store.set('k', 'text').then(() => 'saved', (e) => e.message);
      return [said, await store.get('k') ?? null];
    });
    assert.deepEqual(await save(), [REASON, null]);
    await room(5e6);
    assert.deepEqual(await save(), ['saved', 'text']);
  });

  await t.test('a disk too full even to open the store: nothing is taken into memory as if it were saved', async () => {
    const { page } = await open(5e6, '/home', { before: [refuseAfter] });
    assert.deepEqual(await page.evaluate(async () => {
      window.__diskFull = true;
      const store = (await import('/js/core/storage.js')).createIdbStore('test');
      return [await store.entries(), await store.set('k', 'text').then(() => 'saved', (e) => e.message), await store.entries(), store.persistent];
    }), [[], REASON, [], false]);
  });

  await t.test('the browser history goes on for this visit, without an error on the page', async () => {
    const { page } = await open(1, '/awprox');
    const list = await page.evaluate(async () => {
      const { history } = await import('/js/proxy/library.js');
      await history.record({ url: 'https://a.example/', title: 'A' });
      await history.record({ url: 'https://a.example/', title: 'A again' });
      await history.updateTitle('https://a.example/', 'A, renamed');
      return history.recent().map((e) => e.title);
    });
    await sleep(500);
    assert.deepEqual(list, ['A, renamed']);
    assert.deepEqual(page.problems, []);
  });
});

test('AWprox OS on a device that is full from the first start', options, async (t) => {
  const { open } = await start(t);
  const { page, room } = await open(1, '/os', { prefs: {} });
  await desktop(page);

  await t.test('it starts without the recovery question, every time, and says that it runs in memory', async () => {
    await page.evaluateOnNewDocument(() => {
      window.__boot = new Set();
      new MutationObserver(() => document.querySelectorAll('.boot-steps li').forEach((li) => window.__boot.add(li.textContent))).observe(document, { childList: true, subtree: true });
    });
    await restart(page);
    await restart(page);
    const lines = await page.evaluate(() => [...window.__boot]);
    assert.ok(lines.includes('Starting the file systemrunning in memory only'), lines.join('\n'));
    assert.ok(lines.includes('Checking browser storagefiles will not be saved'), lines.join('\n'));
    assert.equal(await persistent(page), false);
    assert.deepEqual(await page.evaluate(listing), FOLDERS, 'the default folders are there');
  });

  await t.test('Files and Notes open, and a new folder or note says why it is not there', async () => {
    await launch(page, 'files');
    await page.waitForFunction(() => /full or blocked/.test(document.querySelector('.fm-quota .notice')?.textContent));
    await menu(page, 'New folder');
    await says(page, 'Could not create the folder');
    await launch(page, 'notes');
    await page.click('.notes [aria-label="New note"]');
    await says(page, 'Could not create the note');
    assert.equal(await page.$eval('.notes-area', (a) => a.disabled), true, 'nothing is open, so nothing can be typed that would be lost');
    assert.deepEqual(await page.evaluate(listing), FOLDERS);
    assert.deepEqual(await icons(page), []);
  });

  await t.test('once there is room, what is saved stays, with the folder it is in', async () => {
    await room(5e6);
    await menu(page, 'New note');
    await page.waitForFunction(() => document.querySelector('.notes-area')?.value.startsWith('# New note'));
    assert.equal(await persistent(page), true);
    const shown = await page.evaluate(listing);
    assert.deepEqual(shown, ['Desktop', 'Desktop/New note.md: # New note\n\n', ...FOLDERS.slice(1)]);
    await restart(page);
    assert.deepEqual(await page.evaluate(listing), shown);
    assert.equal(await persistent(page), true);
  });

  assert.deepEqual(page.problems, []);
});

test('AWprox OS on a device that runs full later', options, async (t) => {
  const { srv, open } = await start(t);
  const { page, room } = await open(3e6, '/os');
  await desktop(page);
  await page.evaluate(async () => {
    const { vfs } = await import('/js/os/vfs.js');
    await vfs.writeFile(vfs.dir('Notes').id, 'Trip.md', '# Trip\npack bags', 'text/markdown');
    await vfs.mkdir(vfs.dir('Documents').id, 'School');
  });
  const before = await page.evaluate(listing);
  await room(1);
  await page.evaluate(askAgain);

  await t.test('the desktop: a new folder and a new note', async () => {
    await menu(page, 'New folder');
    await says(page, 'Could not create the folder');
    await menu(page, 'New note');
    await says(page, 'Could not create the note');
    assert.deepEqual(await icons(page), []);
    assert.equal(await page.$('.notes'), null, 'no note is opened that is not there');
  });

  await t.test('Notes: a new one, a copy, a pin and an edit', async () => {
    await launch(page, 'notes');
    await page.waitForFunction(() => document.querySelector('.notes-area')?.value.includes('pack bags'));
    for (const [button, title] of [['New note', 'Could not create the note'], ['Duplicate note', 'Could not create the note'], ['Pin note', 'Could not save the pin']]) {
      await page.click(`.notes [aria-label="${button}"]`);
      await says(page, title);
      assert.equal(await page.$$eval('.notes-item', (b) => b.length), 1, `${button}: the list is as before`);
    }
    assert.ok(await page.$('.notes [aria-label="Pin note"]'), 'not shown as pinned');
    await page.type('.notes-area', 'and a hat');
    await says(page, 'Could not save the note');
    assert.match(await page.$eval('.notes-foot', (e) => e.textContent), /Could not save$/);
    assert.match(await page.$eval('.notes-area', (a) => a.value), /and a hat/, 'what was typed is still in the window');
  });

  await t.test('Files: an upload and a new name', async () => {
    const file = path.join(srv.dir, 'photo.txt');
    fs.writeFileSync(file, 'a photo');
    await launch(page, 'files');
    await (await page.waitForSelector('.fm input[type=file]')).uploadFile(file);
    await says(page, 'Could not save photo.txt');
    const renamed = await page.evaluate(async () => { const { vfs } = await import('/js/os/vfs.js'); return vfs.rename(vfs.byName(vfs.dir('Documents').id, 'School').id, 'College').then(() => 'renamed', (e) => e.message); });
    assert.equal(renamed, REASON);
  });

  await t.test('after a reload everything is there that was shown, and nothing else', async () => {
    assert.deepEqual(await page.evaluate(listing), before);
    await restart(page);
    assert.deepEqual(await page.evaluate(listing), before);
  });

  assert.deepEqual(page.problems, []);
});

test('AWprox OS on a device with room for only some of it', options, async (t) => {
  const { open } = await start(t);

  await t.test('a first start that got only half of the folders saved is finished by the next one', async () => {
    const three = () => { if (window.top !== window || localStorage.getItem('test.begun')) return; localStorage.setItem('test.begun', '1'); sessionStorage.setItem('awx.test.left', '3'); };
    const { page } = await open(5e6, '/os', { before: [three, refuseAfter] });
    await desktop(page);
    assert.deepEqual(await page.evaluate(listing), FOLDERS);
    assert.equal(await persistent(page), false);
    await page.evaluate(() => sessionStorage.removeItem('awx.test.left'));
    await restart(page);
    assert.deepEqual(await page.evaluate(listing), FOLDERS, 'each of them once');
    assert.equal(await persistent(page), true);
    await restart(page);
    assert.deepEqual(await page.evaluate(listing), FOLDERS);
  });

  await t.test('a file whose entry is refused does not keep the room its content took', async () => {
    const { page } = await open(5e6, '/os', { before: [refuseAfter] });
    await desktop(page);
    assert.deepEqual(await page.evaluate(async () => {
      const { vfs } = await import('/js/os/vfs.js');
      const kept = async () => (await import('/js/core/storage.js')).createIdbStore('vfs-blobs').count();
      window.__left = 0;
      return [await vfs.writeFile('root', 'big.txt', 'x'.repeat(1e5)).then(() => 'saved', () => 'refused'), await kept(), vfs.stats().files];
    }), ['refused', 0, 0]);
  });
});
