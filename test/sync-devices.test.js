'use strict';
/** Account sync end to end: two separate browsers, one account. What you do on one shows up on the other. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, syncUntil, chrome } = require('./sync-helpers');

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
});
