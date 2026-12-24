'use strict';
/** Websites at an address of their own (PROXY_SUBDOMAIN): what each of the two addresses answers, and how a sign-in gets across. No browser. */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { startTestServer } = require('./helpers');
const { startFakeTor } = require('./fake-tor');

const enc = (s) => Buffer.from(s).toString('base64url');
const ACCOUNT = { username: 'addressuser', email: 'address@example.test', password: 'Tall-Kettle-93-river', displayName: 'Address' };

test('websites at an address of their own', async (t) => {
  const site = http.createServer((q, r) => { r.setHeader('content-type', q.url.endsWith('.svg') ? 'image/svg+xml' : 'text/html'); r.end(`<title>site</title>${q.headers.cookie || 'no cookies'}`); });
  await new Promise((r) => { site.listen(0, '127.0.0.1', r); });
  const tor = await startFakeTor({ targets: { 'site.test': site.address().port } });
  const start = (env) => startTestServer({ PROXY_SUBDOMAIN: 'web', PROXY_ALLOW_LOOPBACK: 'true', TOR_SOCKS: `127.0.0.1:${tor.port}`, ...env });
  const [srv, live] = await Promise.all([start(), start({ NODE_ENV: 'production', TRUST_PROXY: '1', PUBLIC_URL: 'https://awx.test', SESSION_SECRET: 'x'.repeat(40) })]);
  t.after(async () => { await Promise.all([srv.stop(), live.stop()]); await tor.close(); site.closeAllConnections(); site.close(); });
  const at = (server, host, path, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.port, path, method, headers: { host, ...(body && typeof body !== 'string' && { 'content-type': 'application/json' }), ...headers } }, (res) => {
      let text = ''; res.on('data', (d) => { text += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text, cookies: (res.headers['set-cookie'] || []).map((c) => c.split(';')[0]) }));
    });
    req.on('error', reject); req.end(typeof body === 'object' ? JSON.stringify(body) : body);
  });
  const APP = `awx.test:${srv.port}`; const WEB = `web.${APP}`;
  const origin = `http://127.0.0.1:${site.address().port}`;
  const page = { headers: { 'sec-fetch-dest': 'iframe', 'sec-fetch-mode': 'navigate' } };

  await t.test('the websites\' address has the engine and nothing else', async () => {
    assert.equal(JSON.parse((await at(srv, APP, '/api/proxy/info')).text).awprox.web, WEB);
    const r = await at(srv, WEB, `/ax/~${enc(origin)}/`, page);
    assert.equal(r.status, 200); assert.match(r.text, /<title>site<\/title>/);
    const none = await at(srv, WEB, '/none', page);
    assert.deepEqual([none.status, none.headers['content-security-policy']], [404, "sandbox; default-src 'none'"], 'a website cannot use the window of that answer');
    assert.equal((await at(srv, WEB, '/ax/rt.js', page)).status, 404, 'the engine\'s files are no pages');
    for (const path of ['/', '/home', '/api/auth/me', '/api/proxy/ticket', '/js/proxy/runtime.js', '/socket.io/?EIO=4&transport=polling', '/remote?url=https://a.test']) assert.ok([403, 404].includes((await at(srv, WEB, path)).status), path);
  });

  await t.test('AWprox\'s address opens no website: a file from one cannot run there', async () => {
    for (const path of ['', 'drawing.svg']) assert.match((await at(srv, APP, `/ax/${enc(origin)}/${path}`)).headers['content-security-policy'] || '', /^sandbox; default-src 'none'/, path); // an old browser does not say what it is for
    const framed = (await at(srv, APP, '/')).headers['content-security-policy'];
    assert.match(framed, new RegExp(`frame-src [^;]*${WEB.replaceAll('.', '\\.')}`));
    assert.match(framed, /frame-ancestors 'self'/, 'a website cannot put AWprox in a frame');
  });

  await t.test('a sign-in crosses with a ticket, only for the engine, and Tor opens with it', async () => {
    const mine = (await at(srv, APP, '/api/auth/signup', { method: 'POST', body: ACCOUNT, headers: { origin: `http://${APP}` } })).cookies.join('; ');
    assert.equal((await at(srv, APP, '/api/proxy/ticket')).status, 401);
    const { ticket } = JSON.parse((await at(srv, APP, '/api/proxy/ticket', { headers: { cookie: mine } })).text);
    const enter = (tk, host = WEB) => at(srv, host, '/ax/enter', { method: 'POST', body: tk, headers: { origin: `http://${host}`, 'sec-fetch-site': 'same-origin' } });
    for (const bad of ['', 'x.y.z', ticket.replace(/\.\d+\./, '.9999999999999.')]) assert.deepEqual((await enter(bad)).cookies, [], `"${bad.slice(0, 12)}" is no ticket`);
    const got = await enter(ticket);
    assert.match(got.headers['set-cookie'][0], /^awx_web=[^;]+; Path=\/; HttpOnly; SameSite=Lax$/);
    const cookie = got.cookies[0];
    assert.equal((await at(srv, WEB, `/axt/~${enc('http://site.test')}/`, page)).status, 403, 'no Tor without a sign-in');
    const through = await at(srv, WEB, `/axt/~${enc('http://site.test')}/`, { headers: { ...page.headers, cookie } });
    assert.equal(through.status, 200); assert.match(through.text, /no cookies/, 'the website never sees the cookie');
    assert.equal(JSON.parse((await at(srv, APP, '/api/auth/me', { headers: { cookie } })).text).user, null, 'it is no sign-in to AWprox');
  });

  await t.test('a page there cannot act on AWprox, though the browser sends AWprox\'s cookie along', async () => {
    const mine = (await at(srv, APP, '/api/auth/login', { method: 'POST', body: { identifier: ACCOUNT.username, password: ACCOUNT.password }, headers: { origin: `http://${APP}` } })).cookies.join('; ');
    assert.match(mine, /awx_sid=/);
    const from = { cookie: mine, origin: `http://${WEB}`, 'sec-fetch-site': 'same-site' };
    const r = await at(srv, APP, '/api/auth/logout', { method: 'POST', headers: from, body: {} });
    assert.equal(r.status, 403);
    const read = await at(srv, APP, '/api/auth/me', { headers: from });
    assert.equal(read.headers['access-control-allow-origin'], undefined, 'nor read an answer');
  });

  await t.test('on https only the cookie that no neighbour address can plant counts', async () => {
    const https = { origin: 'https://awx.test', 'x-forwarded-proto': 'https' };
    const mine = (await at(live, 'awx.test', '/api/auth/signup', { method: 'POST', body: ACCOUNT, headers: https })).cookies.find((c) => c.startsWith('__Host-awx_sid='));
    const user = async (cookie) => JSON.parse((await at(live, 'awx.test', '/api/auth/me', { headers: { ...https, cookie } })).text).user?.username;
    assert.equal(await user(mine), ACCOUNT.username);
    assert.equal(await user(mine.replace('__Host-', '')), undefined);
    const { ticket } = JSON.parse((await at(live, 'awx.test', '/api/proxy/ticket', { headers: { ...https, cookie: mine } })).text);
    const got = await at(live, 'web.awx.test', '/ax/enter', { method: 'POST', body: ticket, headers: { origin: 'https://web.awx.test', 'x-forwarded-proto': 'https', 'sec-fetch-site': 'same-origin' } });
    assert.match(got.headers['set-cookie'][0], /^__Host-awx_web=[^;]+; Path=\/; HttpOnly; SameSite=Lax; Secure$/);
    const open = (cookie) => at(live, 'web.awx.test', `/axt/~${enc('http://site.test')}/`, { headers: { ...page.headers, 'x-forwarded-proto': 'https', cookie } });
    assert.equal((await open(got.cookies[0])).status, 200);
    assert.equal((await open(got.cookies[0].replace('__Host-', ''))).status, 403);
  });
});
