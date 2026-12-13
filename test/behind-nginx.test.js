'use strict';
/** What Node receives when nginx or a Cloudflare Tunnel handles HTTPS in front of it: signed-in saves must work, forged origins
 *  must not, and each visitor must count as themselves. */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { io: connect } = require('socket.io-client');
const { startTestServer, client } = require('./helpers');
const { ADMIN_KEY } = require('./staff-helpers');
const { createApp } = require('../server/app');
const { clientIp } = require('../server/client-ip');

const SITE = 'www.example.test';

const viaNginx = (srv, jar, origin) => new Promise((resolve, reject) => {
  const { hostname, port } = new URL(srv.base);
  const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  const headers = { origin, host: SITE, cookie, 'content-type': 'application/json', 'x-forwarded-proto': 'https', 'x-forwarded-for': '203.0.113.9', 'x-real-ip': '203.0.113.9' };
  const req = http.request({ host: hostname, port, path: '/api/ai/chat', method: 'POST', headers }, (res) => {
    let body = '';
    res.on('data', (d) => { body += d; });
    res.on('end', () => { let json = {}; try { json = JSON.parse(body); } catch { /* not json */ } resolve({ status: res.statusCode, error: json.error }); });
  });
  req.on('error', reject);
  req.end('{}');
});

for (const [name, env] of [
  ['a server still on TRUST_PROXY=0', { TRUST_PROXY: '0' }],
  ['TRUST_PROXY=1', { TRUST_PROXY: '1' }],
  ['the recommended server settings', { TRUST_PROXY: '1', NODE_ENV: 'production', PUBLIC_URL: `https://${SITE}`, APP_ORIGINS: `https://${SITE}` }],
]) {
  test(`signed-in saves behind nginx with ${name}`, async (t) => {
    const srv = await startTestServer(env);
    t.after(() => srv.stop());
    const c = client(srv.base);
    const signup = await c.post('/api/auth/signup', { username: 'nginxuser', email: 'nginx@example.test', password: 'a long enough password' }, { headers: { origin: `https://${SITE}`, host: SITE } });
    assert.equal(signup.status, 201);
    assert.notEqual((await viaNginx(srv, c.jar, `https://${SITE}`)).error, 'bad_origin', 'the real https site is allowed');
    const downgrade = await viaNginx(srv, c.jar, `http://${SITE}`);
    assert.deepEqual([downgrade.status, downgrade.error], [403, 'bad_origin'], 'a plain http page on the same name is not');
    const other = await viaNginx(srv, c.jar, 'https://evil.example');
    assert.deepEqual([other.status, other.error], [403, 'bad_origin'], 'another site is not');
  });
}

test('each visitor counts as themselves behind nginx', () => {
  assert.equal(clientIp('127.0.0.1', '203.0.113.9', 1), '203.0.113.9');
  assert.equal(clientIp('127.0.0.1', '6.6.6.6, 203.0.113.9', 1), '203.0.113.9', 'a forged entry is ignored');
  assert.equal(clientIp('127.0.0.1', '6.6.6.6, 203.0.113.9, 198.51.100.7', 2), '203.0.113.9', 'two proxies');
  assert.equal(clientIp('127.0.0.1', '203.0.113.9', 0), '127.0.0.1', 'the header is ignored unless a proxy is trusted');
  assert.equal(clientIp('127.0.0.1', undefined, 1), '127.0.0.1');
  assert.equal(clientIp('127.0.0.1', '203.0.113.9', 'loopback'), '203.0.113.9', 'a tunnel or nginx on this machine');
  assert.equal(clientIp('::ffff:127.0.0.1', '203.0.113.9', 'loopback'), '203.0.113.9', 'the same over a dual-stack socket');
  assert.equal(clientIp('127.0.0.1', '6.6.6.6, 203.0.113.9, 127.0.0.1', 'loopback'), '203.0.113.9', 'a tunnel into nginx, both on this machine');
  assert.equal(clientIp('198.51.100.7', '6.6.6.6', 'loopback'), '198.51.100.7', 'someone connecting directly cannot name another address');
});

