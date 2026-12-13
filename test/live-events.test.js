'use strict';
/* Admin abuse over the live channel: who can start what, who receives it, limits, stopping, announcements. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { io: connect } = require('socket.io-client');
const { staffServer, client } = require('./staff-helpers');

const cookieOf = (c) => [...c.jar].map(([k, v]) => `${k}=${v}`).join('; ');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('live events', async (t) => {
  const { srv, people, make, db } = await staffServer(t);
  for (const [n, r] of [['olive', 'owner'], ['cody', 'coowner'], ['adam', 'admin'], ['adele', 'admin'], ['moe', 'user'], ['tess', 'user']]) await make(n, r);
  const sockets = [];
  t.after(() => sockets.forEach((s) => s.close()));
  const listen = (who) => new Promise((resolve, reject) => {
    const s = connect(`${srv.base}/live`, { transports: ['websocket'], extraHeaders: { origin: srv.base, ...(who ? { cookie: cookieOf(people[who].c) } : {}) } });
    s.log = [];
    s.onAny((name, p) => s.log.push({ name, p }));
    s.once('state', (st) => { s.state = st; resolve(s); });
    s.once('connect_error', reject);
    sockets.push(s);
  });
  const got = async (s, name, pred = () => true, ms = 2500) => { const t0 = Date.now(); for (;;) { const e = s.log.find((x) => x.name === name && pred(x.p)); if (e) return e.p; if (Date.now() - t0 > ms) throw new Error(`no ${name}`); await sleep(15); } };
  const fire = (who, body) => people[who].c.post('/api/admin/effects', body);
  const stopAll = () => people.olive.c.del('/api/admin/effects');
  const visitor = await listen(null);
  const moe = await listen('moe');
  const tess = await listen('tess');

  await t.test('only staff can start one, and input is checked', async () => {
    assert.equal((await client(srv.base).post('/api/admin/effects', { type: 'disto' })).status, 403);
    assert.equal((await people.moe.c.post('/api/admin/effects', { type: 'disto' })).status, 403);
    assert.equal((await fire('olive', { type: 'nope' })).status, 400);
    assert.equal((await fire('olive', { type: 'shout' })).status, 400, 'Shout needs words');
    assert.equal((await fire('adam', { type: 'disto', seconds: 31 })).status, 400, 'admins are capped at 30s');
    assert.equal((await fire('olive', { type: 'disto', seconds: 301 })).status, 400, 'even the owner has a limit');
  });

  await t.test('an effect reaches everyone, including visitors, and late joiners catch up', async () => {
    const r = await fire('adam', { type: 'disto', seconds: 10 });
    assert.equal(r.status, 201);
    assert.equal(r.json.effect.reached, 3, 'staff are told how many open pages it reached');
    const e = await got(visitor, 'effect:start', (x) => x.id === r.json.effect.id);
    assert.deepEqual([e.type, e.by.name, e.by.role], ['disto', 'adam', 'admin']);
    assert.ok(e.remainingMs > 8000 && e.remainingMs <= 10000);
    await got(moe, 'effect:start', (x) => x.id === e.id);
    const late = await listen(null);
    assert.equal(late.state.effects[0].id, e.id, 'someone arriving mid-effect sees it too');
    assert.equal((await fire('adam', { type: 'snow' })).status, 429, 'cooldown');
    assert.equal((await people.adele.c.del(`/api/admin/effects/${e.id}`)).status, 403, 'a peer cannot stop it');
    assert.equal((await people.cody.c.del(`/api/admin/effects/${e.id}`)).status, 200, 'a higher rank can');
    await got(visitor, 'effect:stop', (x) => x.id === e.id);
  });

  await t.test('targeting reaches only that person and follows rank', async () => {
    assert.equal((await fire('cody', { type: 'confetti', target: 'olive' })).status, 403, 'not at a higher rank');
    assert.equal((await fire('cody', { type: 'confetti', target: '@nobody-here' })).status, 404);
    await make('offline1');
    assert.equal((await fire('cody', { type: 'confetti', target: 'offline1' })).status, 409, 'not online');
    const before = visitor.log.length;
    const r = await fire('cody', { type: 'emoji', text: '🦆', seconds: 5, target: '@tess' });
    assert.equal(r.status, 201);
    assert.equal((await got(tess, 'effect:start', (x) => x.id === r.json.effect.id)).text, '🦆');
    await sleep(120);
    assert.ok(!visitor.log.slice(before).some((x) => x.name === 'effect:start'), 'nobody else got it');
    assert.ok(!moe.log.some((x) => x.name === 'effect:start' && x.p.id === r.json.effect.id));
    await stopAll();
  });

  await t.test('effects end by themselves', async () => {
    const r = await fire('olive', { type: 'noir', seconds: 3 });
    await got(moe, 'effect:stop', (x) => x.id === r.json.effect.id, 4500);
    assert.deepEqual((await people.olive.c.get('/api/admin/effects')).json.active, []);
  });

  await t.test('announcements reach everyone and can be taken down', async () => {
    assert.equal((await people.moe.c.post('/api/admin/announce', { text: 'x' })).status, 403);
    const r = await people.adele.c.post('/api/admin/announce', { text: 'Server restart at 5', tone: 'warn', minutes: 2 });
    assert.equal(r.status, 201);
    assert.equal((await got(visitor, 'announce')).text, 'Server restart at 5');
    assert.equal((await listen(null)).state.announcement.text, 'Server restart at 5');
    await people.adele.c.del('/api/admin/announce');
    await got(moe, 'announce:clear');
  });

  await t.test('every use is in the audit log, and the owner switch ends running effects', async () => {
    const rows = await db.all("SELECT action, actor_name FROM audit_log WHERE action LIKE 'effect.%' OR action LIKE 'announce%'");
    assert.ok(rows.some((x) => x.action === 'effect.start' && x.actor_name === 'adam'));
    const r = await fire('olive', { type: 'matrix', seconds: 60 });
    await people.olive.c.put('/api/admin/site', { effects: false });
    await got(visitor, 'effect:stop', (x) => x.id === r.json.effect.id);
    assert.equal((await fire('olive', { type: 'snow' })).status, 409);
    await people.olive.c.put('/api/admin/site', { effects: true });
  });
});
