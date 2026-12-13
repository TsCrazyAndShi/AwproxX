'use strict';
/* Owner-only server details: who may read them, and that no secret ever appears. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, client } = require('./helpers');

const ADMIN_KEY = 'panel-test-admin-key-0123456789';
const AI_KEY = 'sk-or-panel-test-key-must-not-leak';

test('owner server details', async (t) => {
  const srv = await startTestServer({ ADMIN_API_KEY: ADMIN_KEY, OPENROUTER_API_KEY: AI_KEY, OPENROUTER_BASE_URL: 'http://127.0.0.1:9/api/v1' });
  t.after(() => srv.stop());
  const { db } = srv.app.ctx;
  const who = {};
  for (const [name, role] of [['olive', 'owner'], ['cody', 'coowner'], ['adam', 'admin'], ['mira', 'user']]) {
    const c = client(srv.base);
    const r = await c.post('/api/auth/signup', { username: name, password: 'Sturdy-Pass-Phrase-42' });
    await db.run('UPDATE users SET role = ? WHERE id = ?', [role, r.json.user.id]);
    who[name] = c;
  }

  await t.test('only the owner (or the server key) can read it', async () => {
    assert.equal((await who.mira.get('/api/admin/server')).status, 403);
    assert.equal((await who.adam.get('/api/admin/server')).status, 403);
    assert.equal((await who.cody.get('/api/admin/server')).status, 403);
    assert.equal((await client(srv.base).get('/api/admin/server')).status, 403);
    assert.equal((await who.olive.get('/api/admin/server')).status, 200);
    assert.equal((await client(srv.base).get('/api/admin/server', { headers: { 'x-admin-key': ADMIN_KEY } })).status, 200);
  });

  await t.test('it reports flags and counts, and never a secret', async () => {
    const r = await who.olive.get('/api/admin/server');
    assert.equal(r.json.features.ai, true);
    assert.equal(r.json.features.adminKey, true);
    assert.equal(r.json.counts.owners, 1);
    assert.equal(r.json.counts.coowners, 1);
    assert.equal(r.json.counts.admins, 1);
    assert.equal(r.json.counts.accounts, 4);
    assert.ok(r.json.counts.updates >= 5);
    assert.ok(typeof r.json.runtime.uptimeSeconds === 'number');
    for (const secret of [ADMIN_KEY, AI_KEY, '127.0.0.1:9', 'olive']) assert.ok(!r.text.includes(secret), `leaked ${secret}`);
  });
});
