'use strict';
/* Update log: public to read, staff post, edits follow ownership. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { staffServer, client, ADMIN_KEY } = require('./staff-helpers');

test('update log', async (t) => {
  const { srv, people, make } = await staffServer(t);
  for (const [n, r] of [['cody', 'coowner'], ['adam', 'admin'], ['adele', 'admin'], ['moe', 'user']]) await make(n, r);
  const anon = client(srv.base);
  const titles = async () => (await anon.get('/api/updates')).json.updates;

  await t.test('anyone can read it, with starter entries and no author ids', async () => {
    const r = await anon.get('/api/updates');
    assert.equal(r.status, 200);
    assert.ok(r.json.updates.length >= 5 && r.json.updates.every((u) => u.title && u.createdAt));
    assert.ok(!r.text.includes(people.adam.id));
    assert.deepEqual(r.json.kinds, ['feature', 'improvement', 'fix', 'security', 'notice']);
  });

  await t.test('only staff can post, and input is checked', async () => {
    assert.equal((await anon.post('/api/admin/updates', { title: 'Nope', body: 'x' })).status, 403);
    assert.equal((await people.moe.c.post('/api/admin/updates', { title: 'Nope', body: 'x' })).status, 403);
    assert.equal((await people.adam.c.post('/api/admin/updates', { title: 'Bad kind', body: 'x', kind: 'rocket' })).status, 400);
    assert.equal((await people.adam.c.post('/api/admin/updates', { title: 'ab', body: 'x' })).status, 400);
    assert.equal((await people.adam.c.post('/api/admin/updates', { title: 'No details', body: '' })).status, 400);
  });

  await t.test('edits and deletes follow ownership', async () => {
    const made = await people.adam.c.post('/api/admin/updates', { title: 'Faster pages', body: 'Line one\nLine two', kind: 'improvement', version: '2.0' });
    assert.equal(made.status, 201);
    assert.equal(made.json.update.body, 'Line one\nLine two', 'line breaks are kept');
    assert.equal(made.json.update.authorName, 'adam');
    const id = made.json.update.id;
    assert.equal((await people.adele.c.patch(`/api/admin/updates/${id}`, { title: 'Hijack' })).status, 403, 'another admin cannot edit it');
    assert.equal((await people.adele.c.del(`/api/admin/updates/${id}`)).status, 403);
    assert.equal((await people.adam.c.patch(`/api/admin/updates/${id}`, { title: 'Faster pages!' })).json.update.title, 'Faster pages!');
    assert.equal((await people.cody.c.patch(`/api/admin/updates/${id}`, { pinned: true })).json.update.pinned, true, 'a co-owner can edit any');
    assert.equal((await titles())[0].id, id, 'pinned posts come first');
    assert.equal((await people.cody.c.del(`/api/admin/updates/${id}`)).status, 200);
    assert.equal((await titles()).some((u) => u.id === id), false);
    assert.equal((await people.cody.c.del(`/api/admin/updates/${id}`)).status, 404);
  });

  await t.test('the admin list says what each person may edit', async () => {
    const mine = await people.adam.c.post('/api/admin/updates', { title: 'Adam post', body: 'x' });
    const as = async (who) => Object.fromEntries((await people[who].c.get('/api/admin/updates')).json.updates.filter((u) => u.title === 'Adam post' || u.authorName === 'AWprox team').slice(0, 2).map((u) => [u.title, u.canEdit]));
    assert.equal((await as('adam'))['Adam post'], true);
    assert.equal((await as('adele'))['Adam post'], false);
    assert.equal((await as('cody'))['Adam post'], true);
    assert.equal((await people.moe.c.get('/api/admin/updates')).status, 403);
    await people.adam.c.del('/api/admin/updates/' + mine.json.update.id);
  });

  await t.test('the server admin key can post too', async () => {
    const r = await anon.post('/api/admin/updates', { title: 'From the server key', body: 'ok' }, { headers: { 'x-admin-key': ADMIN_KEY } });
    assert.equal(r.status, 201);
    assert.equal(r.json.update.authorName, 'Server admin key');
  });
});
