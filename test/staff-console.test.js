'use strict';
/** The staff console in a browser: posting a photo, the owner reaching admin apps, site switches, and Terminal commands. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, chrome, sleep } = require('./staff-ui-helpers');
const { client, contrastOf } = require('./helpers');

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

  await t.test('the owner makes an API key, tries commands with it and switches it off', async () => {
    await people.olive.c.post('/api/admin/keys', { name: 'Backup', role: 'admin' });
    const page = await open('olive', '/admin#keys');
    const NEW = 'input[aria-label="The new key"]';
    /** Opens a command on the page, runs it and gives the answer. */
    const run = async (command) => {
      const box = await page.waitForSelector(`details[data-command="${command}"]`);
      if (!(await box.evaluate((e) => e.open))) await (await box.$('summary')).click();
      await box.evaluate((e) => { e.querySelector('.api-answer')?.replaceChildren(); });
      await (await box.waitForSelector('button[type="submit"]')).click();
      await page.waitForFunction((e) => e.querySelector('.api-answer').textContent, { timeout: 6000 }, box);
      return box.$eval('.api-answer', (e) => e.textContent);
    };
    await page.type('input[aria-label="Name of the new key"]', 'Discord bot');
    await page.click('.api-new button[type="submit"]');
    await page.waitForSelector(NEW);
    assert.match(await page.$eval(NEW, (e) => e.value), /^awx_[\w-]{43}$/);
    const keys = () => page.$$eval('.api-key', (rows) => rows.map((e) => e.textContent));
    await page.waitForFunction(() => document.querySelectorAll('.api-key').length === 2);
    assert.match((await keys())[1], /Discord bot.*Admin.*olive.*never used/);
    assert.match(await run('GET /server'), /^OK[^]*"runtime"/, 'without a key it runs as the owner');
    await page.click('.api-try');
    assert.match(await run('GET /server'), /^403[^]*Only the owner/, 'now with the key, which is an Admin');
    assert.match(await run('GET /overview'), /^OK[^]*"role": "admin"/);
    assert.match(await run('POST /users/:id/warn'), /real id/, 'nothing is sent before there is an id');
    assert.match(await run('POST /messages'), /^OK[^]*"name": "Discord bot"/);
    const file = require('node:path').join(srv.dir, 'phone.png');
    require('node:fs').writeFileSync(file, Buffer.from(PNG, 'base64'));
    await page.click('details[data-command="POST /messages/photo"] summary');
    await (await page.waitForSelector('details[data-command="POST /messages/photo"] input[type="file"]')).uploadFile(file);
    assert.match(await run('POST /messages/photo'), /^OK/);
    assert.equal((await db.get("SELECT image_type FROM home_messages WHERE author_name = 'Discord bot' AND image_file IS NOT NULL")).image_type, 'image/webp', 're-encoded, as on Home messages: no hidden location data');
    const code = () => page.$eval('details[data-command="POST /messages"] .api-example', (e) => e.textContent);
    assert.match(await code(), /await fetch\("http[^]*\/api\/admin\/messages"/);
    await page.select('select[aria-label="Examples in"]', 'powershell');
    assert.match(await code(), /Invoke-RestMethod/);
    assert.ok(!(await code()).includes('awx_'), 'the key itself is never in an example');
    await page.$eval('details[data-command="POST /messages"] textarea', (e) => { e.value = '{ "text": "New words", }'; e.dispatchEvent(new Event('input')); });
    assert.match(await code(), /not valid JSON/, 'the last example would send the old words');

    const off = await page.waitForSelector('button[aria-label="Switch off Backup"]');
    await off.scrollIntoView();
    const { x, y } = await off.clickablePoint();
    await page.mouse.click(x, y); // a double click
    await sleep(150);
    await page.mouse.click(x, y);
    await page.waitForFunction(() => document.querySelector('.api-key').textContent.includes('Switched off'), { timeout: 6000 });
    assert.match(await run('GET /overview'), /^OK/, 'the next key was not under the second click');
    await page.click('button[aria-label="Switch off Discord bot"]');
    await page.waitForFunction((sel) => !document.querySelector(sel), { timeout: 6000 }, NEW);
    assert.match((await keys())[1], /Discord bot.*Switched off/);
    assert.match(await run('GET /overview'), /^403[^]*key does not work/);

    await page.$eval('.api-secret', (e) => { e.value = ''; });
    await page.evaluate(() => { const real = window.fetch; window.fetch = (u, o) => (/\/api\/admin\/keys$/.test(u) && (o?.method || 'GET') === 'GET' ? Promise.reject(new TypeError('no answer')) : real(u, o)); });
    await run('POST /keys');
    await sleep(300);
    assert.match(await page.$eval('details[data-command="POST /keys"] .api-answer', (e) => e.textContent), /^OK[^]*awx_/, 'a new key stays on the screen when the list above cannot be read');
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('the console says when a key does not work, and opens with one that does', async () => {
    const { key } = (await people.olive.c.post('/api/admin/keys', { name: 'Console', role: 'coowner' })).json;
    const page = await open(null, '/admin');
    const use = async (text) => { await page.waitForSelector('.adm-key input'); await page.type('.adm-key input', text); await page.click('.adm-key button'); };
    const says = (part) => page.waitForFunction((p) => document.querySelector('.adm .notice.err')?.textContent.includes(p) && document.querySelector('.adm-key input'), { timeout: 6000 }, part);
    await use('awx–key');
    assert.ok(await page.waitForSelector('.adm-key input:invalid', { timeout: 6000 }), 'no browser can send that: the page would be stuck');
    await page.$eval('.adm-key input', (e) => { e.value = ''; });
    await use('not-the-key');
    await says('key does not work');
    for (let i = 0; i < 8; i++) await client(srv.base).get('/api/admin/overview', { headers: { 'x-admin-key': `guess-${i}` } });
    await use('not-the-key');
    await says('Too many wrong keys');
    await use(key);
    await page.waitForFunction(() => document.querySelector('.adm-panel strong')?.textContent === 'Co-owner Panel', { timeout: 6000 });
    assert.deepEqual(page.problems, []);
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
    const { key } = (await people.olive.c.post('/api/admin/keys', { name: 'olive', role: 'admin' })).json;
    await client(srv.base).post('/api/admin/announce', { text: 'Not olive' }, { headers: { 'x-admin-key': key } });
    assert.match(await run('admin audit 5'), /olive \(API key\) +announce[^]*user.unmute/);
    assert.match(await run('admin online'), /online/);
    assert.match(await run('admin site'), /maintenance\s+off/);
    assert.deepEqual(page.problems, []);
    await page.close();
  });
});
