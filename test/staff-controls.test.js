'use strict';
/* Owner site switches and maintenance mode. */
const test = require('node:test');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const { staffServer, client, PASSWORD } = require('./staff-helpers');
const { createSite } = require('../server/site');
const { FRAMED } = require('./helpers');

const cookieOf = (c) => [...c.jar].map(([k, v]) => `${k}=${v}`).join('; ');
const b64 = (u) => Buffer.from(u).toString('base64url');
// A WebSocket through the AWprox engine to this machine: the engine itself refuses it (403), so 403 means "reached the engine".
const wsStatus = (base, cookie) => new Promise((resolve) => {
  const ws = new WebSocket(`${base.replace('http', 'ws')}/ax/ws/${b64('ws://127.0.0.1:9/')}`, { headers: cookie ? { cookie } : {} });
  ws.on('open', () => { ws.close(); resolve(101); });
  ws.on('unexpected-response', (_q, res) => resolve(res.statusCode));
  ws.on('error', () => {});
});

test('site controls', async (t) => {
  const { srv, people, make, db } = await staffServer(t);
  for (const [n, r] of [['olive', 'owner'], ['cody', 'coowner'], ['adam', 'admin'], ['moe', 'user']]) await make(n, r);
  const anon = client(srv.base);
  const site = (patch) => people.olive.c.put('/api/admin/site', patch);

  await t.test('only the owner can read or change switches', async () => {
    for (const who of ['cody', 'adam', 'moe']) { assert.equal((await people[who].c.get('/api/admin/site')).status, 403, who); assert.equal((await people[who].c.put('/api/admin/site', { messages: false })).status, 403, who); }
    const r = await people.olive.c.get('/api/admin/site');
    assert.equal(r.json.site.signups, true);
    assert.equal(r.json.locked.ai, true, 'no AI key in this test server: locked off');
    assert.equal((await site({ nonsense: true })).status, 400);
    assert.equal((await site({ messages: 'yes' })).status, 400);
    assert.equal((await site({ ai: true })).status, 409, 'cannot turn on what .env turned off');
  });

  await t.test('switches really stop sign-ups and guests, and survive a restart', async () => {
    await site({ signups: false, guests: false });
    assert.equal((await client(srv.base).post('/api/auth/signup', { username: 'newperson', password: PASSWORD })).status, 403);
    assert.equal((await client(srv.base).post('/api/auth/guest', {})).status, 403);
    assert.equal((await anon.get('/api/auth/me')).json.features.signups, false);
    const reloaded = await createSite({ db, config: srv.app.config, log: {} });
    assert.equal(reloaded.effective('signups'), false, 'read back from the database');
    await site({ signups: true, guests: true });
    assert.equal((await client(srv.base).post('/api/auth/guest', {})).status, 201);
  });

  await t.test('maintenance keeps staff working and stops everyone else, including the proxy', async () => {
    await site({ maintenance: true, maintenanceText: 'Back at <b>5</b>' });
    // Only "/" is visited directly. The OS is asked for there when the landing page opens it in place; the other apps
    // load as OS windows (frames on this site).
    const os = (c) => c.get('/', { headers: { 'x-awx-view': 'os' } });
    const app = (c, p) => c.get(p, { headers: FRAMED });
    for (const p of ['/awprox', '/cloud', '/home', '/ai']) assert.equal((await app(anon, p)).status, 503, p);
    const page = await os(anon);
    assert.equal(page.status, 503, 'the OS');
    assert.ok(page.text.includes('Back at &#60;b&#62;5&#60;/b&#62;'), 'the message is escaped');
    // It looks like XDS Global, the site at "/", and says nothing about AWprox (apart from what the staff wrote).
    const home = await app(anon, '/awprox');
    assert.match(home.text, /<title>Back soon \| XDS Global<\/title>/);
    for (const part of ['href="/css/xds-base.css"', 'class="site-header"', 'class="site-footer"', 'XDS <b>Global</b>', 'src="/xds-logo.svg"']) assert.ok(home.text.includes(part), part);
    assert.doesNotMatch(home.text.replace('Back at &#60;b&#62;5&#60;/b&#62;', ''), /awprox|proxy/i);
    await site({ maintenanceText: '' });
    assert.match((await app(anon, '/home')).text, /We are making some improvements\. Please check back shortly\./, 'the default message');
    await site({ maintenanceText: 'Back at <b>5</b>' });
    assert.equal((await os(people.moe.c)).status, 503);
    assert.equal((await anon.get('/')).status, 200, 'the landing page stays up');
    assert.equal((await app(anon, '/admin')).status, 200, 'and the staff console');
    assert.equal((await os(people.adam.c)).status, 200, 'staff keep working');
    assert.equal(await wsStatus(srv.base, cookieOf(people.moe.c)), 503, 'the proxy stops for members');
    assert.equal(await wsStatus(srv.base, cookieOf(people.adam.c)), 403, 'but not for staff');
    assert.equal((await anon.get(`/ax/${b64('https://example.com')}/`)).status, 503);
    await site({ maintenance: false });
    assert.equal((await os(anon)).status, 200);
    assert.equal(await wsStatus(srv.base, ''), 403);
  });
});
