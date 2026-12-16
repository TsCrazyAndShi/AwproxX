'use strict';
/**
 * Rammerhead, the third engine: the address guard its process uses, the server side (sessions, the IP lock, what a website
 * is and is not told, refused destinations) and a real page loading through it in the browser. Uses a local website.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { classify, createGuard } = require('../server/net-guard');
const { startTestServer, gotoApp } = require('./helpers');
const { createTarget } = require('../scripts/bench/target');
const { chrome, sleep } = require('./panic-helpers');

const BASE = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz~-';
const mod = (n, m) => ((n % m) + m) % m;
/** Rammerhead's address shuffling (what public/js/proxy/rammerhead.js does in the browser). */
const shuffle = (dict, str) => {
  if (!dict) return str;
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    const idx = BASE.indexOf(c);
    if (c === '%' && str.length - i >= 3) out += c + str[++i] + str[++i];
    else out += idx === -1 ? c : dict[mod(idx + i, BASE.length)];
  }
  return `_rhs${out}`;
};

test('address guard: private, loopback and reserved addresses are refused unless allowed', () => {
  for (const [ip, kind] of [['127.0.0.1', 'loopback'], ['0.0.0.0', 'loopback'], ['::1', 'loopback'], ['10.1.2.3', 'private'], ['172.20.0.5', 'private'], ['192.168.1.1', 'private'], ['169.254.169.254', 'private'], ['100.64.0.1', 'private'], ['fd00::1', 'private'], ['fe80::1', 'private'], ['::ffff:127.0.0.1', 'loopback'], ['::ffff:10.0.0.1', 'private'], ['224.0.0.1', 'reserved'], ['8.8.8.8', 'public'], ['2606:4700:4700::1111', 'public']]) {
    assert.equal(classify(ip), kind, ip);
  }
  const strict = createGuard({ blockedPorts: [25], blockedHostnames: ['example\\.org$'] });
  assert.match(strict.refusal('127.0.0.1', 80), /private or local/);
  assert.match(strict.refusal('[::1]', 80), /private or local/);
  assert.match(strict.refusal('mail.example.com', 25), /port 25/);
  assert.match(strict.refusal('www.example.org', 443), /blocked/);
  assert.equal(strict.refusal('example.com', 443), '');
  assert.equal(strict.refusal('8.8.8.8', 443), '');
  const open = createGuard({ allowLoopback: true, allowPrivate: true });
  assert.equal(open.refusal('127.0.0.1', 80), '');
  assert.equal(open.refusal('10.0.0.1', 80), '');
  assert.match(open.refusal('224.0.0.1', 80), /private or local/, 'reserved ranges stay closed');
});

test('address guard: a name that looks up to a private address is refused', async () => {
  const { lookup } = createGuard();
  const err = await new Promise((resolve) => lookup('localhost', {}, (e) => resolve(e)));
  assert.equal(err?.code, 'EAWXBLOCKED');
});

