'use strict';
/* Home screen staff messages: random for everyone, posted by staff, photos checked by content, rank rules. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { staffServer, client } = require('./staff-helpers');
const { STARTERS, sniffImage } = require('../server/home-messages');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

test('home messages', async (t) => {
  const { srv, people, make } = await staffServer(t);
  for (const [n, r] of [['olive', 'owner'], ['cody', 'coowner'], ['adam', 'admin'], ['adele', 'admin'], ['moe', 'user']]) await make(n, r);
  const anon = client(srv.base);
  const photo = (who, body, type = 'image/png', q = '') => people[who].c(`/api/admin/messages/photo${q}`, { method: 'POST', raw: true, body, headers: { 'content-type': type } });

  await t.test('anyone gets a random message, and "not" skips the one on screen', async () => {
    const seen = new Set();
    let last = '';
    for (let i = 0; i < 30; i++) {
      const r = await anon.get(`/api/home/message${last ? `?not=${last}` : ''}`);
      assert.equal(r.status, 200);
      assert.equal(r.json.enabled, true);
      assert.equal(r.json.count, STARTERS.length);
      assert.notEqual(r.json.message.id, last, 'never the same one twice in a row');
      last = r.json.message.id;
      seen.add(last);
    }
    assert.ok(seen.size >= 3, 'it really is random');
    assert.ok(!('author_id' in (await anon.get('/api/home/message')).json.message));
  });

  await t.test('only staff can post, and text is checked', async () => {
    assert.equal((await anon.post('/api/admin/messages', { text: 'hi' })).status, 403);
    assert.equal((await people.moe.c.post('/api/admin/messages', { text: 'hi' })).status, 403);
    assert.equal((await people.adam.c.post('/api/admin/messages', { text: '' })).status, 400);
    assert.equal((await people.adam.c.post('/api/admin/messages', { text: 'x'.repeat(281) })).status, 400);
    const r = await people.adam.c.post('/api/admin/messages', { text: 'Hello from an admin\nline two' });
    assert.equal(r.status, 201);
    assert.deepEqual(r.json.message.by, { name: 'adam', role: 'admin' });
    assert.equal(r.json.message.text, 'Hello from an admin\nline two');
  });

  await t.test('photos are identified by their content, not what the client claims', async () => {
    assert.equal(sniffImage(PNG).type, 'image/png');
    assert.equal(sniffImage(Buffer.from('<script>alert(1)</script>   ')), null);
    assert.equal((await photo('moe', PNG)).status, 403);
    assert.equal((await photo('adam', Buffer.from('<html><script>alert(1)</script></html>'))).status, 400, 'HTML pretending to be a PNG');
    assert.equal((await photo('adam', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'), 'image/svg+xml')).status, 400, 'SVG is not accepted');
    const made = await photo('adam', PNG, 'image/png', `?text=${encodeURIComponent('Look at this')}`);
    assert.equal(made.status, 201);
    assert.equal(made.json.message.text, 'Look at this');
    const img = await anon.get(made.json.message.photo);
    assert.equal(img.status, 200);
    assert.equal(img.headers.get('content-type'), 'image/png');
    assert.equal(img.headers.get('x-content-type-options'), 'nosniff');
    assert.match(img.headers.get('content-security-policy'), /sandbox/);
    await people.adam.c.del(`/api/admin/messages/${made.json.message.id}`);
    assert.equal((await anon.get(made.json.message.photo)).status, 404, 'deleting removes the photo');
  });

  await t.test('you can change your own, and those of people ranked below you', async () => {
    const mine = (await people.adam.c.post('/api/admin/messages', { text: 'Adam wrote this' })).json.message;
    const boss = (await people.cody.c.post('/api/admin/messages', { text: 'Cody wrote this' })).json.message;
    assert.equal((await people.adele.c.patch(`/api/admin/messages/${mine.id}`, { text: 'hacked' })).status, 403, 'another admin');
    assert.equal((await people.adam.c.del(`/api/admin/messages/${boss.id}`)).status, 403, 'an admin cannot delete a co-owner');
    assert.equal((await people.adam.c.patch(`/api/admin/messages/${mine.id}`, { text: 'Adam edited this' })).json.message.text, 'Adam edited this');
    assert.equal((await people.cody.c.del(`/api/admin/messages/${mine.id}`)).status, 200, 'a co-owner can remove an admin post');
    assert.equal((await people.olive.c.del(`/api/admin/messages/${boss.id}`)).status, 200, 'the owner can remove anything');
  });

  await t.test('the owner switch hides them from everyone', async () => {
    assert.equal((await people.olive.c.put('/api/admin/site', { messages: false })).status, 200);
    const off = await anon.get('/api/home/message');
    assert.deepEqual([off.json.enabled, off.json.message], [false, null]);
    await people.olive.c.put('/api/admin/site', { messages: true });
    assert.ok((await anon.get('/api/home/message')).json.message);
  });
});
