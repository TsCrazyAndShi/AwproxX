'use strict';
/**
 * A password reset link (emailed, or made by a co-owner in the staff console) goes to XDS Global, the only address that
 * can be visited. The entry phrase then opens AWprox OS there, and the OS opens the form for a new password.
 * Needs Chrome or Edge.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, client } = require('./helpers');
const { chrome } = require('./panic-helpers');

test('a reset link leads through XDS Global and the entry phrase to a new password', { skip: chrome ? false : 'no Chrome found', timeout: 120000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const mails = [];
  srv.app.ctx.auth.mailer.send = async (m) => { mails.push(m); return { delivered: true, channel: 'test' }; };

  const c = client(srv.base);
  assert.equal((await c.post('/api/auth/signup', { username: 'rita', email: 'rita@example.com', password: 'Old-Pass-Phrase-77' })).status, 201);
  assert.equal((await c.post('/api/auth/password/forgot', { email: 'rita@example.com' })).status, 202);
  const link = new URL(/\S+#reset=[\w-]+/.exec(mails[0].text)[0]);

  const page = await browser.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'Rita', avatarColor: 10, mode: 'guest', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: 1 }));
    localStorage.setItem('awx.os.welcomed', 'true');
    localStorage.setItem('awx.prefs.v1', JSON.stringify({ 'startup.boot': false, 'appearance.animations': false }));
  });
  // The link as emailed, on this test server's address.
  await page.goto(`${srv.base}${link.pathname}${link.search}${link.hash}`, { waitUntil: 'networkidle2' });
  // XDS Global's home page (where the entry phrase is typed), not its "page not found".
  await page.waitForSelector('.hero input[name="first-name"]', { timeout: 15000 });
  await page.type('.hero input[name="first-name"]', 'XaineS', { delay: 10 });
  await page.waitForSelector('.modal[aria-label="Choose a new password"] input[name="password"]', { timeout: 20000 });
  await page.type('.modal input[name="password"]', 'Brand-New-Phrase-88');
  await page.click('.modal button[type="submit"]');
  await page.waitForFunction(() => !location.hash.includes('reset='), { timeout: 10000 });

  const r = await client(srv.base).post('/api/auth/login', { identifier: 'rita', password: 'Brand-New-Phrase-88' });
  assert.equal(r.status, 200, 'the new password works');
  assert.deepEqual(problems, []);
});
