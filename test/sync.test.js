'use strict';
/* Account sync: per-account documents shared by every device, conflict detection, limits and isolation. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, client } = require('./helpers');

const PASSWORD = 'Sturdy-Pass-Phrase-42';
const blob = (kb) => ({ text: 'x'.repeat(kb * 1024) });

test('account sync', async (t) => {
  const srv = await startTestServer({ SYNC_QUOTA_MB: '1', SYNC_MAX_ITEM_KB: '600' });
  t.after(() => srv.stop());
  const phone = client(srv.base);
  assert.equal((await phone.post('/api/auth/signup', { username: 'sam', password: PASSWORD })).status, 201);
  const laptop = client(srv.base);
  assert.equal((await laptop.post('/api/auth/login', { identifier: 'sam', password: PASSWORD })).status, 200);

  await t.test('only real accounts can sync', async () => {
    assert.notEqual((await client(srv.base).get('/api/sync')).status, 200, 'signed out');
    const guest = client(srv.base);
    await guest.post('/api/auth/guest', {});
    assert.equal((await guest.get('/api/sync')).status, 403, 'guest sessions are temporary');
  });

  await t.test('data saved on one device appears on another', async () => {
    const empty = await phone.get('/api/sync');
    assert.deepEqual(empty.json.items, {});
    assert.deepEqual(empty.json.keys, ['notes', 'bookmarks', 'aichats', 'games', 'calc', 'cloak', 'settings']);
    const put = await phone.put('/api/sync/bookmarks', { value: [{ url: 'https://example.com', title: 'Example' }], base: 0 });
    assert.equal(put.status, 200);
    const got = await laptop.get('/api/sync/bookmarks');
    assert.deepEqual(got.json.value, [{ url: 'https://example.com', title: 'Example' }]);
    assert.equal(got.json.updatedAt, put.json.updatedAt);
    assert.equal((await laptop.get('/api/sync')).json.items.bookmarks.updatedAt, put.json.updatedAt);
    assert.equal((await laptop.get('/api/sync/notes')).status, 404, 'nothing saved yet');
  });

  await t.test('a stale write is refused with the current copy so the device can merge', async () => {
    const a = await phone.put('/api/sync/calc', { value: { history: ['1+1'] }, base: 0 });
    const stale = await laptop.put('/api/sync/calc', { value: { history: ['2+2'] }, base: 0 });
    assert.equal(stale.status, 409);
    assert.deepEqual(stale.json.current, { value: { history: ['1+1'] }, updatedAt: a.json.updatedAt });
    const merged = await laptop.put('/api/sync/calc', { value: { history: ['2+2', '1+1'] }, base: stale.json.current.updatedAt });
    assert.equal(merged.status, 200);
    assert.ok(merged.json.updatedAt > a.json.updatedAt, 'versions only go up');
    assert.equal((await phone.put('/api/sync/calc', { value: { history: ['forced'] }, base: 0, force: true })).status, 200);
  });

  await t.test('unknown names, big documents and the account quota are refused', async () => {
    assert.equal((await phone.put('/api/sync/secrets', { value: 1, base: 0 })).status, 404);
    assert.equal((await phone.put('/api/sync/notes', { value: blob(700), base: 0 })).status, 413, 'over the per-item limit');
    assert.equal((await phone.put('/api/sync/notes', { base: 0 })).status, 400, 'a value is required');
    assert.equal((await phone.put('/api/sync/notes', { value: blob(500), base: 0 })).status, 200, 'bigger than the normal 64 KB API limit is fine here');
    assert.equal((await phone.put('/api/sync/aichats', { value: blob(560), base: 0 })).status, 413, 'the 1 MB account quota');
    const m = (await phone.get('/api/sync')).json;
    assert.equal(m.quotaBytes, 1048576);
    assert.ok(m.usedBytes > 500 * 1024);
  });

  await t.test('accounts are separate, and data can be deleted', async () => {
    const other = client(srv.base);
    await other.post('/api/auth/signup', { username: 'alex', password: PASSWORD });
    assert.deepEqual((await other.get('/api/sync')).json.items, {});
    assert.equal((await other.get('/api/sync/bookmarks')).status, 404);
    assert.equal((await laptop.del('/api/sync/notes')).status, 200);
    assert.equal((await phone.get('/api/sync/notes')).status, 404);
    assert.equal((await laptop.del('/api/sync')).status, 200);
    assert.deepEqual((await phone.get('/api/sync')).json.items, {});
  });
});

test('settings saved before they joined account sync are kept (migration 6)', async (t) => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const { openDatabase } = require('../server/db');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awx-migrate-'));
  const config = { data: { sqlitePath: path.join(dir, 'awprox.db') } };
  let db = await openDatabase(config);
  // An older server: settings lived in the users table and migration 6 has not run.
  await db.run("INSERT INTO users (id, username, username_lc, display_name, created_at, settings_json, settings_updated_at) VALUES ('u1', 'sam', 'sam', 'Sam', 1, ?, 1234)", ['{"wallpaper.dim":42}']);
  await db.run("INSERT INTO users (id, username, username_lc, display_name, created_at) VALUES ('u2', 'alex', 'alex', 'Alex', 1)");
  await db.run("INSERT INTO users (id, username, username_lc, is_guest, display_name, created_at, settings_json, settings_updated_at) VALUES ('g1', 'guest-1', 'guest-1', 1, 'Guest', 1, '{\"wallpaper.dim\":5}', 99)");
  await db.run('DELETE FROM schema_version WHERE version = 6');
  await db.close();
  db = await openDatabase(config);
  t.after(async () => { await db.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  assert.deepEqual(await db.all('SELECT user_id, key, value, updated_at FROM user_data'), [{ user_id: 'u1', key: 'settings', value: '{"wallpaper.dim":42}', updated_at: 1234 }]);
});
