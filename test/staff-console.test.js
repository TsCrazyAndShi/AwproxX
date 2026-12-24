'use strict';
/** The staff console in a browser: posting a photo, the owner reaching admin apps, site switches, and Terminal commands. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, chrome, sleep } = require('./staff-ui-helpers');
const { contrastOf } = require('./helpers');

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const menu = (f) => f.evaluate(() => [...document.querySelectorAll('.adm-nav span')].map((e) => e.textContent));

test('staff console', { skip: chrome ? false : 'no Chrome found', timeout: 220000 }, async (t) => {
  const { srv, people, make, open, db } = await setup(t);
  for (const [n, r] of [['olive', 'owner'], ['cody', 'coowner'], ['adam', 'admin'], ['mira', 'user']]) await make(n, r);

  await t.test('an admin posts a photo from the console and visitors get it', async () => {
    const page = await open('adam', '/admin#messages');
    await page.waitForSelector('.msg-grid');
    const input = await page.$('input[type="file"]');
    const file = require('node:path').join(srv.dir, 'pic.png');
    require('node:fs').writeFileSync(file, Buffer.from(PNG, 'base64'));
    await input.uploadFile(file);
    await page.waitForSelector('.msg-preview:not([hidden]) img');
    await page.type('textarea[aria-label="Message"]', 'Team photo');
    await page.evaluate(() => [...document.querySelectorAll('.btn-primary')].find((b) => b.textContent.includes('Post')).click());
    await page.waitForFunction(() => [...document.querySelectorAll('.msg-item')].some((m) => m.textContent.includes('Team photo') && m.querySelector('img')), { timeout: 8000 });
    const row = await db.get("SELECT image_type FROM home_messages WHERE body = 'Team photo'");
    assert.equal(row.image_type, 'image/webp', 'the photo was re-encoded, which removes hidden location data');
    assert.equal((await people.mira.c.get('/api/home/message')).json.count, 6);
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('the Admin abuse board starts and stops an effect', async () => {
    const page = await open('olive', '/admin#abuse');
    await page.waitForSelector('[data-fx="confetti"]');
    await page.click('[data-fx="confetti"]');
    await page.waitForFunction(() => document.querySelector('.fx-active')?.textContent.includes('Confetti'), { timeout: 6000 });
    await page.evaluate(() => [...document.querySelectorAll('.fx-run .btn')][0].click());
    await page.waitForFunction(() => document.querySelector('.fx-active')?.textContent.includes('Nothing is running'), { timeout: 6000 });
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('the owner reaches the admin apps from the Owner Panel', async () => {
    const page = await open('olive', '/admin#apps');
    await page.waitForSelector('[data-open="admin:overview"]');
    await page.click('[data-open="admin:overview"]');
    await page.waitForFunction(() => document.querySelector('.adm-panel strong')?.textContent === 'Admin Panel', { timeout: 5000 });
    assert.ok(!(await menu(page)).includes('Server'), 'it shows exactly what an admin sees');
    assert.match(await page.$eval('.adm-viewas', (e) => e.textContent), /Owner permissions/);
    await page.evaluate(() => document.querySelector('.adm-viewas .btn').click());
    await page.waitForFunction(() => document.querySelector('.adm-panel strong')?.textContent === 'Owner Panel', { timeout: 5000 });
    await page.evaluate(`window.contrastOf = ${contrastOf}; document.documentElement.dataset.theme = 'light';`);
    assert.ok(await page.$eval('.adm-title .chip', (e) => window.contrastOf(e, '#fff')) >= 4.5, 'the gold of the Owner Panel is readable on white');
    await page.close();
    const co = await open('adam', '/admin?as=coowner');
    await co.waitForSelector('.adm-nav');
    assert.equal(await co.$eval('.adm-panel strong', (e) => e.textContent), 'Admin Panel', 'an admin cannot open a higher panel');
    await co.close();
  });

  await t.test('in the OS, each admin app opens in its own window', async () => {
    const page = await open('olive', '/os');
    await page.waitForSelector('.os-dock-item[data-app="abuse"]', { timeout: 15000 });
    await page.evaluate(() => window.__os.desktop.launch('staff', { view: 'apps' }));
    await page.waitForSelector('iframe[title="Staff panel"]');
    const hub = await (await page.$('iframe[title="Staff panel"]')).contentFrame();
    await hub.waitForSelector('[data-open="admin:overview"]');
    await hub.click('[data-open="admin:overview"]');
    await page.waitForFunction(() => document.querySelectorAll('iframe[title="Staff panel"]').length === 2, { timeout: 6000 });
    await hub.evaluate(() => document.querySelector('[data-open=":abuse"]').click());
    await page.waitForFunction(() => document.querySelectorAll('iframe[title="Staff panel"]').length === 3, { timeout: 6000 });
    const titles = await page.evaluate(() => window.__os.desktop.wm.list.map((w) => w.title));
    assert.ok(titles.includes('Admin Panel') && titles.includes('Admin Abuse'), titles.join(', '));
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('site controls work from the console', async () => {
    const page = await open('olive', '/admin#site');
    await page.waitForSelector('[data-switch="messages"] input');
    await page.evaluate(() => document.querySelector('[data-switch="messages"] input').click());
    await page.waitForFunction(async () => !(await (await fetch('/api/home/message')).json()).enabled, { timeout: 5000, polling: 150 });
    await page.waitForSelector('[data-switch="messages"] input');
    await page.evaluate(() => document.querySelector('[data-switch="messages"] input').click());
    await page.waitForFunction(async () => (await (await fetch('/api/home/message')).json()).enabled, { timeout: 5000, polling: 150 });
    assert.equal(await page.$eval('[data-switch="ai"] input', (e) => e.disabled), true, 'locked: no AI key on this test server');
    await page.close();
  });

  await t.test('the Terminal runs the new staff commands', async () => {
    const page = await open('olive', '/os');
    await page.waitForSelector('.os-dock', { timeout: 20000 });
    await page.evaluate(() => window.__os.desktop.launch('terminal'));
    await page.waitForSelector('.term-input');
    await sleep(350);
    const run = async (cmd) => {
      const n = await page.evaluate(() => document.querySelectorAll('.term-row').length);
      await page.type('.term-input', cmd);
      await page.keyboard.press('Enter');
      await page.waitForFunction((x) => document.querySelectorAll('.term-row').length > x + 1, { timeout: 6000 }, n);
      await sleep(120);
      return page.evaluate((x) => [...document.querySelectorAll('.term-row')].slice(x + 1).map((e) => e.innerText).join('\n'), n);
    };
    assert.match(await run('admin effects'), /disto/);
    assert.match(await run('admin abuse disto 5'), /Disto is live for 5s on everyone/);
    assert.match(await run('admin stop'), /stopped 1/);
    assert.match(await run('admin say "Hello everyone"'), /announced/);
    assert.match(await run('admin msg "From the terminal"'), /posted/);
    assert.match(await run('admin kick mira'), /signed out/);
    assert.match(await run('admin mute mira 5'), /muted for 5 min/);
    assert.match(await run('admin unmute mira'), /can talk again/);
    assert.match(await run('admin audit 5'), /user.unmute/);
    assert.match(await run('admin online'), /online/);
    assert.match(await run('admin site'), /maintenance\s+off/);
    assert.deepEqual(page.problems, []);
    await page.close();
  });
});
