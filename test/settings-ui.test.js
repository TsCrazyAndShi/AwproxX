'use strict';
/**
 * Settings (public/js/ui/settings-panel.js, os/apps/settings.js, ui/pqc-ui.js): groups, the first page, a search that forgives a typo,
 * settings that only show when they matter, the narrow layout, and post-quantum protection. Needs Chrome or Edge; skipped otherwise.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { osServer, chrome, sleep } = require('./os-helpers');

test('AWprox OS Settings', { skip: chrome ? false : 'no Chrome found', timeout: 120000 }, async (t) => {
  const { open } = await osServer(t);
  const pages = (page) => page.$$eval('.set-nav-item', (e) => e.map((x) => x.textContent));
  const go = (page, name) => page.evaluate((n) => [...document.querySelectorAll('.set-nav-item')].find((b) => b.textContent === n).click(), name);
  const search = async (page, text) => { await page.$eval('.set-search', (e) => { e.value = ''; }); await page.type('.set-search', text); await sleep(200); };
  const found = (page) => page.$$eval('.set-body [data-setting]', (e) => e.map((x) => x.dataset.setting));

  await t.test('the menu is in groups, and every page opens with its settings', async () => {
    const page = await open();
    await page.launch('settings');
    assert.deepEqual(await page.$$eval('.set-nav-title', (e) => e.map((x) => x.textContent)), ['Look and feel', 'Internet', 'People', 'System']);
    const names = await pages(page);
    assert.deepEqual([names[0], names.length], ['Home', 15]);
    for (const name of names.slice(1)) {
      await go(page, name);
      assert.equal(await page.$eval('.set-head h2', (e) => e.textContent), name);
      assert.ok((await found(page)).length >= 1, name);
    }
    await sleep(500);
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('every setting of the list is on exactly one page', async () => {
    const page = await open();
    await page.launch('settings');
    const all = await page.evaluate(async () => (await import('/js/core/settings-schema.js')).SETTINGS.filter((s) => !s.needs).map((s) => s.id));
    const seen = [];
    for (const name of (await pages(page)).slice(1)) { await go(page, name); seen.push(...await found(page)); }
    assert.deepEqual([...seen].sort(), [...all].sort());
    await page.close();
  });

  await t.test('search: the best match first, a typo forgiven, the words marked, and nothing said plainly', async () => {
    const page = await open();
    await page.launch('settings');
    await search(page, 'lock');
    assert.equal((await found(page))[0].startsWith('security.'), true);
    assert.ok(await page.$('.set-body mark'));
    await search(page, 'wallpapr');
    assert.ok((await found(page)).includes('wallpaper.id'), (await found(page)).join());
    await search(page, 'qqqq');
    assert.match(await page.$eval('.set-body', (e) => e.innerText), /No settings match "qqqq"/);
    await page.focus('.set-search'); await page.keyboard.press('Escape');
    assert.equal(await page.$eval('.set-nav-item.active', (e) => e.textContent), 'Home');
    // A result can be changed where it is.
    await search(page, '24-hour');
    await page.click('[data-setting="appearance.clock24"] input');
    await page.waitForFunction(() => /^\d{1,2}:\d{2}$/.test(document.querySelector('.os-time').textContent));
    await page.close();
  });

  await t.test('"Custom search URL" shows only with the custom search engine, and choosing one keeps the keyboard where it is', async () => {
    const page = await open();
    await page.launch('settings', { category: 'browser' });
    const engine = '[data-setting="browser.searchEngine"] select';
    const focused = () => page.evaluate((s) => document.activeElement === document.querySelector(s), engine);
    assert.equal(await page.$('[data-setting="browser.customSearch"]'), null);
    await page.focus(engine);
    await page.evaluate((s) => { window.__select = document.querySelector(s); }, engine);
    await page.select(engine, 'bing');
    assert.deepEqual([await focused(), await page.evaluate((s) => window.__select === document.querySelector(s), engine)], [true, true], 'nothing was drawn again');
    await page.select(engine, 'custom');
    await page.waitForSelector('[data-setting="browser.customSearch"]');
    assert.equal(await focused(), true);
    // The search counts what it shows.
    const count = async () => { await search(page, 'custom search url'); return page.evaluate(() => [Number(/^\d+/.exec(document.querySelector('.set-count')?.textContent)?.[0] || 0), document.querySelectorAll('.set-body [data-setting]').length]); };
    const [n, shown] = await count();
    assert.equal(n, shown);
    assert.ok((await found(page)).includes('browser.customSearch'));
    await page.evaluate(async () => (await import('/js/core/prefs.js')).prefs.set('browser.searchEngine', 'google'));
    const [n2, shown2] = await count();
    assert.equal(n2, shown2);
    assert.ok(!(await found(page)).includes('browser.customSearch'));
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('"Reset section" puts back that page only', async () => {
    const page = await open({ prefs: { 'dock.size': 'large', 'appearance.fontScale': 110 } });
    await page.launch('settings', { category: 'dock' });
    await page.evaluate(() => [...document.querySelectorAll('.set-head button')].find((b) => b.textContent === 'Reset section').click());
    assert.deepEqual(await page.evaluate(async () => { const { prefs } = await import('/js/core/prefs.js'); return [prefs.get('dock.size'), prefs.get('appearance.fontScale')]; }), ['medium', 110]);
    await page.close();
  });

  await t.test('in a narrow window the menu comes first, then the page with a way back', async () => {
    const page = await open({ size: [390, 844] });
    await page.launch('settings');
    const shows = (sel) => page.$eval(sel, (e) => e.offsetParent !== null);
    assert.deepEqual([await shows('.set-side'), await shows('.set-body')], [true, false]);
    await go(page, 'Appearance');
    assert.deepEqual([await shows('.set-side'), await shows('.set-body')], [false, true]);
    await page.click('.set-back');
    assert.deepEqual([await shows('.set-side'), await shows('.set-body')], [true, false]);
    // Typing goes on in the search box while the results show.
    await page.focus('.set-search');
    await page.keyboard.type('wallpaper', { delay: 180 });
    await sleep(200);
    assert.deepEqual(await page.evaluate(() => [document.querySelector('.set-search').value, document.activeElement.className]), ['wallpaper', 'input set-search']);
    assert.deepEqual([await shows('.set-search'), await shows('.set-body'), await shows('.set-nav')], [true, true, false]);
    assert.ok((await found(page)).includes('wallpaper.id'));
    await page.click('.set-back');
    assert.deepEqual([await page.$eval('.set-search', (e) => e.value), await shows('.set-nav'), await shows('.set-body')], ['', true, false], 'and back is the whole menu');
    await page.close();
  });

  await t.test('the first page leaves nothing behind when it is left', async () => {
    const page = await open();
    await page.launch('settings');
    const ears = () => page.evaluate(async () => { const { auth } = await import('/js/core/auth.js'); const { prefs } = await import('/js/core/prefs.js'); return [auth, prefs].map((x) => [...x._handlers.values()].reduce((n, s) => n + s.size, 0)); });
    await go(page, 'Appearance'); await go(page, 'Home');
    const before = await ears();
    for (let i = 0; i < 3; i++) { await go(page, 'Appearance'); await go(page, 'Home'); }
    assert.deepEqual(await ears(), before);
    await page.close();
  });

  await t.test('post-quantum protection says what is known, and checks a website through the server', async () => {
    const page = await open();
    await page.launch('settings', { category: 'security' });
    await page.waitForSelector('.pqc-row .chip');
    const text = await page.$eval('.pqc-rows', (e) => e.innerText);
    assert.match(text, /This browser to AWprox[\s\S]*came over http[\s\S]*Not encrypted/);
    assert.match(text, /AWprox to websites[\s\S]*Hybrid/);
    await page.type('[aria-label="Website to check"]', 'localhost'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => /Refused/.test(document.querySelector('.pqc-out').textContent));
    await page.close();
  });
});
