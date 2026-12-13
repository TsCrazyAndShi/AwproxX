'use strict';
/* Per-user staff tools and the audit log. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { staffServer, client } = require('./staff-helpers');
const { csvCell } = require('../server/audit');

test('staff user tools', async (t) => {
  const { srv, people, make, db } = await staffServer(t);
  for (const [n, r] of [['olive', 'owner'], ['cody', 'coowner'], ['adam', 'admin'], ['adele', 'admin'], ['moe', 'user'], ['tess', 'user']]) await make(n, r);

  await t.test('kick, warn and mute follow rank', async () => {
    assert.equal((await people.adam.c.post(`/api/admin/users/${people.adele.id}/kick`, {})).status, 403, 'not a peer');
    assert.equal((await people.adam.c.post(`/api/admin/users/${people.adam.id}/kick`, {})).status, 400, 'not yourself');
    assert.equal((await people.adam.c.post(`/api/admin/users/${people.tess.id}/warn`, { text: 'x' })).status, 400, 'too short');
    const warned = await people.adam.c.post(`/api/admin/users/${people.tess.id}/warn`, { text: 'Please stop spamming' });
    assert.deepEqual([warned.status, warned.json.delivered], [201, false]);
    assert.equal(Number((await db.get('SELECT COUNT(*) AS n FROM user_warnings WHERE user_id = ? AND seen_at = 0', [people.tess.id])).n), 1, 'kept until they are back');
    const dm = (await people.moe.c.post('/api/chat/dm', { userId: people.tess.id })).json.conversation;
    assert.equal((await people.adam.c.post(`/api/admin/users/${people.moe.id}/mute`, { minutes: 5 })).status, 200);
    const blocked = await people.moe.c.post(`/api/chat/conversations/${dm.id}/messages`, { body: 'hello' });
    assert.equal(blocked.status, 403);
    assert.match(blocked.json.message, /muted/i);
    await people.adam.c.del(`/api/admin/users/${people.moe.id}/mute`);
    assert.equal((await people.moe.c.post(`/api/chat/conversations/${dm.id}/messages`, { body: 'hello' })).status, 201);
    assert.equal((await people.adam.c.post(`/api/admin/users/${people.tess.id}/kick`, {})).status, 200);
    assert.equal((await people.tess.c.get('/api/auth/me')).json.user, null, 'their session is gone');
  });

  await t.test('a reset link gets an email-less account back in, for co-owners and owners only', async () => {
    assert.equal((await people.adam.c.post(`/api/admin/users/${people.moe.id}/reset-link`, {})).status, 403);
    assert.equal((await people.cody.c.post(`/api/admin/users/${people.olive.id}/reset-link`, {})).status, 403);
    const r = await people.cody.c.post(`/api/admin/users/${people.moe.id}/reset-link`, {});
    assert.equal(r.status, 200);
    const token = r.json.link.split('#reset=')[1];
    assert.equal((await client(srv.base).post('/api/auth/password/reset', { token, password: 'A-Brand-New-Passw0rd!' })).status, 200);
    assert.equal((await client(srv.base).post('/api/auth/login', { identifier: 'moe', password: 'A-Brand-New-Passw0rd!' })).status, 200);
  });

  await t.test('staff notes and the audit log', async () => {
    assert.equal((await people.moe.c.get(`/api/admin/users/${people.tess.id}/notes`)).status, 403);
    const n = await people.adam.c.post(`/api/admin/users/${people.tess.id}/notes`, { text: 'Second warning' });
    assert.equal(n.status, 201);
    assert.equal((await people.adele.c.del(`/api/admin/notes/${n.json.id}`)).status, 403);
    assert.equal((await people.cody.c.get(`/api/admin/users/${people.tess.id}/notes`)).json.notes[0].text, 'Second warning');
    await people.adele.c.post(`/api/admin/users/${people.tess.id}/notes`, { text: 'A note from Adele' });
    const mine = (await people.adele.c.get('/api/admin/audit')).json;
    assert.equal(mine.scope, 'mine');
    assert.ok(mine.entries.length && mine.entries.every((e) => e.actorName === 'adele'), 'an admin only sees their own');
    const all = (await people.cody.c.get('/api/admin/audit?limit=200')).json;
    assert.equal(all.scope, 'all');
    for (const a of ['user.kick', 'user.warn', 'user.mute', 'user.reset_link', 'user.note']) assert.ok(all.entries.some((e) => e.action === a), a);
    assert.equal((await people.cody.c.get('/api/admin/audit.csv')).status, 403);
    const csv = await people.olive.c.get('/api/admin/audit.csv');
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get('content-type'), /text\/csv/);
    assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`, 'spreadsheet formulas are neutralised');
  });
});
