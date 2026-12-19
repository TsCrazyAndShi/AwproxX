'use strict';
const { gotoApp } = require('./helpers');
/** Update log page and the admin Staff and Updates tabs. Needs Chrome or Edge. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { staffServer } = require('./staff-helpers');

const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
const count = (page, sel) => page.evaluate((s) => document.querySelectorAll(s).length, sel);

test('update log and staff tabs', { skip: chrome ? false : 'no Chrome found', timeout: 120000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const { srv, people, make, role } = await staffServer(t);
  await make('olive', 'owner');
  await make('adam', 'admin');
  await make('mira');
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(() => browser.close());
  const open = async (who) => {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    page.problems = [];
    page.on('pageerror', (e) => page.problems.push(e.message));
    if (who) await page.setCookie(...[...people[who].c.jar].map(([name, value]) => ({ name, value, url: srv.base })));
    return page;
  };

  await t.test('the public page lists updates, filters by type, and hides staff buttons', async () => {
    const page = await open();
    await gotoApp(page, srv.base, `/updates`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('.up-item');
    assert.ok((await count(page, '.up-item')) >= 5);
    assert.match(await page.$eval('h1', (e) => e.textContent), /Update log/);
    assert.equal(await count(page, 'a[href="/admin#updates"]'), 0, 'no write button for visitors');
    await page.evaluate(() => [...document.querySelectorAll('.up-chip')].find((b) => /^Better/.test(b.textContent)).click());
    const kinds = await page.evaluate(() => [...new Set([...document.querySelectorAll('.up-kind')].map((x) => x.textContent))]);
    assert.deepEqual(kinds, ['Better']);
    assert.deepEqual(page.problems, []);
  });

  await t.test('an owner changes a role from the Users tab and can publish an update', async () => {
    const page = await open('olive');
    await gotoApp(page, srv.base, `/admin#users`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('select[aria-label="Role for mira"]');
    assert.equal(await count(page, 'select[aria-label="Role for olive"]'), 0, 'no picker for yourself');
    await page.select('select[aria-label="Role for mira"]', 'admin');
    await page.waitForFunction(() => /now Admin/.test(document.body.innerText));
    assert.equal(await role('mira'), 'admin');

    await gotoApp(page, srv.base, `/admin#updates`, { waitUntil: 'networkidle2' });
    await page.reload({ waitUntil: 'networkidle2' }); // the tab is read when the page loads
    await page.waitForSelector('.adm-section .btn-primary');
    await page.click('.adm-section .btn-primary');
    await page.waitForSelector('.modal input[maxlength="100"]');
    await page.type('.modal input[maxlength="100"]', 'Roles are live');
    await page.type('.modal textarea', 'Admins, co-owners and owners.');
    await page.evaluate(() => [...document.querySelectorAll('.modal .btn-primary')].find((b) => /Publish/.test(b.textContent)).click());
    await page.waitForFunction(() => /Roles are live/.test(document.body.innerText), { timeout: 8000 });
    const pub = await open();
    await gotoApp(pub, srv.base, `/updates`, { waitUntil: 'networkidle2' });
    assert.match(await pub.$eval('.up-list', (e) => e.textContent), /Roles are live/);
    // The console's "View public page" opens the update log in the same page (its address can't be visited directly).
    assert.equal(await count(page, 'a[href="/updates"][target="_blank"]'), 0, 'no new tab at an address that says "page does not exist"');
    await page.evaluate(() => [...document.querySelectorAll('a[data-app="updates"]')].find((a) => /View public page/.test(a.textContent)).click());
    await page.waitForFunction(() => document.documentElement.dataset.view === 'updates' && /Roles are live/.test(document.body.innerText), { polling: 200, timeout: 15000 }); // a timer: this tab is in the background now
    assert.equal(await page.evaluate(() => location.pathname), '/');
    assert.deepEqual(page.problems, []);
  });

  await t.test('a plain admin sees roles but cannot change them and has no Staff menu; the owner does', async () => {
    const page = await open('adam');
    await gotoApp(page, srv.base, `/admin#users`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('table');
    assert.equal(await count(page, 'select[aria-label^="Role for"]'), 0);
    const menu = await page.evaluate(() => [...document.querySelectorAll('.adm-nav span')].map((e) => e.textContent));
    assert.ok(!menu.includes('Staff and roles') && !menu.includes('Server'));
    assert.deepEqual(page.problems, []);
    const boss = await open('olive');
    await gotoApp(boss, srv.base, `/admin#staff`, { waitUntil: 'networkidle2' });
    await boss.waitForSelector('table');
    const text = await boss.evaluate(() => document.body.innerText);
    assert.match(text, /adam/);
    assert.match(text, /npm run set-role/);
    assert.deepEqual(boss.problems, []);
  });
});