test('Rammerhead on the server', { timeout: 120000 }, async (t) => {
  const target = await createTarget();
  const srv = await startTestServer({ RAMMERHEAD_ENABLED: 'true', PROXY_ALLOW_LOOPBACK: 'true' });
  t.after(async () => { await srv.stop(); target.close(); });
  assert.equal(await srv.app.ctx.rammerhead.ready, true);
  const as = (ip, p, headers = {}) => fetch(srv.base + p, { headers: { 'x-forwarded-for': ip, ...headers }, redirect: 'manual' });
  const id = await (await as('198.51.100.1', '/newsession')).text();
  const dict = JSON.parse((await (await as('198.51.100.1', `/api/shuffleDict?id=${id}`)).text()) || 'null');
  const through = (url) => `/${id}/${shuffle(dict, url)}`;

  await t.test('sessions and proxy info', async () => {
    assert.match(id, /^[a-z0-9]{32}$/);
    assert.equal(await (await as('198.51.100.1', `/sessionexists?id=${id}`)).text(), 'exists');
    assert.equal(dict.length, 64, 'addresses are shuffled per session');
    assert.deepEqual((await (await fetch(srv.base + '/api/proxy/info')).json()).rammerhead, { available: true, enabled: true });
  });

  await t.test('a page loads through it, and the website never sees the AWprox sign-in cookie or the visitor address', async () => {
    const page = await as('198.51.100.1', through(`http://127.0.0.1:${target.port}/ping`));
    assert.equal(page.status, 200);
    assert.equal(await page.text(), 'pong');
    const seen = await (await as('198.51.100.1', through(`http://127.0.0.1:${target.port}/headers`), { cookie: 'awx_sid=SECRET; __Host-awx_sid=SECRET', 'cf-connecting-ip': '198.51.100.1', 'x-real-ip': '198.51.100.1' })).json();
    assert.doesNotMatch(JSON.stringify(seen), /SECRET|198\.51\.100\.1|x-awx/i, JSON.stringify(seen));
  });

  await t.test('a session only works from the network that made it', async () => {
    const r = await as('203.0.113.50', through(`http://127.0.0.1:${target.port}/ping`));
    assert.equal(r.status, 403);
  });

  await t.test('a session cannot be pointed at another proxy, however the setting is spelled', async () => {
    const other = await (await as('198.51.100.1', '/newsession')).text();
    // Rammerhead reads the address decoded, so "http%50roxy" (%50 is "P") is the same setting.
    for (const name of ['httpProxy', 'http%50roxy', 'httpProx%79']) {
      assert.equal((await as('198.51.100.1', `/editsession?id=${other}&${name}=127.0.0.1:22`)).status, 403, name);
    }
  });

  await t.test('its page script skips the synchronous storage sync', async () => {
    assert.match(await (await fetch(srv.base + '/rammerhead.js')).text(), /^window\.rammerheadDisableLocalStorageImplementation=true;/);
  });

  await t.test('a request that escaped rewriting goes on to the real site, in the same session', async () => {
    const referer = `${srv.base}${through(`http://127.0.0.1:${target.port}/a/page.html`)}`;
    const r = await as('198.51.100.1', '/ping', { referer });
    assert.equal(r.status, 307);
    const followed = await as('198.51.100.1', r.headers.get('location'));
    assert.equal(await followed.text(), 'pong');
    assert.equal((await as('198.51.100.1', '/ping')).status, 404, 'without a Rammerhead page behind it, it is this server\'s own 404');
  });
});

test('Rammerhead blocks ads and trackers unless the visitor turned it off', { timeout: 120000 }, async (t) => {
  // The ad host is also refused by the proxy server here, so nothing leaves this machine either way.
  const srv = await startTestServer({ RAMMERHEAD_ENABLED: 'true', PROXY_BLOCKED_HOSTNAMES: 'doubleclick' });
  t.after(() => srv.stop());
  await srv.app.ctx.rammerhead.ready;
  const id = await (await fetch(srv.base + '/newsession')).text();
  const dict = JSON.parse((await (await fetch(`${srv.base}/api/shuffleDict?id=${id}`)).text()) || 'null');
  const ad = `/${id}!s/${shuffle(dict, 'https://securepubads.g.doubleclick.net/tag/js/gpt.js')}`;
  for (const cookie of [undefined, 'awx_rh_ads=1']) {
    const r = await fetch(srv.base + ad, { headers: cookie ? { cookie } : {} });
    assert.equal(r.status, 204, `blocked with cookie ${cookie}`);
    assert.equal(r.headers.get('x-awx-blocked'), '1');
  }
  const off = await fetch(srv.base + ad, { headers: { cookie: 'awx_rh_ads=0' } });
  assert.notEqual(off.status, 204, 'with the switch off the request goes on to the proxy (which refuses it here)');
  assert.equal(off.headers.get('x-awx-blocked'), null);
  // An open game screen pauses blocking (runtime.pauseBlocking), so a game's own ads can play.
  const paused = await fetch(srv.base + ad, { headers: { cookie: 'awx_rh_ads=1; awx_rh_pause=1' } });
  assert.notEqual(paused.status, 204, 'paused while a game is open');
});

