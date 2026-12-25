'use strict';
/** The staff panel in AWprox OS: only staff get it, named per role, with a role-specific menu. Needs Chrome or Edge. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { staffServer } = require('./staff-helpers');
const { gotoApp } = require('./helpers');

const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));

const NAME = { owner: 'olive', coowner: 'cody', admin: 'adam' };
const EXPECT = {
  owner: { app: 'Owner Panel', menu: ['Overview', 'Users', 'Reports', 'Updates', 'Home messages', 'Admin abuse', 'Broadcast', 'Staff and roles', 'Audit log', 'Site controls', 'User tags', 'API keys', 'Server', 'Admin apps'] },
  coowner: { app: 'Co-owner Panel', menu: ['Overview', 'Users', 'Reports', 'Updates', 'Home messages', 'Admin abuse', 'Broadcast', 'Staff and roles', 'Audit log'] },
  admin: { app: 'Admin Panel', menu: ['Overview', 'Users', 'Reports', 'Updates', 'Home messages', 'Admin abuse', 'Broadcast', 'My activity'] },
};

test('staff panel in the OS', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const { srv, people, make } = await staffServer(t);
  for (const [n, r] of [['olive', 'owner'], ['cody', 'coowner'], ['adam', 'admin'], ['mira', 'user']]) await make(n, r);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(() => browser.close());
  const seed = () => {
    localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'Sam', avatarColor: 10, mode: 'account', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: 1 }));
    localStorage.setItem('awx.os.welcomed', 'true');
    localStorage.removeItem('awx.os.session');
  };
  const os = async (who) => {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    page.problems = [];
    page.on('pageerror', (e) => page.problems.push(e.message));
    await page.setCookie(...[...people[who].c.jar].map(([name, value]) => ({ name, value, url: srv.base })));
    await page.evaluateOnNewDocument(seed);
    await gotoApp(page, srv.base, '/os', { waitUntil: 'networkidle2' });
    await page.waitForSelector('.os-dock', { timeout: 20000 });
    return page;
  };
  const dockNames = (page) => page.evaluate(() => [...document.querySelectorAll('.os-dock-item[data-app]')].map((e) => e.getAttribute('data-name')));

  for (const [who, want] of Object.entries(EXPECT)) {
    await t.test(`${who}: the dock has "${want.app}" and its menu matches the role`, async () => {
      const page = await os(NAME[who]);
      assert.ok((await dockNames(page)).includes(want.app), 'pinned in the dock');
      assert.ok(await page.evaluate((n) => [...document.querySelectorAll('.dicon-label')].some((e) => e.textContent === n), want.app), 'icon on the desktop');
      await page.evaluate(() => window.__os.desktop.launch('staff'));
      // Watched from the page: a frame handle taken before the window has loaded its console can miss it (seen under load).
      await page.waitForFunction(() => { try { return Boolean(document.querySelector('iframe[title="Staff panel"]').contentDocument.querySelector('.adm-nav')); } catch { return false; } }, { polling: 200, timeout: 30000 });
      const frame = await (await page.$('iframe[title="Staff panel"]')).contentFrame();
      assert.equal(await frame.$eval('.adm-panel strong', (e) => e.textContent), want.app);
      assert.deepEqual(await frame.evaluate(() => [...document.querySelectorAll('.adm-nav span')].map((e) => e.textContent)), want.menu);
      assert.deepEqual(page.problems, []);
      await page.close();
    });
  }

  await t.test('a plain member has no staff panel anywhere', async () => {
    const page = await os('mira');
    const names = await dockNames(page);
    assert.ok(!names.some((n) => /Panel/.test(n)));
    assert.equal(await page.evaluate(() => Boolean(document.querySelector('[data-app="staff"]'))), false);
    assert.equal(await page.evaluate(async () => (await import('/js/os/apps.js')).APP_BY_ID.has('staff')), false);
    await page.close();
  });

  await t.test('the owner Server menu opens the server view without secrets', async () => {
    const page = await os('olive');
    await page.evaluate(() => window.__os.desktop.launch('staff'));
    await page.waitForSelector('iframe[title="Staff panel"]');
    const frame = await (await page.$('iframe[title="Staff panel"]')).contentFrame();
    await frame.waitForSelector('.adm-nav');
    await frame.evaluate(() => [...document.querySelectorAll('.adm-nav')].find((b) => /Server/.test(b.textContent)).click());
    await frame.waitForFunction(() => /Runtime/.test(document.body.innerText) && /Features/.test(document.body.innerText), { timeout: 8000 });
    const text = await frame.evaluate(() => document.body.innerText);
    assert.match(text, /read-only/);
    assert.ok(!text.includes('roles-test-admin-key'));
    await page.close();
  });
});
