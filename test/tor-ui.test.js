'use strict';
/**
 * "Through Tor" in the AWprox browser (public/js/proxy/profiles.js, runtime.js, connect-panel.js): a switch in the
 * connection panel sends every tab, in every window, through the server's /tor/ address; Tor never fails open.
 * The fake Tor (test/fake-tor.js) serves hidden.onion from a local website: that name can only open through Tor.
 * Needs Chrome or Edge.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { startTestServer, client, gotoApp } = require('./helpers');
const { startFakeTor } = require('./fake-tor');
const { chrome } = require('./panic-helpers');

const PASSWORD = 'Sturdy-Pass-Phrase-42';
const ONION = 'http://hidden.onion/';
const SWITCH = '[role=switch][aria-label="Through Tor"]';

/** A session cookie for the browser: a new account, or a guest. */
async function sessionCookie(base, name) {
  const c = client(base);
  const r = name ? await c.post('/api/auth/signup', { username: name, password: PASSWORD }) : await c.post('/api/auth/guest', {});
  assert.ok([200, 201].includes(r.status), r.text);
  const [cookieName, value] = [...c.jar][0];
  return { name: cookieName, value, url: base };
}

/** Waits until the server's own "is Tor working?" check has answered (a failure is retried first, about 6 s). */
async function torChecked(base) {
  for (let i = 0; i < 200; i++) {
    const tor = (await client(base).get('/api/proxy/info')).json.tor;
    if (!tor || tor.ok !== null) return tor;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('the Tor check never answered');
}

test('"Through Tor" in the AWprox browser', { skip: chrome ? false : 'no Chrome found', timeout: 300000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  let hits = 0;
  const site = http.createServer((_q, s) => { hits++; s.writeHead(200, { 'content-type': 'text/html' }); s.end('<!doctype html><title>Onion</title><p>hello from onion</p>'); });
  const check = http.createServer((_q, s) => { s.writeHead(200, { 'content-type': 'application/json' }); s.end('{"IsTor":true}'); });
  await Promise.all([site, check].map((s) => new Promise((r) => s.listen(0, '127.0.0.1', r))));
  const fake = await startFakeTor({ targets: { 'hidden.onion': site.address().port, 'check.tor.test': check.address().port } });
  const dead = await startFakeTor();
  await dead.close();
  const env = { ALLOW_GUESTS: 'true', TOR_CHECK_URL: 'http://check.tor.test/api/ip', PROXY_CONNECTIONS_PER_IP: '200' };
  const srv = await startTestServer({ ...env, TOR_SOCKS: `127.0.0.1:${fake.port}` });
  const down = await startTestServer({ ...env, TOR_SOCKS: `127.0.0.1:${dead.port}` });
  const noTor = await startTestServer(env);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  t.after(async () => { await browser.close(); await Promise.all([srv.stop(), down.stop(), noTor.stop()]); await fake.close(); site.close(); check.close(); });
  assert.equal((await torChecked(srv.base)).ok, true);
  assert.equal((await torChecked(down.base)).ok, false);

  const problems = [];
  async function open(ctx, base, cookie, { path = '/awprox', prefs } = {}) {
    const page = await ctx.newPage();
    await page.setViewport({ width: 1200, height: 800 });
    page.on('pageerror', (e) => problems.push(e.message));
    if (cookie) await page.setCookie(cookie);
    // Once, in the top page: run again in every frame or reload, it would undo a choice made later in the test.
    if (prefs) await page.evaluateOnNewDocument((p) => { if (window.top === window && !sessionStorage.getItem('awx.test.prefs')) { sessionStorage.setItem('awx.test.prefs', '1'); localStorage.setItem('awx.prefs.v1', JSON.stringify(p)); } }, prefs);
    await gotoApp(page, base, path);
    await page.waitForSelector('.pb-tab', { timeout: 20000 });
    return page;
  }
  const state = (page) => page.evaluate(async () => { const { runtime } = await import('/js/proxy/runtime.js'); return { status: runtime.status, tor: Boolean(runtime.profile?.tor), engine: runtime.engine }; });
  const until = (page, fn, arg, timeout = 30000) => page.waitForFunction(fn, { timeout, polling: 100 }, arg);
  const readyOn = (page, tor) => until(page, async (wantTor) => { const { runtime } = await import('/js/proxy/runtime.js'); return runtime.status === 'ready' && Boolean(runtime.profile?.tor) === wantTor; }, tor);
  const visit = async (page, url) => {
    await page.bringToFront(); // a page in a background tab cannot be clicked
    await page.click('.pb-omni-input', { clickCount: 3 });
    await page.type('.pb-omni-input', url);
    await page.keyboard.press('Enter');
  };
  const shows = (page, text) => until(page, (s) => [...document.querySelectorAll('iframe.pb-frame:not([hidden])')].some((f) => { try { return f.contentDocument.body.innerText.includes(s); } catch { return false; } }), text);
  const panelSays = (page, text) => until(page, (s) => document.querySelector('.pb-connect:not([hidden])')?.innerText.includes(s), text, 15000);
  const openPanel = async (page) => { await page.bringToFront(); await page.click('.pb-status'); await page.waitForSelector(SWITCH, { timeout: 15000 }); };

  const ctx = await browser.createBrowserContext();
  const fan = await sessionCookie(srv.base, 'torfan');
  let other;

  await t.test('Scramjet and Ultraviolet: the switch sends every tab through Tor, and .onion sites open', async () => {
    const page = await open(ctx, srv.base, fan);
    other = await open(ctx, srv.base, fan); // a second window, connected directly before the switch
    await readyOn(page, false);
    await readyOn(other, false);
    await openPanel(page);
    await page.click(SWITCH);
    await readyOn(page, true);
    await visit(page, ONION);
    await shows(page, 'hello from onion');
    const uv = await open(ctx, srv.base, fan, { path: '/awprox?engine=ultraviolet' });
    await readyOn(uv, true);
    assert.equal((await state(uv)).engine, 'ultraviolet');
    await visit(uv, ONION);
    await shows(uv, 'hello from onion');
  });

  await t.test('other windows follow: a window that was connected directly goes through Tor too', async () => {
    await readyOn(other, true);
    await visit(other, ONION);
    await shows(other, 'hello from onion');
  });

  await t.test('unreachable: the switch says so, and with Tor chosen nothing is opened', async () => {
    const c = await browser.createBrowserContext();
    const page = await open(c, down.base, await sessionCookie(down.base, 'torfan2'));
    await openPanel(page);
    assert.equal(await page.$eval(SWITCH, (e) => e.disabled), true);
    await panelSays(page, 'Tor is not reachable on the server right now.');
    const chosen = await open(c, down.base, null, { prefs: { 'proxy.profile': 'tor' } });
    const before = hits;
    await visit(chosen, ONION);
    await panelSays(chosen, 'Tor is not reachable on the server right now.');
    assert.notEqual((await state(chosen)).status, 'ready');
    assert.equal(hits, before);
  });

  await t.test('server without Tor: a stored choice of Tor stays Tor and loads nothing', async () => {
    const c = await browser.createBrowserContext();
    const page = await open(c, noTor.base, await sessionCookie(noTor.base, 'torfan3'), { prefs: { 'proxy.profile': 'tor' } });
    const before = hits;
    await visit(page, 'http://example.com/');
    await panelSays(page, 'Tor is not set up on this server.');
    assert.notEqual((await state(page)).status, 'ready', 'never falls back to the direct server');
    assert.equal(hits, before);
  });

  await t.test('engine speed test: with Tor on it does not run, so nothing loads outside Tor', async () => {
    const page = await open(ctx, srv.base, fan); // this window's saved choice is Tor (first subtest)
    await readyOn(page, true);
    await page.evaluate(() => window.__awproxBrowser.navigate('awprox://diagnostics'));
    await page.waitForSelector('.pb-speed button', { timeout: 10000 });
    assert.equal(await page.$eval('.pb-speed button', (b) => b.disabled), true);
    assert.match(await page.$eval('.pb-speed', (e) => e.innerText), /Through Tor/);
    const refused = await page.evaluate(async () => (await import('/js/proxy/runtime.js')).runtime.testFrame('awprox', document.createElement('iframe')).then(() => 'ran', (e) => e.message));
    assert.match(refused, /Through Tor/);
  });

  await t.test('guest: the switch is off limits and says why', async () => {
    const page = await open(await browser.createBrowserContext(), srv.base, await sessionCookie(srv.base));
    await openPanel(page);
    assert.equal(await page.$eval(SWITCH, (e) => e.disabled), true);
    await panelSays(page, 'Sign in to use Tor.');
  });

  await t.test('Rammerhead (the default) with Tor chosen: Scramjet carries Tor instead, and .onion sites open', async () => {
    // A server that runs Rammerhead, so the switch to Scramjet comes from Tor, not from Rammerhead being off.
    const rh = await startTestServer({ ...env, TOR_SOCKS: `127.0.0.1:${fake.port}`, RAMMERHEAD_ENABLED: 'true' });
    t.after(() => rh.stop());
    await rh.app.ctx.rammerhead.ready;
    assert.equal((await torChecked(rh.base)).ok, true);
    const page = await open(await browser.createBrowserContext(), rh.base, await sessionCookie(rh.base, 'torfan4'), { path: '/awprox?engine=rammerhead', prefs: { 'proxy.profile': 'tor' } });
    await readyOn(page, true);
    assert.equal((await state(page)).engine, 'scramjet');
    await visit(page, ONION);
    await shows(page, 'hello from onion');
    // Tor off again (as from another window): the engine that was asked for comes back.
    await page.evaluate(async () => { const [{ prefs }, { BUILTIN_ID }] = await Promise.all([import('/js/core/prefs.js'), import('/js/proxy/profiles.js')]); prefs.set('proxy.profile', BUILTIN_ID); });
    await until(page, async () => { const { runtime } = await import('/js/proxy/runtime.js'); return runtime.status === 'ready' && !runtime.profile?.tor; });
    assert.deepEqual(await state(page), { status: 'ready', tor: false, engine: 'rammerhead' });
  });

  assert.deepEqual(problems, []);
});

test('Tor tabs: one tab goes through Tor while the others stay direct (Scramjet)', { skip: chrome ? false : 'no Chrome found', timeout: 240000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  let hits = 0;
  const site = http.createServer((_q, s) => { hits++; s.writeHead(200, { 'content-type': 'text/html' }); s.end('<!doctype html><title>Onion</title><p>hello from onion</p>'); });
  const check = http.createServer((_q, s) => { s.writeHead(200, { 'content-type': 'application/json' }); s.end('{"IsTor":true}'); });
  await Promise.all([site, check].map((s) => new Promise((r) => s.listen(0, '127.0.0.1', r))));
  const fake = await startFakeTor({ targets: { 'hidden.onion': site.address().port, 'check.tor.test': check.address().port } });
  const dead = await startFakeTor();
  await dead.close();
  // Loopback allowed, so a normal tab can open the local site directly.
  const env = { TOR_CHECK_URL: 'http://check.tor.test/api/ip', PROXY_CONNECTIONS_PER_IP: '200', PROXY_ALLOW_LOOPBACK: 'true', PROXY_ALLOW_PRIVATE: 'true' };
  const srv = await startTestServer({ ...env, TOR_SOCKS: `127.0.0.1:${fake.port}` });
  const down = await startTestServer({ ...env, TOR_SOCKS: `127.0.0.1:${dead.port}` });
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  t.after(async () => { await browser.close(); await Promise.all([srv.stop(), down.stop()]); await fake.close(); site.close(); check.close(); });
  assert.equal((await torChecked(srv.base)).ok, true);
  assert.equal((await torChecked(down.base)).ok, false);
  const problems = [];
  const open = async (base, name, path = '/awprox') => {
    const page = await (await browser.createBrowserContext()).newPage();
    await page.setViewport({ width: 1200, height: 800 });
    page.on('pageerror', (e) => problems.push(e.message));
    await page.setCookie(await sessionCookie(base, name));
    await gotoApp(page, base, path);
    await page.waitForFunction(async () => (await import('/js/proxy/runtime.js')).runtime.status === 'ready', { timeout: 30000, polling: 100 });
    return page;
  };
  const visit = async (page, url) => {
    await page.click('.pb-omni-input', { clickCount: 3 });
    await page.type('.pb-omni-input', url);
    await page.keyboard.press('Enter');
  };
  const shows = (page, text) => page.waitForFunction((s) => [...document.querySelectorAll('iframe.pb-frame:not([hidden])')].some((f) => { try { return f.contentDocument.body.innerText.includes(s); } catch { return false; } }), { timeout: 30000, polling: 100 }, text);
  const pick = async (page, label) => {
    await page.waitForSelector('.menu [role=menuitem]', { timeout: 5000 });
    await page.evaluate((l) => [...document.querySelectorAll('.menu [role=menuitem]')].find((b) => b.textContent.includes(l)).click(), label);
  };
  const torTabs = (page) => page.$$eval('.pb-tab.tor', (els) => els.length);
  const page = await open(srv.base, 'tabber');

  await t.test('Tor tab: it opens .onion through Tor while a normal tab still goes direct', async () => {
    await visit(page, `http://localhost:${site.address().port}/`);
    await shows(page, 'hello from onion');
    assert.ok(!fake.requests.some((r) => r.host === 'localhost'), 'the normal tab did not use Tor');
    await page.click('.pb-toolbar [aria-label="Menu"]');
    await pick(page, 'New Tor tab');
    await page.waitForSelector('.pb-tab.tor.active');
    await visit(page, ONION);
    await shows(page, 'hello from onion');
    assert.ok(fake.requests.some((r) => r.host === 'hidden.onion'), 'the Tor tab went through Tor');
  });

  await t.test('nothing kept: duplicating a Tor tab opens another Tor tab, and a reload brings none back', async () => {
    await page.click('.pb-tab.tor', { button: 'right' });
    await pick(page, 'Duplicate tab');
    await page.waitForFunction(() => document.querySelectorAll('.pb-tab.tor').length === 2, { timeout: 5000 });
    await page.reload({ waitUntil: 'networkidle2' });
    await page.waitForSelector('.pb-tab', { timeout: 20000 });
    assert.equal(await torTabs(page), 0);
  });

  await t.test('a Tor tab works whatever the main engine is (AWprox here)', async () => {
    const p3 = await open(srv.base, 'tabber3', '/awprox?engine=awprox');
    assert.equal(await p3.evaluate(async () => (await import('/js/proxy/runtime.js')).runtime.engine), 'awprox');
    const before = fake.requests.length;
    await p3.click('.pb-toolbar [aria-label="Menu"]');
    await pick(p3, 'New Tor tab');
    await p3.waitForSelector('.pb-tab.tor.active');
    await visit(p3, ONION);
    await shows(p3, 'hello from onion');
    assert.ok(fake.requests.slice(before).some((r) => r.host === 'hidden.onion'), 'it went through Tor');
  });

  await t.test('fails closed: when Tor is down, a Tor tab says so and opens nothing', async () => {
    const p2 = await open(down.base, 'tabber2');
    const before = hits;
    await p2.evaluate((u) => window.__awproxBrowser.newTab({ tor: true, url: u }), ONION);
    await p2.waitForFunction(() => /Tor is not available/.test(document.querySelector('.pb-page:not([hidden])')?.innerText || ''), { timeout: 15000, polling: 100 });
    assert.equal(hits, before);
  });

  assert.deepEqual(problems, []);
});
