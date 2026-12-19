'use strict';
/** Terminal admin commands: hidden from members, role-limited for staff, same rules as the Admin Panel. Needs Chrome or Edge. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { staffServer } = require('./staff-helpers');
const { gotoApp } = require('./helpers');
const { chrome, sleep } = require('./panic-helpers');

test('terminal admin', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const { srv, db, people, make, role } = await staffServer(t);
  for (const [n, r] of [['olive', 'owner'], ['adam', 'admin'], ['mira', 'user'], ['tess', 'user']]) await make(n, r);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(() => browser.close());

  const terminal = async (who) => {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    page.problems = [];
    page.on('pageerror', (e) => page.problems.push(e.message));
    await page.setCookie(...[...people[who].c.jar].map(([name, value]) => ({ name, value, url: srv.base })));
    await page.evaluateOnNewDocument(() => { localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'Sam', avatarColor: 10, mode: 'account', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: 1 })); localStorage.setItem('awx.os.welcomed', 'true'); localStorage.removeItem('awx.os.session'); });
    await gotoApp(page, srv.base, '/os', { waitUntil: 'networkidle2' });
    await page.waitForSelector('.os-dock', { timeout: 20000 });
    await page.evaluate(() => window.__os.desktop.launch('terminal'));
    await page.waitForSelector('.term-input');
    await sleep(400);
    page.run = async (cmd) => {
      const before = await page.evaluate(() => document.querySelectorAll('.term-row').length);
      await page.type('.term-input', cmd);
      await page.keyboard.press('Enter');
      await page.waitForFunction((n) => document.querySelectorAll('.term-row').length > n + 1 || /./.test(''), { timeout: 8000 }, before).catch(() => {});
      await sleep(700);
      return page.evaluate((n) => [...document.querySelectorAll('.term-row')].slice(n + 1).map((e) => e.innerText).join('\n'), before);
    };
    return page;
  };

  await t.test('a member cannot tell the command exists', async () => {
    const page = await terminal('mira');
    assert.match(await page.run('admin'), /admin: command not found/);
    assert.match(await page.run('admin users'), /command not found/);
    assert.ok(!(await page.run('help')).includes('admin'));
    await page.close();
  });

  await t.test('an admin can moderate and post but not change roles or see the server', async () => {
    const page = await terminal('adam');
    assert.match(await page.run('help'), /staff: admin/);
    assert.match(await page.run('admin whoami'), /adam: admin, cannot change roles/);
    assert.match(await page.run('admin users tess'), /tess\s+member\s+active/);
    assert.match(await page.run('admin ban tess 2 being rude'), /tess suspended for 2 hours/);
    assert.ok((await db.get('SELECT banned_until FROM users WHERE id = ?', [people.tess.id])).banned_until > Date.now());
    assert.match(await page.run('admin users tess'), /suspended/);
    assert.match(await page.run('admin unban tess'), /tess is active again/);
    assert.match(await page.run('admin role tess admin'), /Only co-owners and owners/);
    assert.match(await page.run('admin ban olive'), /ranked below you/);
    assert.match(await page.run('admin server'), /Only the owner/);
    assert.match(await page.run('admin post fix "Typo fix" "Fixed a typo on the home page"'), /posted: Typo fix/);
    assert.match(await page.run('admin updates'), /Typo fix/);
    assert.match(await page.run('admin post wizard "x" "y"'), /usage: admin post/);
    assert.match(await page.run('admin nope'), /unknown command/);
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('the owner can change roles, read the server and open the panel, without leaking secrets', async () => {
    const page = await terminal('olive');
    assert.match(await page.run('admin whoami'), /olive: owner, can give: user, admin, coowner/);
    assert.match(await page.run('admin role tess coowner'), /tess is now co-owner/);
    assert.equal(await role('tess'), 'coowner');
    assert.match(await page.run('admin role olive user'), /own account/);
    assert.match(await page.run('admin role tess user'), /tess is now member/);
    const server = await page.run('admin server');
    assert.match(server, /node v/);
    assert.ok(!server.includes('roles-test-admin-key'));
    const updates = await page.run('admin updates');
    const id = updates.split('\n').find((l) => /Typo fix/.test(l)).split(' ')[0];
    assert.match(await page.run(`admin unpost ${id.slice(0, 12)}`), /deleted: Typo fix/);
    await page.run('admin panel');
    await page.waitForSelector('iframe[title="Staff panel"]', { timeout: 8000 });
    assert.deepEqual(page.problems, []);
    await page.close();
  });
});
