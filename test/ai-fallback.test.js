'use strict';
/* AI model switching: busy, broken or silent free models are swapped, account limits are respected, nothing paid is tried. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, client } = require('./helpers');
const { fakeOpenRouter } = require('./fake-openrouter');

const KEY = 'sk-or-test-key-should-never-reach-a-browser';
const ALPHA = 'vendor/alpha:free';
const BETA = 'vendor/beta:free';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function setup(t, env = {}) {
  const fake = await fakeOpenRouter();
  const srv = await startTestServer({ OPENROUTER_API_KEY: KEY, OPENROUTER_BASE_URL: fake.base, AI_FIRST_WORD_SECONDS: '1', ...env });
  t.after(async () => { fake.close(); await srv.stop(); });
  const me = client(srv.base);
  await me.post('/api/auth/guest', {});
  const body = (model = ALPHA) => ({ model, messages: [{ role: 'user', content: 'Hi' }] });
  const ask = (model) => me.post('/api/ai/chat', body(model));
  const tried = () => fake.seen.map((s) => s.body.model);
  const cookie = () => [...me.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const open = (signal) => fetch(`${srv.base}/api/ai/chat`, { method: 'POST', signal, headers: { origin: srv.base, 'content-type': 'application/json', cookie: cookie() }, body: JSON.stringify(body()) });
  return { fake, me, ask, tried, open };
}

test('ai switch: the picked model answers with no note when it works', async (t) => {
  const { ask, tried } = await setup(t);
  const r = await ask();
  assert.equal(r.status, 200);
  assert.ok(!r.text.includes('answeredBy'));
  assert.deepEqual(tried(), [ALPHA]);
});

test('ai switch: a busy model hands over, the reply says who answered, and it is rested', async (t) => {
  const { fake, ask, tried } = await setup(t);
  fake.setModel(ALPHA, '429');
  const r = await ask();
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('Hel'));
  assert.match(r.text, /"answeredBy":"Beta"/);
  assert.ok(!r.text.includes(KEY));
  assert.deepEqual(tried(), [ALPHA, BETA]);
  assert.equal((await ask()).status, 200);
  assert.deepEqual(tried(), [ALPHA, BETA, BETA], 'the busy model is not asked again straight away');
});

test('ai switch: when all are busy it says so once, then leaves OpenRouter alone until they rest', async (t) => {
  const { fake, ask, tried } = await setup(t, { AI_BUSY_REST_SECONDS: '1' });
  fake.setMode('429');
  const r = await ask();
  assert.equal(r.status, 429);
  assert.match(r.json.message, /free models are busy/i);
  assert.ok(Number(r.headers.get('retry-after')) >= 1);
  const calls = tried().length;
  assert.equal((await ask()).status, 429);
  assert.equal(tried().length, calls, 'no upstream calls while every model rests');
  fake.setMode('ok');
  await sleep(1100);
  assert.equal((await ask()).status, 200);
});

test('ai switch: one message makes at most three tries and never reaches a paid model', async (t) => {
  const { fake, ask, tried } = await setup(t);
  fake.addFree(['vendor/gamma:free', 'vendor/delta:free']);
  fake.setMode('429');
  assert.equal((await ask()).status, 429);
  assert.equal(tried().length, 3);
  assert.ok(tried().every((m) => m.endsWith(':free')));
});

test('ai switch: the per-minute account limit stops at once and pauses', async (t) => {
  const { fake, ask, tried } = await setup(t);
  fake.setMode('minute');
  const r = await ask();
  assert.equal(r.status, 429);
  assert.match(r.json.message, /this minute/i);
  assert.equal(tried().length, 1);
  assert.equal((await ask()).status, 429);
  assert.equal(tried().length, 1, 'no upstream call during the pause');
});

test('ai switch: the daily account limit stops at once and says when it returns', async (t) => {
  const { fake, ask, tried } = await setup(t);
  fake.setMode('day');
  const r = await ask();
  assert.equal(r.status, 429);
  assert.match(r.json.message, /used all of today's free AI requests.*about 3 hours/i);
  assert.equal(tried().length, 1);
});

test('ai switch: a used-up day is found from the account counter when the error does not say so', async (t) => {
  const { fake, ask } = await setup(t);
  fake.setDailyLeft(0);
  fake.setMode('429');
  const r = await ask();
  assert.equal(r.status, 429);
  assert.match(r.json.message, /used all of today's free AI requests/i);
});

for (const [how, label] of [['stream-error', 'an error before the first word'], ['empty', 'an empty reply'], ['hang', 'a silent model'], ['502', 'a provider outage'], ['404', 'a model with no endpoints']]) {
  test(`ai switch: ${label} is swapped without showing the failure`, async (t) => {
    const { fake, ask, tried } = await setup(t);
    fake.setModel(ALPHA, how);
    const r = await ask();
    assert.equal(r.status, 200);
    assert.ok(r.text.includes('Hel'));
    assert.ok(!r.text.includes('"error"'));
    assert.deepEqual(tried(), [ALPHA, BETA]);
  });
}

test('ai switch: a model that is visibly thinking is not treated as silent', async (t) => {
  const { fake, ask, tried } = await setup(t);
  fake.setModel(ALPHA, 'thinking');
  const r = await ask();
  assert.equal(r.status, 200);
  assert.ok(r.text.includes('Hel'));
  assert.ok(!r.text.includes('answeredBy'));
  assert.deepEqual(tried(), [ALPHA]);
});

for (const status of ['400', '401', '402', '403']) {
  test(`ai switch: a ${status} is shown and not retried on another model`, async (t) => {
    const { fake, ask, tried } = await setup(t);
    fake.setMode(status);
    const r = await ask();
    assert.equal(r.status, 424);
    assert.match(r.json.message, new RegExp(`upstream said ${status}`));
    assert.equal(tried().length, 1);
  });
}

test('ai switch: a privacy block says so, never reads as busy, and lifts once the setting changes', async (t) => {
  const { fake, ask, tried } = await setup(t, { AI_BUSY_REST_SECONDS: '1' });
  fake.setMode('privacy');
  const r = await ask();
  assert.equal(r.status, 424);
  assert.match(r.json.message, /privacy settings/i);
  const calls = tried().length;
  const lists = fake.accountListCalls();
  const again = await ask();
  assert.match(again.json.message, /privacy settings/i);
  assert.equal(tried().length, calls, 'no model calls during the short pause');
  fake.setMode('ok');
  await sleep(1100);
  assert.equal((await ask()).status, 200);
  assert.ok(fake.accountListCalls() > lists, 'the model list is fetched again');
});

test('ai switch: a blocked model hands over to one the account allows', async (t) => {
  const { fake, ask, tried } = await setup(t);
  fake.setModel(ALPHA, 'privacy');
  const r = await ask();
  assert.equal(r.status, 200);
  assert.match(r.text, /"answeredBy":"Beta"/);
  assert.equal((await ask()).status, 200);
  assert.deepEqual(tried(), [ALPHA, BETA, BETA]);
});

test('ai switch: models this account cannot use are not offered', async (t) => {
  const { fake, me, ask } = await setup(t);
  fake.block([BETA]);
  assert.deepEqual((await me.get('/api/ai/models')).json.models.map((m) => m.id), [ALPHA]);
  assert.equal((await ask(BETA)).status, 400);
});

test('ai switch: if the account list is down the public list is used', async (t) => {
  const { fake, me } = await setup(t);
  fake.setAccountListDown(true);
  assert.deepEqual((await me.get('/api/ai/models')).json.models.map((m) => m.id), [ALPHA, BETA]);
});

test('ai switch: leaving while a model is silent stops the tries', async (t) => {
  const { fake, tried, open } = await setup(t);
  fake.setMode('hang');
  const ctl = new AbortController();
  const pending = open(ctl.signal).catch(() => null);
  await sleep(200);
  ctl.abort();
  await pending;
  await sleep(1200);
  assert.equal(tried().length, 1);
});

test('ai switch: leaving a reply frees the slot even if the browser had stopped reading', async (t) => {
  const { fake, ask, open } = await setup(t);
  fake.setMode('flood');
  for (let i = 0; i < 2; i++) {
    const ctl = new AbortController();
    const res = await open(ctl.signal);
    assert.equal(res.status, 200);
    await sleep(200);
    ctl.abort();
  }
  await sleep(200);
  fake.setMode('ok');
  assert.equal((await ask()).status, 200);
});