test('Rammerhead refuses this machine and private networks by default, and can be turned off', { timeout: 120000 }, async (t) => {
  const target = await createTarget();
  const srv = await startTestServer({ RAMMERHEAD_ENABLED: 'true' });
  const off = await startTestServer({ RAMMERHEAD_ENABLED: 'false' });
  t.after(async () => { await srv.stop(); await off.stop(); target.close(); });
  await srv.app.ctx.rammerhead.ready;
  const id = await (await fetch(srv.base + '/newsession')).text();
  const dict = JSON.parse((await (await fetch(`${srv.base}/api/shuffleDict?id=${id}`)).text()) || 'null');
  for (const url of [`http://127.0.0.1:${target.port}/ping`, `http://localhost:${target.port}/ping`, `http://[::1]:${target.port}/ping`, `http://0.0.0.0:${target.port}/ping`, 'http://169.254.169.254/latest/meta-data/']) {
    const r = await fetch(`${srv.base}/${id}/${shuffle(dict, url)}`);
    const body = await r.text();
    assert.notEqual(body, 'pong', url);
    assert.ok(r.status >= 400, `${url}: ${r.status}`);
  }
  const info = (await (await fetch(off.base + '/api/proxy/info')).json()).rammerhead;
  assert.equal(info.available, false);
  assert.equal(info.enabled, false, 'turned off for good: the browser uses Scramjet instead');
  assert.equal((await (await fetch(srv.base + '/api/proxy/info')).json()).rammerhead.enabled, true);
  assert.match(info.reason, /RAMMERHEAD_ENABLED=false/);
  assert.equal((await fetch(off.base + '/newsession')).status, 404, 'no Rammerhead addresses when it is off');
});

test('Rammerhead in the browser', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const target = await createTarget();
  const srv = await startTestServer({ RAMMERHEAD_ENABLED: 'true', PROXY_ALLOW_LOOPBACK: 'true', PROXY_ALLOW_PRIVATE: 'true' });
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  t.after(async () => { await browser.close(); await srv.stop(); target.close(); });
  await srv.app.ctx.rammerhead.ready;
  const page = await browser.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  const syncRequests = [];
  page.on('request', (r) => { if (r.url().includes('/syncLocalStorage')) syncRequests.push(r.url()); });
  const site = `http://127.0.0.1:${target.port}/?v=rh1`;
  await gotoApp(page, srv.base, `/awprox?url=${encodeURIComponent(site)}&engine=rammerhead`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 300 && !target.beacons.some((b) => b.v === 'rh1'); i++) await sleep(50);
  assert.ok(target.beacons.some((b) => b.v === 'rh1'), 'the page loaded through Rammerhead and ran its scripts');
  await page.waitForFunction(() => document.querySelector('.pb-tab.active .pb-tab-title')?.textContent === 'bench', { timeout: 15000 });
  const shown = await page.evaluate(() => ({ address: document.querySelector('.pb-omni-input').value, frame: new URL(document.querySelector('iframe.pb-frame:not([hidden])').contentWindow.location.href).pathname }));
  assert.equal(shown.address, site, 'the address bar shows the real address');
  assert.match(shown.frame, /^\/[a-z0-9]{32}[^/]*\/_rhs/, 'the frame shows a shuffled Rammerhead address');
  const engine = await page.evaluate(async () => (await import('/js/proxy/runtime.js')).runtime.engine);
  assert.equal(engine, 'rammerhead');
  assert.deepEqual(syncRequests, [], 'no page froze for a synchronous storage-sync request');
  assert.deepEqual(problems, []);
});
