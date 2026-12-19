'use strict';
/**
 * Ad and tracker blocking in the service worker: the host list, what a blocked request gets, and in a real browser that a
 * proxied page's request to an ad host is answered on the spot, that the Settings switch turns it off, and that a game
 * screen pauses it. The proxy server here also refuses the ad host, so nothing ever leaves this machine.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const block = require('../public/sw-block.js');
const { startTestServer, gotoApp } = require('./helpers');
const { createTarget } = require('../scripts/bench/target');
const { chrome, sleep } = require('./panic-helpers');

test('block list: ad and tracking hosts and their subdomains, never ordinary sites', () => {
  for (const h of ['securepubads.g.doubleclick.net', 'eus.rubiconproject.com', 'x.bidswitch.net', 'adservice.google.com', 'px.ads.linkedin.com', 'static.cloudflareinsights.com', 'AMAZON-ADSYSTEM.COM.']) assert.equal(block.blockedHost(h), true, h);
  for (const h of ['now.gg', 'cdn.now.gg', 'www.google.com', 'fonts.googleapis.com', 'www.linkedin.com', 'cdn.jsdelivr.net', 'connect.facebook.net', 'example.com', 'localhost', '']) assert.equal(block.blockedHost(h), false, h);
  assert.equal(block.blockedUrl('https://ad.doubleclick.net/x?y=1'), true);
  assert.equal(block.blockedUrl('data:text/plain,doubleclick.net'), false);
  assert.equal(block.blockedUrl('not a url'), false);
  assert.ok(block.HOSTS.size > 150);
});

test('a blocked frame gets an empty page and anything else a network error', () => {
  const doc = block.answer({ mode: 'navigate', destination: 'iframe' });
  assert.equal(doc.status, 204);
  assert.equal(doc.headers.get('x-awx-blocked'), '1');
  assert.equal(block.answer({ mode: 'no-cors', destination: 'script' }).type, 'error');
});

test('blocking in a real browser', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const target = await createTarget();
  const srv = await startTestServer({ PROXY_ALLOW_LOOPBACK: 'true', PROXY_ALLOW_PRIVATE: 'true', PROXY_BLOCKED_HOSTNAMES: 'doubleclick' });
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); target.close(); });
  const page = await browser.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await gotoApp(page, srv.base, `/awprox?url=${encodeURIComponent(`http://127.0.0.1:${target.port}/?v=1`)}`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 400 && !target.beacons.length; i++) await sleep(50);
  assert.ok(target.beacons.length, 'the page loaded through the proxy');
  assert.equal(new URL(await page.evaluate(() => sessionStorage.getItem('awx.view')), srv.base).searchParams.get('url'), null, 'the one-time address is dropped once used, so a reload does not open it again');
  const frame = await (await page.$('iframe.pb-frame:not([hidden])')).contentFrame(); // its address shows the site's own path
  // "blocked": answered by the worker with a network error. "proxied": went on to the proxy server, which refused it.
  const probe = () => frame.evaluate(async () => { try { const r = await fetch('https://securepubads.g.doubleclick.net/tag/js/gpt.js'); return `proxied ${r.status}`; } catch { return 'blocked'; } });
  const until = async (want) => { let got = ''; for (let i = 0; i < 40; i++) { got = await probe(); if (got.startsWith(want)) return got; await sleep(150); } return got; };

  await t.test('on by default: an ad request never reaches the proxy server', async () => {
    assert.equal(await probe(), 'blocked');
    const iframeText = await frame.evaluate(async () => {
      const f = document.createElement('iframe');
      f.src = 'https://ad.doubleclick.net/ddm/adj/x';
      document.body.append(f);
      await new Promise((r) => setTimeout(r, 1500));
      try { return f.contentDocument?.body?.innerText ?? ''; } catch { return 'unreadable'; }
    });
    assert.equal(iframeText, '', 'the ad slot stays empty instead of showing an error page');
  });

  await t.test('Settings can turn it off, and on again', async () => {
    await page.evaluate(async () => (await import('/js/core/prefs.js')).prefs.set('proxy.blockAds', false));
    assert.match(await until('proxied'), /^proxied 403$/);
    await page.evaluate(async () => (await import('/js/core/prefs.js')).prefs.set('proxy.blockAds', true));
    assert.equal(await until('blocked'), 'blocked');
  });

  await t.test('a game screen pauses it while open (now.gg will not start a game when its ads are blocked)', async () => {
    await page.evaluate(async () => (await import('/js/proxy/runtime.js')).runtime.pauseBlocking());
    assert.match(await until('proxied'), /^proxied/);
    await page.evaluate(async () => (await import('/js/proxy/runtime.js')).runtime.resumeBlocking());
    assert.equal(await until('blocked'), 'blocked');
  });

  assert.deepEqual(problems, []);
});
