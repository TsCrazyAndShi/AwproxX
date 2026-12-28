'use strict';
/** AWprox OS open in two tabs of one browser: they share the files, but each has a list of its own. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, syncOnce, writeNote, removeNote, notesOn, onAccount, chrome } = require('./sync-helpers');

test('AWprox OS open in two tabs, and on a phone', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const { account, device } = await setup(t);
  const problems = [];

  /** A new account: `tab()` opens one more tab on its PC. Without `desktop` it is only the files and their sync, which is quicker.
   * The tabs and the phone sync only when the test says so, and hear nothing from each other, as a tab that Chrome has put to sleep. */
  const start = async (name) => {
    const sam = await account(name);
    const open = async (dev, desktop = false) => {
      const page = await dev.open(desktop ? '/os' : '/robots.txt', { os: desktop });
      problems.push(page.problems);
      await page.evaluate(() => Object.defineProperty(navigator, 'onLine', { get: () => false }));
      if (!desktop) await page.evaluate(async () => { delete window.BroadcastChannel; (await import('/js/os/notes-sync.js')).registerNotesSync(); });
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

test('two tabs of AWprox OS hear from each other', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const { account, device } = await setup(t);
  const problems = [];
  const open = async (dev, path, options) => { const page = await dev.open(path, options); problems.push(page.problems); return page; };
  const polling = 100; // a tab in the background paints nothing, so waiting for its next picture never ends
  const init = async () => { await (await import('/js/os/vfs.js')).vfs.init(); };
  const names = async (where) => { const { vfs, ROOT } = await import('/js/os/vfs.js'); return vfs.list(where ? vfs.dir(where).id : ROOT).map((n) => n.name).join(); };

  await t.test('opened for the first time at the same moment: every folder is there once', async () => {
    const pc = await device(null);
    const [one, two, later] = [await open(pc, '/robots.txt'), await open(pc, '/robots.txt'), await open(pc, '/robots.txt')];
    for (const page of [one, two]) await page.evaluate(() => import('/js/os/vfs.js').then(() => {})); // loaded, so that both start in the same moment
    await Promise.all([one.evaluate(init), two.evaluate(init)]);
    await later.evaluate(init);
    assert.equal(await later.evaluate(names), 'Desktop,Documents,Downloads,Music,Notes,Pictures,Videos');
  });

  await t.test('a new or deleted file is so in the other tab right away, also without an account', async () => {
    const pc = await device(null);
    const [one, two] = [await open(pc, '/robots.txt'), await open(pc, '/robots.txt')];
    await one.evaluate(init);
    await two.evaluate(init);
    const notes = (want) => two.waitForFunction(async (list) => { const { vfs } = await import('/js/os/vfs.js'); return vfs.list(vfs.dir('Notes').id).map((n) => n.name).join() === list; }, { polling }, want);
    await writeNote(one, 'Trip.md', 'pack bags');
    await notes('Trip.md');
    await writeNote(one, 'Plan.md', 'buy milk');
    await removeNote(one, 'Trip.md');
    await notes('Plan.md');

    // one more that is saved right after the other tab has looked, and before it is done with that
    await two.evaluate(async () => {
      const { vfs } = await import('/js/os/vfs.js');
      const { _look } = vfs;
      window.__looked = new Promise((looked) => {
        vfs._look = async () => { delete vfs._look; await _look.call(vfs); await new Promise((go) => { window.__go = go; looked(); }); };
      });
    });
    await writeNote(one, 'A.md', '');
    await two.evaluate(() => window.__looked);
    await writeNote(one, 'B.md', '');
    await two.evaluate(() => window.__go());
    await notes('A.md,B.md,Plan.md');
  });

  // One note, open in Notes in both tabs, and on a phone. They sync only when the test says so.
  const sam = await account('sam');
  const quiet = () => Object.defineProperty(navigator, 'onLine', { get: () => false });
  const phone = await open(await device(sam), '/robots.txt');
  await phone.evaluate(quiet);
  await phone.evaluate(async () => (await import('/js/os/notes-sync.js')).registerNotesSync());
  await syncOnce(phone);
  await writeNote(phone, 'Both.md', 'start');
  await syncOnce(phone);
  const pc = await device(sam);
  const [one, two] = [await open(pc, '/os', { os: true }), await open(pc, '/os', { os: true })];
  const text = (page) => page.$eval('.notes-area', (e) => e.value);
  const shows = (page, want) => page.waitForFunction((x) => document.querySelector('.notes-area')?.value === x, { polling }, want);
  const type = async (page, words) => { await page.bringToFront(); await page.type('.notes-area', words); };
  for (const page of [one, two]) {
    await page.evaluate(quiet);
    await syncOnce(page);
    await page.evaluate(() => window.__os.desktop.launch('notes'));
    await shows(page, 'start');
  }

  await t.test('each shows what the other writes into the open note, and writing on there keeps it', async () => {
    await two.evaluate(async () => { const { sync } = await import('/js/core/sync.js'); window.__synced = 0; sync.touch = () => { window.__synced++; }; });
    await type(one, ' one');
    await shows(two, 'start one');
    assert.equal(await two.evaluate(() => window.__synced), 0, 'the tab that wrote it sends it to the account, not both');
    await type(two, ' two');
    await shows(one, 'start one two');
    assert.ok(await two.evaluate(() => window.__synced) > 0);
    assert.equal(await two.evaluate(names, 'Notes'), 'start one two.md');
  });

  await t.test('what is typed while a save is still under way is saved as well', async () => {
    await one.evaluate(async () => { // as on a slow disk
      const { vfs } = await import('/js/os/vfs.js');
      const { update } = vfs;
      window.__saving = new Promise((begun) => {
        vfs.update = async (...args) => { delete vfs.update; begun(); await new Promise((r) => setTimeout(r, 500)); return update.apply(vfs, args); };
      });
    });
    await type(one, ' a');
    await one.evaluate(() => window.__saving);
    await type(one, 'b');
    await shows(two, 'start one two ab');
    assert.equal(await text(one), 'start one two ab');
  });

  await t.test('going to another window or tab saves at once, not only after a pause in typing', async () => {
    await one.evaluate(() => { const real = window.setTimeout; window.setTimeout = (fn, ms, ...rest) => (ms === 700 ? 0 : real(fn, ms, ...rest)); }); // the pause never comes
    await type(one, ' three');
    await one.evaluate(() => window.dispatchEvent(new Event('blur')));
    await shows(two, 'start one two ab three');
  });

  await t.test('a change from the phone shows too, but never replaces what is not saved yet', async () => {
    await syncOnce(two);
    await syncOnce(phone);
    await phone.evaluate(async () => { const { vfs } = await import('/js/os/vfs.js'); const [n] = vfs.list(vfs.dir('Notes').id); await vfs.update(n.id, 'from the phone'); });
    await syncOnce(phone);
    await type(one, ' four');
    await two.$eval('.notes-area', (e) => e.setSelectionRange(2, 2));
    await syncOnce(two);
    await shows(two, 'from the phone');
    assert.equal(await two.$eval('.notes-area', (e) => e.selectionStart), 2, 'you go on writing where you were');
    assert.equal(await text(one), 'start one two ab three four');
    await one.evaluate(() => window.dispatchEvent(new Event('blur')));
    await shows(two, 'start one two ab three four');
  });

  await t.test('an open text with Windows line ends is left alone as long as nobody changes it', async () => {
    await one.evaluate(async () => { const { vfs } = await import('/js/os/vfs.js'); const [n] = vfs.list(vfs.dir('Notes').id); await vfs.update(n.id, 'line one\r\nline two'); });
    await shows(two, 'line one\nline two');
    await two.$eval('.notes-area', (e) => e.setSelectionRange(0, 4));
    await writeNote(one, 'Other.md', 'x');
    await two.waitForFunction(() => [...document.querySelectorAll('.notes-item-title')].some((e) => e.textContent === 'Other'), { polling });
    await two.evaluate(() => new Promise((r) => setTimeout(r, 300)));
    assert.deepEqual(await two.$eval('.notes-area', (e) => [e.selectionStart, e.selectionEnd]), [0, 4]);
  });

  assert.deepEqual(problems.flat(), []);
});
