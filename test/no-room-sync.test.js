'use strict';
/** Account sync on a device with no storage room left: what it cannot keep stays on the account and on the other devices. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, chrome } = require('./sync-helpers');
const { roomIn, askAgain, refuseAfter, listing } = require('./room-helpers');

const REASON = 'This browser has no room left.';

test('a device without room takes no note away from the account', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const { srv, account, device } = await setup(t);
  const sam = await account('sam');
  const phone = await device(sam);
  const room = await roomIn(phone.ctx, srv.base);
  await room(3e6);
  const a = await (await device(sam)).open('/os', { os: true });
  const b = await phone.open('/os', { os: true });
  await b.evaluateOnNewDocument(refuseAfter);

  /** Syncs once, after what is already under way, and returns the error shown for notes in Settings. */
  const sync = (page) => page.evaluate(async () => {
    const { sync: engine } = await import('/js/core/sync.js');
    for (let i = 0; i < 400 && (!engine.active || engine.busy); i++) await new Promise((r) => setTimeout(r, 50));
    await engine.syncNow();
    return engine.snapshot().find((i) => i.key === 'notes').error;
  });
  const write = (page, name, text) => page.evaluate(async (n, x) => { const { vfs } = await import('/js/os/vfs.js'); await vfs.writeFile(vfs.dir('Notes').id, n, x, 'text/markdown'); }, name, text);
  const remove = (page, name) => page.evaluate(async (n) => { const { vfs } = await import('/js/os/vfs.js'); await vfs.remove(vfs.byName(vfs.dir('Notes').id, n).id); }, name);
  const notes = async (page) => (await page.evaluate(listing)).filter((l) => l.startsWith('Notes/')).map((l) => l.slice(6));
  const reload = async () => { await b.reload({ waitUntil: 'networkidle2' }); await b.waitForSelector('.os-dock', { timeout: 20000 }); };
  const onAccount = async () => { const { value } = (await sam.c.get('/api/sync/notes')).json; return [Object.values(value.notes).map((n) => `${n.name}: ${n.text}`).sort(), Object.keys(value.deleted).length]; };
  const full = async () => { await room(1); await b.evaluate(askAgain); };

  await write(a, 'Trip.md', 'pack bags');
  assert.equal(await sync(a), '');
  assert.equal(await sync(b), '');
  assert.deepEqual(await notes(b), ['Trip.md: pack bags']);

  await t.test('a note it has no room for: that is said, and the note is not taken for deleted', async () => {
    await full();
    await write(a, 'Plan.md', 'buy milk');
    await sync(a);
    assert.equal(await sync(b), REASON);
    assert.deepEqual(await notes(b), ['Trip.md: pack bags'], 'it is not shown either');
    await reload();
    assert.equal(await sync(b), REASON);
    assert.deepEqual(await onAccount(), [['Plan.md: buy milk', 'Trip.md: pack bags'], 0]);
    await room(5e6);
    assert.equal(await sync(b), '');
    assert.deepEqual(await notes(b), ['Plan.md: buy milk', 'Trip.md: pack bags']);
    assert.deepEqual(await onAccount(), [['Plan.md: buy milk', 'Trip.md: pack bags'], 0]);
  });

  await t.test('a deletion from another device comes through, although a new note does not', async () => {
    await full();
    await remove(a, 'Trip.md');
    await write(a, 'Ideas.md', 'a rocket');
    await sync(a);
    assert.equal(await sync(b), REASON);
    assert.deepEqual(await notes(b), ['Plan.md: buy milk']);
    await room(5e6);
    assert.equal(await sync(b), '');
    assert.deepEqual(await notes(b), ['Ideas.md: a rocket', 'Plan.md: buy milk']);
    assert.deepEqual(await onAccount(), [['Ideas.md: a rocket', 'Plan.md: buy milk'], 1]);
  });

  await t.test('room for a note but not for a second save: it arrives once, not once more later', async () => {
    await write(a, 'List.md', 'eggs');
    await sync(a);
    await b.evaluate(() => { window.__left = 1; });
    await sync(b);
    await b.evaluate(() => { window.__left = Infinity; });
    await sync(b);
    assert.deepEqual(await notes(b), ['Ideas.md: a rocket', 'List.md: eggs', 'Plan.md: buy milk']);
    assert.deepEqual(await onAccount(), [['Ideas.md: a rocket', 'List.md: eggs', 'Plan.md: buy milk'], 1]);
  });

  const all = ['Ideas.md: a rocket', 'List.md: eggs', 'Plan.md: buy milk'];

  await t.test('a disk so full that the browser cannot open its files: they are not taken for deleted', async () => {
    await b.evaluate(() => sessionStorage.setItem('awx.test.diskFull', '1'));
    await reload();
    assert.equal(await sync(b), REASON);
    assert.deepEqual(await notes(b), []);
    assert.deepEqual(await onAccount(), [all, 1]);
    await b.evaluate(() => sessionStorage.removeItem('awx.test.diskFull'));
    await reload();
    assert.equal(await sync(b), '');
    assert.deepEqual(await notes(b), all);
    assert.deepEqual(await onAccount(), [all, 1]);
  });

  await t.test('files the browser threw away to make room come back from the account', async () => {
    const cdp = await b.createCDPSession();
    await cdp.send('Storage.clearDataForOrigin', { origin: srv.base, storageTypes: 'indexeddb' });
    await reload();
    assert.equal(await sync(b), '');
    assert.deepEqual(await notes(b), all);
    assert.deepEqual(await onAccount(), [all, 1]);
  });

  await t.test('a note deleted here is still deleted everywhere', async () => {
    await remove(b, 'List.md');
    await sync(b);
    await sync(a);
    assert.deepEqual(await notes(a), ['Ideas.md: a rocket', 'Plan.md: buy milk']);
    assert.deepEqual(await onAccount(), [['Ideas.md: a rocket', 'Plan.md: buy milk'], 2]);
  });

  assert.deepEqual([a.problems, b.problems], [[], []]);
});