/** A visit as a Cloudflare Tunnel on the same machine hands it over: from 127.0.0.1, naming the visitor in two headers. */
const viaTunnel = (visitor) => ({ 'x-forwarded-for': visitor, 'cf-connecting-ip': visitor, 'x-forwarded-proto': 'https' });
const A = '203.0.113.9';
const B = '198.51.100.7';

function captureLog() {
  const lines = [];
  const keep = (...a) => lines.push(a.map(String).join(' '));
  return { lines, log: { debug() {}, info() {}, warn: keep, error: keep } };
}

const failLogin = (c, visitor) => c.post('/api/auth/login', { identifier: 'nobody', password: 'not the password' }, { headers: viaTunnel(visitor) });

test('behind a Cloudflare Tunnel each visitor keeps their own limits, connections and place in the online count', async (t) => {
  const { lines, log } = captureLog();
  const srv = await startTestServer({ RATE_LIMIT_SCALE: '1', LIVE_CONNECTIONS_PER_IP: '1', ADMIN_API_KEY: ADMIN_KEY }, { log });
  t.after(() => srv.stop());
  const c = client(srv.base);

  for (let i = 0; i < 12; i++) assert.equal((await failLogin(c, A)).status, 401);
  assert.equal((await failLogin(c, A)).status, 429, 'the 13th sign-in try in a minute from one visitor is refused');
  assert.equal((await failLogin(c, B)).status, 401, 'a different visitor still gets their own tries');

  const open = (visitor) => new Promise((resolve) => {
    const s = connect(`${srv.base}/live`, { transports: ['websocket'], reconnection: false, extraHeaders: { origin: srv.base, ...viaTunnel(visitor) } });
    t.after(() => s.close());
    s.once('connect', () => resolve('connected'));
    s.once('connect_error', (err) => resolve(err.message));
  });
  assert.equal(await open(A), 'connected');
  assert.equal(await open(B), 'connected', 'the connection cap is per visitor, not per tunnel');
  assert.equal(await open(A), 'too_many_connections', 'one visitor still cannot pass it');

  const admin = { headers: { 'x-admin-key': ADMIN_KEY } };
  assert.equal((await c.get('/api/admin/overview', admin)).json.online.visitors, 2);
  assert.deepEqual((await c.get('/api/admin/server', admin)).json.addresses, { ok: true, fix: '' });
  assert.deepEqual(lines, [], 'nothing to warn about');
});

test('with TRUST_PROXY=0 behind a tunnel everyone shares one address, and the log and Server view say what to set', async (t) => {
  const { lines, log } = captureLog();
  const srv = await startTestServer({ TRUST_PROXY: '0', RATE_LIMIT_SCALE: '1', ADMIN_API_KEY: ADMIN_KEY }, { log });
  t.after(() => srv.stop());
  const c = client(srv.base);

  for (let i = 0; i < 12; i++) assert.equal((await failLogin(c, A)).status, 401);
  assert.equal((await failLogin(c, B)).status, 429, 'the problem: a stranger used up everyone else\'s tries');

  const warned = lines.filter((l) => l.includes('TRUST_PROXY'));
  assert.equal(warned.length, 1, 'said once, not on every visit');
  assert.match(warned[0], /Set TRUST_PROXY=loopback in \.env and restart/);
  assert.ok(!lines.some((l) => /rate limiter|ValidationError/.test(l)), 'no rate limiter stack traces');
  assert.deepEqual((await c.get('/api/admin/server', { headers: { 'x-admin-key': ADMIN_KEY } })).json.addresses, { ok: false, fix: 'TRUST_PROXY=loopback' });
});

test('a TRUST_PROXY value that cannot be read stops the server with a clear message', async () => {
  await assert.rejects(createApp({ env: { TRUST_PROXY: 'true', LOG_LEVEL: 'silent' } }), /TRUST_PROXY=true is not valid/);
});
