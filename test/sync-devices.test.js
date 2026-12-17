'use strict';
/** Account sync end to end: two separate browsers, one account. What you do on one shows up on the other. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, syncUntil, chrome, PASSWORD } = require('./sync-helpers');

/** In the page: the text of the file at a path such as 'Documents/School/Essay.md', or null. */
const fileAt = async (path) => {
  const { vfs } = await import('/js/os/vfs.js');
  await vfs.init();
  let node = vfs.get('root');
  for (const name of path.split('/')) node = node && vfs.byName(node.id, name);
  return node ? vfs.readText(node.id) : null;
};
/** In the page: whether the account copy has a text file of this name. */
const saved = async (name) => Object.values((await (await fetch('/api/sync/notes')).json()).value?.notes || {}).some((n) => n.name === name);

test('data follows the account to another device', { skip: chrome ? false : 'no Chrome found', timeout: 240000 }, async (t) => {
  const { account, device } = await setup(t);
  const sam = await account('sam');
  const laptop = await device(sam);
  const phone = await device(sam);
  const notesOf = (page) => page.evaluate(async () => { const { vfs } = await import('/js/os/vfs.js'); await vfs.init(); return Object.fromEntries(await Promise.all(vfs.list(vfs.dir('Notes').id).filter((n) => n.type === 'file').map(async (n) => [n.name, await vfs.readText(n.id)]))); });

  await t.test('notes and calculator history: create, edit and delete travel between devices', async () => {
    const a = await laptop.open('/os', { os: true });
    await a.evaluate(async () => {
      const { vfs } = await import('/js/os/vfs.js'); const { local } = await import('/js/core/storage.js');
      await vfs.init();
      await vfs.writeFile(vfs.dir('Notes').id, 'Trip.md', '# Trip\npack bags', 'text/markdown');
      local.set('calc.history', [{ e: '6*7', r: '42' }]);
    });
    await syncUntil(a, async () => { const m = await (await fetch('/api/sync')).json(); return Boolean(m.items.notes && m.items.calc); });

    const b = await phone.open('/os', { os: true });
    await syncUntil(b, async () => { const { vfs } = await import('/js/os/vfs.js'); await vfs.init(); return vfs.list(vfs.dir('Notes').id).some((n) => n.name === 'Trip.md'); });
    assert.equal((await notesOf(b))['Trip.md'], '# Trip\npack bags', 'the note arrived with its text');
    assert.deepEqual(await b.evaluate(async () => (await import('/js/core/storage.js')).local.get('calc.history')), [{ e: '6*7', r: '42' }]);

    await b.evaluate(async () => { const { vfs } = await import('/js/os/vfs.js'); const n = vfs.list(vfs.dir('Notes').id).find((x) => x.name === 'Trip.md'); await vfs.update(n.id, '# Trip\npack bags and passport', 'text/markdown'); });
    await syncUntil(b, async () => (await (await fetch('/api/sync')).json()).items.notes.updatedAt > 0);
    await syncUntil(a, async () => { const { vfs } = await import('/js/os/vfs.js'); const n = vfs.list(vfs.dir('Notes').id).find((x) => x.name === 'Trip.md'); return n && (await vfs.readText(n.id)).includes('passport'); });

    await a.evaluate(async () => { const { vfs } = await import('/js/os/vfs.js'); const n = vfs.list(vfs.dir('Notes').id).find((x) => x.name === 'Trip.md'); await vfs.remove(n.id); });
    await syncUntil(a, async () => (await (await fetch('/api/sync/notes')).json()).value.deleted && Object.keys((await (await fetch('/api/sync/notes')).json()).value.deleted).length === 1);
    await syncUntil(b, async () => { const { vfs } = await import('/js/os/vfs.js'); return !vfs.list(vfs.dir('Notes').id).some((n) => n.name === 'Trip.md'); });
    assert.deepEqual([a.problems, b.problems], [[], []]);
    await a.close(); await b.close();
  });

  await t.test('bookmarks, game favorites and the tab cloak follow the account', async () => {
    const a = await laptop.open('/awprox');
    await a.evaluate(async () => (await import('/js/proxy/library.js')).bookmarks.add({ url: 'https://example.com/', title: 'Example' }));
    await syncUntil(a, async () => Boolean((await (await fetch('/api/sync')).json()).items.bookmarks));
    const b = await phone.open('/awprox');
    await syncUntil(b, async () => (await import('/js/proxy/library.js')).bookmarks.has('https://example.com/'));

    const g = await laptop.open('/cloud');
    await g.evaluate(async () => (await import('/js/games/library.js')).lib.toggleFavorite('app-1234'));
    await syncUntil(g, async () => Boolean((await (await fetch('/api/sync')).json()).items.games));
    const g2 = await phone.open('/cloud');
    await syncUntil(g2, async () => (await import('/js/games/library.js')).lib.isFavorite('app-1234'));

    const c = await laptop.open('/home');
    await c.evaluate(async () => (await import('/js/core/prefs.js')).prefs.set('cloak.config', { on: true, title: 'Reading list', icon: 'book', href: '' }));
    await syncUntil(c, async () => Boolean((await (await fetch('/api/sync')).json()).items.cloak));
    const c2 = await phone.open('/updates');
    await syncUntil(c2, async () => document.title === 'Reading list');
    assert.deepEqual([a.problems, b.problems, g.problems, g2.problems, c.problems, c2.problems], [[], [], [], [], [], []]);
    for (const p of [a, b, g, g2, c, c2]) await p.close();
  });

  await t.test('settings: a new device takes the account settings instead of overwriting them, and changes reach a device already open', async () => {
    const a = await laptop.open('/os', { os: true });
    await a.evaluate(async () => {
      (await import('/js/core/prefs.js')).prefs.set('wallpaper.dim', 42);
      (await import('/js/proxy/shortcuts.js')).shortcuts.add('Laptop site', 'https://example.org/');
    });
    await syncUntil(a, async () => (await (await fetch('/api/sync/settings')).json()).value?.values?.['wallpaper.dim'] === 42);

    const b = await (await device(null)).open('/home');
    await b.evaluate(async (password) => {
      (await import('/js/core/prefs.js')).prefs.set('appearance.clock24', true); // changed before signing in, as on the setup's first step
      await (await import('/js/core/auth.js')).auth.login({ identifier: 'sam', password });
    }, PASSWORD);
    await syncUntil(b, async () => {
      const { prefs } = await import('/js/core/prefs.js');
      const { shortcuts } = await import('/js/proxy/shortcuts.js');
      return prefs.get('wallpaper.dim') === 42 && shortcuts.all().some((s) => s.name === 'Laptop site') && prefs.get('appearance.clock24') === true;
    });
    const kept = await b.evaluate(async () => (await (await fetch('/api/sync/settings')).json()).value.values);
    assert.equal(kept['wallpaper.dim'], 42, "the account kept the laptop's settings");
    assert.ok(kept['browser.shortcuts'].some((s) => s.name === 'Laptop site'), "and the laptop's site shortcut");
    assert.equal(kept['appearance.clock24'], true, "and gained the new device's own change");
    await syncUntil(a, async () => (await import('/js/core/prefs.js')).prefs.get('appearance.clock24') === true);
    assert.deepEqual([a.problems, b.problems], [[], []]);
    await a.close(); await b.close();
  });

  await t.test('a game installed on one device is on the desktop of another without opening Games', async () => {
    const a = await laptop.open('/os', { os: true });
    await a.evaluate(async () => (await import('/js/games/library.js')).lib.toggleApp({ id: '777001', name: 'Synced Racer', icon: '' }));
    await syncUntil(a, async () => ((await (await fetch('/api/sync/games')).json()).value?.apps || []).some((g) => g.name === 'Synced Racer'));
    const b = await phone.open('/os', { os: true });
    await syncUntil(b, () => [...document.querySelectorAll('.dicon-label')].some((l) => l.textContent === 'Synced Racer'));
    assert.deepEqual([a.problems, b.problems], [[], []]);
    await a.close(); await b.close();
  });

  await t.test('text files in any folder follow the account into the same folders, and moves follow too', async () => {
    const a = await laptop.open('/os', { os: true });
    await a.evaluate(async () => {
      const { vfs } = await import('/js/os/vfs.js');
      await vfs.init();
      await vfs.writeFile(vfs.dir('Desktop').id, 'Plan.txt', 'buy milk', 'text/plain');
      await vfs.writeFile((await vfs.mkdir(vfs.dir('Documents').id, 'School')).id, 'Essay.md', '# Essay', 'text/markdown');
    });
    await syncUntil(a, saved, 'Essay.md');
    const b = await phone.open('/os', { os: true });
    await syncUntil(b, fileAt, 'Documents/School/Essay.md');
    assert.equal(await b.evaluate(fileAt, 'Desktop/Plan.txt'), 'buy milk');
    assert.equal(await b.evaluate(fileAt, 'Documents/School/Essay.md'), '# Essay');

    await a.evaluate(async () => { const { vfs } = await import('/js/os/vfs.js'); await vfs.move(vfs.byName(vfs.byName(vfs.dir('Documents').id, 'School').id, 'Essay.md').id, vfs.dir('Desktop').id); });
    await syncUntil(a, () => true);
    await syncUntil(b, fileAt, 'Desktop/Essay.md');
    assert.equal(await b.evaluate(fileAt, 'Documents/School/Essay.md'), null, 'moved, not copied');
    assert.deepEqual([a.problems, b.problems], [[], []]);
    await a.close(); await b.close();
  });

  await t.test('a note grown too big to sync stays on the other devices and is not replaced by their older copy', async () => {
    const a = await laptop.open('/os', { os: true });
    const b = await phone.open('/os', { os: true });
    await a.evaluate(async () => { const { vfs } = await import('/js/os/vfs.js'); await vfs.init(); await vfs.writeFile(vfs.dir('Notes').id, 'Big.md', 'small for now', 'text/markdown'); });
    await syncUntil(a, saved, 'Big.md');
    await syncUntil(b, fileAt, 'Notes/Big.md');
    await a.evaluate(async () => { const { vfs } = await import('/js/os/vfs.js'); await vfs.update(vfs.byName(vfs.dir('Notes').id, 'Big.md').id, 'x'.repeat(70 * 1024)); });
    await syncUntil(a, () => true);
    // The phone saves something else, so its whole copy goes to the account, and the laptop takes it.
    await b.evaluate(async () => { const { vfs } = await import('/js/os/vfs.js'); await vfs.writeFile(vfs.dir('Notes').id, 'Other.md', 'from the phone', 'text/markdown'); });
    await syncUntil(b, saved, 'Other.md');
    await syncUntil(a, fileAt, 'Notes/Other.md');
    assert.equal(await b.evaluate(fileAt, 'Notes/Big.md'), 'small for now', 'the phone keeps its copy');
    assert.equal((await a.evaluate(fileAt, 'Notes/Big.md')).length, 70 * 1024, "the laptop's bigger note is not replaced by the phone's older copy");
    assert.deepEqual([a.problems, b.problems], [[], []]);
    await a.close(); await b.close();
  });
});
