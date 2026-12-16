'use strict';
/**
 * Messenger in two real browser sessions: sign-in gate, direct message, typing, read receipts,
 * and a video call with camera toggle (fake media devices). Needs Chrome; skipped otherwise.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { startTestServer, gotoApp } = require('./helpers');

const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PASS = 'correct horse battery staple 9';

test('messenger UI: two users chat and call', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const problems = [];

  async function user(name) {
    const ctx = await browser.createBrowserContext();
    await ctx.overridePermissions(srv.base, ['microphone', 'camera']);
    const page = await ctx.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    page.on('pageerror', (e) => problems.push(`${name} pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) problems.push(`${name} console: ${m.text()}`); });
    await page.evaluateOnNewDocument(() => {
      localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'T', avatarColor: 10, mode: 'account', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: Date.now() }));
      localStorage.setItem('awx.os.welcomed', 'true');
    });
    await gotoApp(page, srv.base, '/os', { waitUntil: 'networkidle2' });
    await page.waitForSelector('.os-dock');
    return { page, name };
  }
  const alice = await user('alice'); const bob = await user('bob');
  const launch = (u) => u.page.evaluate(() => window.__os.desktop.launch('messenger'));

  await t.test('signed-out visitors see a sign-in prompt, not a fake inbox', async () => {
    await launch(alice);
    await alice.page.waitForSelector('.msgr-gate');
    assert.match(await alice.page.$eval('.msgr-gate', (e) => e.innerText), /Sign in/);
  });

  for (const u of [alice, bob]) {
    const r = await u.page.evaluate(async (name, pass) => { const x = await fetch('/api/auth/signup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: name, password: pass }) }); return x.status; }, `${u.name}_ui`, PASS);
    assert.equal(r, 201);
    await u.page.reload({ waitUntil: 'networkidle2' });
    await u.page.waitForSelector('.os-dock');
    await launch(u);
    await u.page.waitForSelector('.msgr .msgr-side', { timeout: 15000 });
  }

  await t.test('alice starts a chat with bob and messages arrive live', async () => {
    await alice.page.click('.msgr-head .btn-primary');
    await alice.page.waitForSelector('.modal .input[type=search]');
    await alice.page.type('.modal .input[type=search]', 'bob_ui');
    await alice.page.waitForSelector('.modal .person.pick');
    await alice.page.click('.modal .person.pick');
    await alice.page.waitForSelector('.thread.has-conv .composer-input');
    await alice.page.type('.composer-input', 'Hello Bob!');
    await alice.page.keyboard.press('Enter');
    await bob.page.waitForSelector('.conv .unread', { timeout: 10000 });
    assert.equal(await bob.page.$eval('.conv .unread', (e) => e.textContent), '1');
    await bob.page.click('.conv');
    await bob.page.waitForFunction(() => document.querySelector('.thread-scroll')?.innerText.includes('Hello Bob!'));
    await alice.page.waitForFunction(() => document.querySelector('.thread-scroll')?.innerText.includes('Seen'), { timeout: 10000 });
  });

  await t.test('typing indicator reaches the other person', async () => {
    await bob.page.type('.composer-input', 'typing something...');
    await alice.page.waitForFunction(() => /typing/.test(document.querySelector('.thread-head')?.innerText || ''), { timeout: 8000 });
    await bob.page.keyboard.press('Enter');
    await alice.page.waitForFunction(() => document.querySelector('.thread-scroll')?.innerText.includes('typing something...'));
  });

  await t.test('people you chat with show under Online now, and Appear offline hides you in one click', async () => {
    const hide = '.msgr-head [aria-label="Appear offline"]';
    await alice.page.waitForFunction(() => document.querySelector('.msgr-online .online-person')?.innerText.includes('bob_ui'), { timeout: 8000 });
    await bob.page.click(hide);
    await bob.page.waitForFunction((s) => document.querySelector(s)?.getAttribute('aria-pressed') === 'true', {}, hide);
    await alice.page.waitForFunction(() => !document.querySelector('.msgr-online .online-person') && /Offline/.test(document.querySelector('.thread-head')?.innerText || ''), { timeout: 8000 });
    await bob.page.click(hide);
    await alice.page.waitForFunction(() => document.querySelector('.msgr-online .online-person')?.innerText.includes('bob_ui'), { timeout: 8000 });
    await bob.page.waitForSelector('.msgr-online .online-person');
    await bob.page.click('.msgr-online .online-person');
    await bob.page.waitForFunction(() => document.querySelector('.thread.has-conv .thread-head')?.innerText.includes('alice_ui'));
  });

  await t.test('video call connects both ways and the camera toggle is shared', async () => {
    await alice.page.click('.thread-head [aria-label="Video call"]');
    await bob.page.waitForSelector('.call-prompt:not([hidden]) [aria-label="Answer"]', { timeout: 10000 });
    await bob.page.click('.call-prompt [aria-label="Answer"]');
    for (const u of [alice, bob]) {
      await u.page.waitForFunction(() => [...document.querySelectorAll('.call-tile video')].some((v) => v.srcObject && v.videoWidth > 0 && !v.closest('.call-tile').querySelector('.call-name')?.innerText.includes('You')), { timeout: 20000 });
    }
    await alice.page.click('.call-bar [aria-label="Turn camera off"]');
    await bob.page.waitForFunction(() => document.querySelector('.call-tile.no-video'), { timeout: 8000 });
    await alice.page.click('.call-bar [aria-label="Leave call"]');
    await bob.page.waitForFunction(() => document.querySelector('.call-screen')?.hidden || document.querySelectorAll('.call-tile').length <= 1, { timeout: 8000 });
    await bob.page.click('.call-bar [aria-label="Leave call"]').catch(() => {});
  });

  assert.deepEqual(problems, []);
});
