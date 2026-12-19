'use strict';
/*
 * Custom name tags (server/user-tags.js): the owner keeps a list of tags, each a name and a colour; owners and co-owners
 * give them to people ranked below them and to themselves. They show next to names wherever the role and OG tags do.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { staffServer, client } = require('./staff-helpers');

test('custom user tags', async (t) => {
  const { srv, people, make, db } = await staffServer(t);
  for (const [n, r] of [['olive', 'owner'], ['cody', 'coowner'], ['carl', 'coowner'], ['adam', 'admin'], ['moe', 'user']]) await make(n, r);
  const tagsOf = async (name) => (await people.adam.c.get(`/api/users/search?q=${name}`)).json.users.find((u) => u.username === name).tags.map((x) => x.name);
  const give = (who, whom, tags) => people[who].c.put(`/api/admin/users/${whom.id || people[whom].id}/tags`, { tags });
  const made = {};

  await t.test('only the owner makes, renames and deletes tags', async () => {
    assert.equal((await people.adam.c.get('/api/admin/tags')).status, 403, 'admins do not give tags');
    assert.equal((await people.cody.c.post('/api/admin/tags', { name: 'VIP', color: 'red' })).status, 403, 'co-owners give tags, they do not make them');
    const vip = await people.olive.c.post('/api/admin/tags', { name: '  VIP ', color: 'red' });
    assert.equal(vip.status, 201);
    assert.deepEqual([vip.json.tag.name, vip.json.tag.color], ['VIP', 'red']);
    made.vip = vip.json.tag;
    for (const [name, color] of [['Helper', 'green'], ['Artist', 'pink'], ['Builder', 'blue']]) made[name] = (await people.olive.c.post('/api/admin/tags', { name, color })).json.tag;
    assert.equal((await people.olive.c.post('/api/admin/tags', { name: 'vip', color: 'blue' })).status, 409, 'names are unique, whatever the case');
    assert.equal((await people.olive.c.post('/api/admin/tags', { name: 'Far too long for a tag', color: 'blue' })).status, 400);
    assert.equal((await people.olive.c.post('/api/admin/tags', { name: 'Odd', color: '#123456' })).status, 400, 'colours come from the palette');
    const list = await people.cody.c.get('/api/admin/tags');
    assert.deepEqual(list.json.tags.map((x) => x.name), ['VIP', 'Helper', 'Artist', 'Builder']);
    assert.equal(list.json.colors.red.length, 2, 'a light and a dark shade, like the role tags');
  });

  await t.test('owners and co-owners tag people ranked below them and themselves', async () => {
    assert.equal((await give('adam', 'moe', [made.vip.id])).status, 403, 'admins cannot give tags');
    assert.equal((await give('cody', 'olive', [made.vip.id])).status, 403, 'not someone ranked higher');
    assert.equal((await give('cody', 'carl', [made.vip.id])).status, 403, 'not someone of the same rank');
    assert.equal((await give('cody', 'moe', ['nosuchtag0'])).status, 400, 'only tags from the list');
    assert.equal((await give('cody', 'moe', [made.vip.id, made.Helper.id, made.Artist.id, made.Builder.id])).status, 400, 'up to 3 each');
    const guest = (await client(srv.base).post('/api/auth/guest', {})).json.user;
    assert.equal((await give('olive', guest, [made.vip.id])).status, 400, 'guests get no tags');

    const r = await give('cody', 'moe', [made.vip.id, made.Helper.id, made.vip.id]);
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.tags.map((x) => x.name), ['VIP', 'Helper'], 'each tag once');
    assert.deepEqual(await tagsOf('moe'), ['VIP', 'Helper'], 'everyone sees them');
    assert.equal((await give('cody', 'cody', [made.Artist.id])).status, 200, 'yourself');
    assert.equal((await give('olive', 'carl', [made.Builder.id])).status, 200, 'the owner tags co-owners');
    assert.deepEqual(await tagsOf('cody'), ['Artist']);
    assert.equal((await give('olive', 'carl', [])).status, 200, 'an empty list takes them all off');
    assert.deepEqual(await tagsOf('carl'), []);

    const users = (await people.cody.c.get('/api/admin/users')).json.users;
    const taggable = (n) => users.find((u) => u.username === n).taggable;
    assert.deepEqual(['olive', 'carl', 'cody', 'adam', 'moe'].map(taggable), [false, false, true, true, true], 'the staff list says whom you can tag');
    assert.ok(await db.get("SELECT 1 AS x FROM audit_log WHERE action = 'user.tags' AND target = 'moe'"), 'giving tags is in the audit log');
  });

  await t.test('a renamed tag changes for everyone who has it, a deleted one goes away', async () => {
    assert.equal((await people.cody.c.put(`/api/admin/tags/${made.vip.id}`, { name: 'Nope' })).status, 403);
    assert.equal((await people.olive.c.put(`/api/admin/tags/${made.vip.id}`, { name: 'Helper' })).status, 409, 'still unique');
    assert.equal((await people.olive.c.put(`/api/admin/tags/${made.vip.id}`, { name: 'Legend', color: 'yellow' })).status, 200);
    const me = (await people.moe.c.get('/api/auth/me')).json.user;
    assert.deepEqual(me.tags.map((x) => [x.name, x.colors.length]), [['Legend', 2], ['Helper', 2]], 'their own account shows it too');
    assert.equal((await people.olive.c.del(`/api/admin/tags/${made.Helper.id}`)).status, 200);
    assert.deepEqual(await tagsOf('moe'), ['Legend']);
    assert.deepEqual((await people.olive.c.get('/api/admin/tags')).json.tags.map((x) => x.name), ['Legend', 'Artist', 'Builder']);
    assert.equal((await people.olive.c.del(`/api/admin/tags/${made.Helper.id}`)).status, 404, 'gone is gone');
  });

  await t.test('the list holds up to 30 tags', async () => {
    for (let i = 3; i < 30; i++) assert.equal((await people.olive.c.post('/api/admin/tags', { name: `Tag ${i}`, color: 'gray' })).status, 201);
    assert.equal((await people.olive.c.post('/api/admin/tags', { name: 'One more', color: 'gray' })).status, 409);
  });
});
