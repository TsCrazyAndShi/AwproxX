'use strict';
/** Account sync while AWprox OS is open in two tabs of one browser: they share the files, but each has a list of its own. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, syncOnce, writeNote, removeNote, notesOn, onAccount, chrome } = require('./sync-helpers');

test('AWprox OS open in two tabs, and on a phone', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const { account, device } = await setup(t);
  const problems = [];

  /** A new account: `tab()` opens one more tab on its PC. Without `desktop` it is only the files and their sync, which is quicker.
   * The tabs and the phone sync only when the test says so. */
  const start = async (name) => {
    const sam = await account(name);
    const open = async (dev, desktop = false) => {
      const page = await dev.open(desktop ? '/os' : '/robots.txt', { os: desktop });
      problems.push(page.problems);
      await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { get: () => false }));
      if (!desktop) await page.evaluate(async () => (await import('/js/os/notes-sync.js')).registerNotesSync());
      assert.equal(await syncOnce(page), '');
      return page;
    };
    const pc = await device(sam);
    const [one, phone] = await Promise.all([open(pc), device(sam).then((dev) => open(dev))]);
    return { sam, one, phone, tab: (desktop) => open(pc, desktop) };
  };
  const update = (page, name, text) => page.evaluate(async (n, x) => { const { vfs } = await import('/js/os/vfs.js'); await vfs.update(vfs.byName(vfs.dir('Notes').id, n).id, x); }, name, text);
  /** Keeps this page's next request for the account's notes ('PUT': the next time it sends them) back, as a slow connection does. */
  const hold = (page, method = 'GET') => page.evaluate((which) => {
    const real = window.fetch;
    window.__waiting = new Promise((waiting) => {
      window.fetch = async (...args) => {
        if (String(args[0]).endsWith('/api/sync/notes') && (args[1]?.method || 'GET') === which) {
          window.fetch = real;
          await new Promise((go) => { window.__go = go; waiting(); });
        }
        return real(...args);
      };
    });
  }, method);
  const waiting = (page) => page.evaluate(() => window.__waiting);
  const go = (page) => page.evaluate(() => window.__go());
  const type = async (page, text) => {
    await page.type('.notes-area', text);
    await page.waitForFunction(() => /Saved$/.test(document.querySelector('.notes-foot').textContent));
  };

  await t.test('a new note of one tab is not taken for deleted by the other, which then shows it', async () => {
    const { sam, one, tab } = await start('sam1');
    const two = await tab(true);
    await two.evaluate(() => window.__os.desktop.launch('notes'));
    await writeNote(one, 'Trip.md', 'pack bags');
    await syncOnce(one);
    await syncOnce(two);
    assert.deepEqual(await onAccount(sam), [['Trip.md: pack bags'], 0]);
    await two.waitForFunction(() => [...document.querySelectorAll('.notes-item-title')].some((e) => e.textContent === 'Trip'));
  });

  await t.test('nor is one that is added while the other tab is looking', async () => {
    const { sam, one, tab } = await start('sam9');
    const two = await tab();
    await writeNote(two, 'List.md', 'eggs');
    await two.evaluate(async () => { // its last look before it sends takes long, as in a tab that Chrome puts to sleep
      const { vfs } = await import('/js/os/vfs.js');
      const look = vfs.refresh;
      let before = 1;
      window.__waiting = new Promise((waiting) => {
        vfs.refresh = async () => {
          await look.call(vfs);
          if (before--) return;
          delete vfs.refresh;
          await new Promise((go) => { window.__go = go; waiting(); });
        };
      });
    });
    const slow = syncOnce(two);
    await waiting(two);
    await writeNote(one, 'Trip.md', 'pack bags');
    await hold(one, 'PUT');
    const sending = syncOnce(one);
    await waiting(one);
    await go(two);
    await slow;
    await go(one);
    await sending;
    assert.deepEqual(await onAccount(sam), [['List.md: eggs', 'Trip.md: pack bags'], 0]);
  });

  await t.test('nor is a note from the phone that only one tab has taken in', async () => {
    const { sam, one, phone, tab } = await start('sam2');
    const two = await tab();
    await writeNote(phone, 'Plan.md', 'buy milk');
    for (const page of [phone, one, two, phone]) await syncOnce(page);
    assert.deepEqual(await notesOn(phone), ['Plan.md: buy milk']);
    assert.deepEqual(await onAccount(sam), [['Plan.md: buy milk'], 0]);
  });

  await t.test('a note deleted in one tab stays deleted, although the other tab still had it in its list', async () => {
    const { sam, one, phone, tab } = await start('sam3');
    await writeNote(one, 'Old.md', 'was here');
    await syncOnce(one);
    await syncOnce(phone);
    const two = await tab();
    await removeNote(one, 'Old.md');
    for (const page of [one, two, phone]) await syncOnce(page);
    assert.deepEqual(await notesOn(phone), []);
    assert.deepEqual(await onAccount(sam), [[], 1]);
  });

  await t.test('both tabs sync at the same moment: a note from the phone arrives once, and a new one is sent once', async () => {
    const { sam, one, phone, tab } = await start('sam4');
    const two = await tab();
    await writeNote(phone, 'List.md', 'eggs');
    await syncOnce(phone);
    await writeNote(one, 'Ideas.md', 'a rocket');
    await Promise.all([hold(one), hold(two)]);
    const both = Promise.all([syncOnce(one), syncOnce(two)]);
    await Promise.all([waiting(one), waiting(two)]);
    await Promise.all([go(one), go(two)]);
    assert.deepEqual(await both, ['', '']);
    const all = ['Ideas.md: a rocket', 'List.md: eggs'];
    for (const page of [phone, one, two, await tab()]) {
      await syncOnce(page);
      assert.deepEqual(await notesOn(page), all);
    }
    assert.deepEqual(await onAccount(sam), [all, 0]);
  });

  await t.test('what is written in one tab while the other waits for the account is kept, and sent', async () => {
    const { sam, one, phone, tab } = await start('sam5');
    await writeNote(one, 'Diary.md', 'monday');
    await syncOnce(one);
    const two = await tab();
    await writeNote(phone, 'Call.md', 'mum');
    await syncOnce(phone);
    await hold(two);
    const slow = syncOnce(two);
    await waiting(two);
    await update(one, 'Diary.md', 'monday and tuesday');
    await writeNote(one, 'New.md', 'just now');
    await go(two);
    assert.equal(await slow, '');
    const all = ['Call.md: mum', 'Diary.md: monday and tuesday', 'New.md: just now'];
    for (const page of [one, phone, await tab()]) {
      await syncOnce(page);
      assert.deepEqual(await notesOn(page), all);
    }
    assert.deepEqual(await onAccount(sam), [all, 0]);
  });

  await t.test('the same while the other sends, and the phone was quicker', async () => {
    const { sam, one, phone, tab } = await start('sam8');
    await writeNote(one, 'Diary.md', 'monday');
    await syncOnce(one);
    const two = await tab();
    await writeNote(two, 'List.md', 'eggs');
    await hold(two, 'PUT');
    const slow = syncOnce(two);
    await waiting(two);
    await writeNote(phone, 'Call.md', 'mum');
    await syncOnce(phone);
    await update(one, 'Diary.md', 'monday and tuesday');
    await go(two);
    assert.equal(await slow, '');
    const all = ['Call.md: mum', 'Diary.md: monday and tuesday', 'List.md: eggs'];
    for (const page of [one, phone, await tab()]) {
      await syncOnce(page);
      assert.deepEqual(await notesOn(page), all);
    }
    assert.deepEqual(await onAccount(sam), [all, 0]);
  });

  await t.test('writing on in a note that the other tab deleted: the text is kept, as one note', async () => {
    const { sam, one, tab } = await start('sam6');
    await writeNote(one, 'Draft.md', '# Draft');
    await syncOnce(one);
    const two = await tab(true);
    await two.evaluate(() => window.__os.desktop.launch('notes'));
    await two.waitForFunction(() => document.querySelector('.notes-area')?.value === '# Draft');
    await removeNote(one, 'Draft.md');
    await syncOnce(one);
    await syncOnce(two);
    await two.bringToFront();
    await type(two, ' two');
    await type(two, ' more');
    assert.deepEqual(await notesOn(two), ['Draft two more.md: # Draft two more']);
    await syncOnce(two);
    assert.deepEqual((await onAccount(sam))[0], ['Draft two more.md: # Draft two more']);
  });

  await t.test('looking at the storage again brings back no file that is being deleted, and loses none that is being saved', async () => {
    const { one } = await start('sam7');
    assert.deepEqual(await one.evaluate(async () => {
      const { vfs } = await import('/js/os/vfs.js');
      const { id } = vfs.dir('Notes');
      const old = await vfs.writeFile(id, 'Old.md', 'x', 'text/markdown');
      const looking = vfs.refresh();
      for (let i = 0; i < 20; i++) await null; // it has asked, and has no answer yet
      await Promise.all([vfs.remove(old.id), vfs.writeFile(id, 'New.md', 'y', 'text/markdown'), looking]);
      return vfs.list(id).map((n) => n.name);
    }), ['New.md']);
  });

  assert.deepEqual(problems.flat(), []);
});
