'use strict';
/* AI relay: free models only, key stays server side, streaming, validation and error mapping, against a fake OpenRouter. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, client } = require('./helpers');
const { fakeOpenRouter } = require('./fake-openrouter');

const KEY = 'sk-or-test-key-should-never-reach-a-browser';
test('ai: relay', async (t) => {
  const fake = await fakeOpenRouter();
  const srv = await startTestServer({ OPENROUTER_API_KEY: KEY, OPENROUTER_BASE_URL: fake.base, AI_MAX_INPUT_CHARS: '600' });
  t.after(async () => { await srv.stop(); fake.close(); });
  const anon = client(srv.base);
  const me = client(srv.base);
  await me.post('/api/auth/guest', {});
  const ask = (over = {}) => me.post('/api/ai/chat', { model: 'vendor/alpha:free', messages: [{ role: 'user', content: 'Hi' }], ...over });

  await t.test('status is public and needs no sign-in', async () => assert.equal((await anon.get('/api/ai/status')).json.enabled, true));
  await t.test('models and chat need a session', async () => {
    assert.equal((await anon.get('/api/ai/models')).status, 401);
    assert.equal((await anon.post('/api/ai/chat', {})).status, 401);
  });
  await t.test('only free text models are listed and the key never leaves the server', async () => {
    const r = await me.get('/api/ai/models');
    assert.deepEqual(r.json.models.map((m) => m.id), ['vendor/alpha:free', 'vendor/beta:free']);
    assert.equal(r.json.models[0].name, 'Alpha');
    assert.equal(r.json.models[0].vision, true);
    assert.ok(!r.text.includes(KEY));
  });
  await t.test('replies stream through with the key added server side', async () => {
    const r = await ask({ system: 'Be brief.', temperature: 0.4 });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/event-stream/);
    assert.ok(r.text.includes('Hel') && r.text.includes('[DONE]'));
    assert.ok(!r.text.includes(KEY));
    const sent = fake.seen.at(-1);
    assert.equal(sent.auth, `Bearer ${KEY}`);
    assert.equal(sent.body.stream, true);
    assert.equal(sent.body.messages[0].role, 'system');
    assert.equal(sent.body.temperature, 0.4);
    assert.equal(sent.body.max_tokens, 2048);
  });
  await t.test('a paid, unknown or router model is refused before any upstream call', async () => {
    const before = fake.seen.length;
    for (const model of ['vendor/paid', 'openrouter/auto', 'vendor/pics:free', 'vendor/music:free', 'nope', '']) assert.equal((await ask({ model })).status, 400, model);
    assert.equal(fake.seen.length, before);
  });
  await t.test('bad input is rejected', async () => {
    assert.equal((await ask({ messages: [] })).status, 400);
    assert.equal((await ask({ messages: [{ role: 'system', content: 'x' }] })).status, 400);
    assert.equal((await ask({ messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }] })).status, 400);
    assert.equal((await ask({ messages: [{ role: 'user', content: 'x'.repeat(700) }] })).status, 413);
  });
  await t.test('a screen picture goes to a model that can see images, as an image part of the last message', async () => {
    const shot = `data:image/jpeg;base64,${Buffer.alloc(90_000, 7).toString('base64')}`; // more than the 64 KB other requests may send
    const r = await ask({ messages: [{ role: 'user', content: 'What is on my screen?', image: shot }] });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(fake.seen.at(-1).body.messages.at(-1), { role: 'user', content: [{ type: 'text', text: 'What is on my screen?' }, { type: 'image_url', image_url: { url: shot } }] });
    const before = fake.seen.length;
    assert.equal((await ask({ model: 'vendor/beta:free', messages: [{ role: 'user', content: 'x', image: shot }] })).status, 400, 'a model that cannot see images');
    for (const image of ['https://evil.example/x.png', 'data:text/html;base64,PGI+', `data:image/png;base64,${'A'.repeat(3_000_000)}`]) {
      assert.ok([400, 413].includes((await ask({ messages: [{ role: 'user', content: 'x', image }] })).status), image.slice(0, 24));
    }
    assert.equal(fake.seen.length, before, 'refused before any upstream call');
  });
  await t.test('a busy free model becomes a clear 429', async () => {
    fake.setMode('429');
    const r = await ask();
    fake.setMode('ok');
    assert.equal(r.status, 429);
    assert.match(r.json.error?.message || r.text, /free models are busy/i);
  });
});

test('ai: disabled without a key', async (t) => {
  const srv = await startTestServer({ OPENROUTER_API_KEY: '' });
  t.after(() => srv.stop());
  const me = client(srv.base);
  await me.post('/api/auth/guest', {});
  assert.equal((await me.get('/api/ai/status')).json.enabled, false);
  assert.equal((await me.get('/api/ai/models')).status, 503);
  assert.equal((await me.post('/api/ai/chat', { model: 'a', messages: [{ role: 'user', content: 'hi' }] })).status, 503);
});
