'use strict';
/** The merge rules behind account sync, and the Calculator unit converter. Runs the real modules in Chrome or Edge. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, gotoApp } = require('./helpers');
const { chrome } = require('./panic-helpers');

test('sync merge rules and unit converter', { skip: chrome ? false : 'no Chrome found', timeout: 90000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const page = await browser.newPage();
  await gotoApp(page, srv.base, `/home`, { waitUntil: 'networkidle2' });
  const run = (fn, ...args) => page.evaluate(fn, ...args);

  await t.test('bookmarks and calculator history are combined without duplicates', async () => {
    const r = await run(async () => {
      const m = await import('/js/core/sync-data.js');
      return {
        marks: m.mergeBookmarks([{ url: 'a', title: 'A' }, { url: 'b' }], [{ url: 'b' }, { url: 'c' }]).map((b) => b.url),
        calc: m.mergeCalc({ history: [{ e: '1+1', r: '2' }], mem: 0 }, { history: [{ e: '1+1', r: '2' }, { e: '2*3', r: '6' }], mem: 9 }),
      };
    });
    assert.deepEqual(r.marks, ['a', 'b', 'c']);
    assert.deepEqual(r.calc, { history: [{ e: '1+1', r: '2' }, { e: '2*3', r: '6' }], mem: 9 });
  });

  await t.test('games merge keeps the newest "recent" entry per game and every game added on either device', async () => {
    const g = await run(async () => (await import('/js/core/sync-data.js')).mergeGames(
      { favorites: [1, 2], library: [1], recent: [{ id: 1, at: 5 }], custom: [{ id: '11', name: 'A', url: 'https://now.gg/play/x/11/a' }], apps: [{ id: '11', name: 'A', icon: '' }] },
      { favorites: [2, 3], library: [], recent: [{ id: 1, at: 9 }, { id: 2, at: 7 }], custom: [{ id: '11', name: 'A', url: 'https://now.gg/play/x/11/a' }, { id: '12', name: 'B', url: 'https://now.gg/play/x/12/b' }], apps: [{ id: '12', name: 'B', icon: '' }] },
    ));
    assert.deepEqual(g.favorites, [1, 2, 3]);
    assert.deepEqual(g.library, [1]);
    assert.deepEqual(g.recent, [{ id: 1, at: 9 }, { id: 2, at: 7 }]);
    assert.deepEqual(g.custom.map((x) => x.id), ['11', '12']);
    assert.deepEqual(g.apps.map((x) => x.id), ['11', '12'], 'games added as apps on either device');
    const old = await run(async () => (await import('/js/core/sync-data.js')).mergeGames({ favorites: [1], library: [], recent: [] }, { favorites: [], library: [], recent: [] }));
    assert.deepEqual([old.custom, old.apps], [[], []], 'data saved before added games and game apps existed still merges');
  });

  await t.test('a fresh device takes the account cloak; a device with choices keeps its own', async () => {
    const r = await run(async () => {
      const m = await import('/js/core/sync-data.js');
      const set = { on: true, title: 'Notes', icon: 'notes', href: '' };
      const off = { on: false, title: '', icon: 'default', href: '' };
      return { fresh: m.mergeCloak({ cloak: off }, { cloak: set }).cloak.title, mine: m.mergeCloak({ cloak: { ...set, title: 'Mine' } }, { cloak: set }).cloak.title };
    });
    assert.deepEqual(r, { fresh: 'Notes', mine: 'Mine' });
  });

  await t.test('settings: the latest change of each setting wins, and one never changed here takes the account copy', async () => {
    const r = await run(async () => {
      const { mergeSettings } = await import('/js/core/sync-data.js');
      const mine = { values: { 'wallpaper.dim': 18, 'appearance.clock24': true, 'dock.labels': false }, at: { 'appearance.clock24': 50, 'dock.labels': 5 } };
      const theirs = { values: { 'wallpaper.dim': 42, 'appearance.clock24': false, 'dock.labels': true }, at: { 'wallpaper.dim': 10, 'appearance.clock24': 20, 'dock.labels': 9 } };
      return { merged: mergeSettings(mine, theirs), old: mergeSettings(mine, { 'wallpaper.dim': 30 }).values };
    });
    assert.deepEqual(r.merged, { values: { 'wallpaper.dim': 42, 'appearance.clock24': true, 'dock.labels': true }, at: { 'wallpaper.dim': 10, 'appearance.clock24': 50, 'dock.labels': 9 } });
    assert.deepEqual(r.old, { 'wallpaper.dim': 30, 'appearance.clock24': true, 'dock.labels': false }, 'a copy saved before per-setting times counts as the account copy');
  });

  await t.test('chats: the newer copy of a chat wins and chats from both devices are kept', async () => {
    const r = await run(async () => {
      const m = await import('/js/ai/sync.js');
      const out = m.mergeChats({ chats: [{ id: 'a', title: 'old', updated: 1, messages: [{}] }, { id: 'b', updated: 5, messages: [{}] }] }, { chats: [{ id: 'a', title: 'new', updated: 9, messages: [{}] }, { id: 'c', updated: 2, messages: [{}] }] });
      return out.chats.map((c) => `${c.id}:${c.title || ''}`);
    });
    assert.deepEqual(r, ['a:new', 'b:', 'c:']);
  });

  await t.test('notes: the latest edit or deletion of each note wins', async () => {
    const r = await run(async () => {
      const { mergeNotes } = await import('/js/os/notes-sync.js');
      const n = (text, modified) => ({ name: 'x.md', text, modified, pinned: false });
      const now = Date.now();
      const both = mergeNotes({ notes: { s1: n('mine', 5) }, deleted: {} }, { notes: { s1: n('theirs', 9) }, deleted: {} });
      const gone = mergeNotes({ notes: { s1: n('mine', 5) }, deleted: {} }, { notes: {}, deleted: { s1: now } });
      const revived = mergeNotes({ notes: { s1: n('edited later', now + 5000) }, deleted: {} }, { notes: {}, deleted: { s1: now } });
      const union = mergeNotes({ notes: { a: n('a', 1) }, deleted: {} }, { notes: { b: n('b', 2) }, deleted: {} });
      return { both: both.notes.s1.text, gone: [Object.keys(gone.notes).length, Object.keys(gone.deleted)], revived: revived.notes.s1.text, union: Object.keys(union.notes).sort() };
    });
    assert.deepEqual(r, { both: 'theirs', gone: [0, ['s1']], revived: 'edited later', union: ['a', 'b'] });
  });

  await t.test('the unit converter is accurate', async () => {
    const r = await run(async () => {
      const { convert, formatResult } = await import('/js/os/apps/calc-units.js');
      let bad = '';
      try { convert('Length', 'm', 'parsec', 1); } catch (e) { bad = e.message; }
      return [convert('Length', 'mi', 'km', 1), convert('Mass', 'lb', 'kg', 10), convert('Temperature', '°C', '°F', 100), convert('Temperature', 'K', '°C', 0), convert('Speed', 'km/h', 'mph', 100), convert('Data', 'GB', 'MB', 2), formatResult(0.1 + 0.2), bad];
    });
    assert.ok(Math.abs(r[0] - 1.609344) < 1e-9);
    assert.ok(Math.abs(r[1] - 4.5359237) < 1e-9);
    assert.equal(r[2], 212);
    assert.ok(Math.abs(r[3] + 273.15) < 1e-9);
    assert.ok(Math.abs(r[4] - 62.1371192) < 1e-6);
    assert.equal(r[5], 2048);
    assert.equal(r[6], '0.3');
    assert.equal(r[7], 'Unknown unit');
  });
});
