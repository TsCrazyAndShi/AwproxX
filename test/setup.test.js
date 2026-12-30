'use strict';
/**
 * The first visit (public/js/os/wizard.js, mini.js): exactly eight steps with a live picture, progress that survives a reload, wrong
 * answers explained, steps that can be skipped, and what was chosen in place on the desktop. Needs Chrome or Edge; skipped otherwise.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { osServer, chrome, sleep } = require('./os-helpers');

test('AWprox OS setup', { skip: chrome ? false : 'no Chrome found', timeout: 120000 }, async (t) => {
  const { open } = await osServer(t);
  const next = (page) => page.click('.wiz-nav .btn-primary');
  const title = (page) => page.$eval('.wiz-title', (e) => e.textContent);
  const at = (page, text) => page.waitForFunction((x) => document.querySelector('.wiz-count')?.textContent === x, {}, `Step ${text} of 8`);

  await t.test('eight steps from Welcome to the desktop, and everything chosen is there', async () => {
    const page = await open({ profile: null, wait: '.wiz' });
    assert.deepEqual([await title(page), (await page.$$('.wiz-rail li')).length], ['Welcome', 8]);
    const clock = () => page.$eval('.wiz-time', (e) => e.textContent);
    await page.evaluate(() => document.querySelector('.wiz-row [aria-label="24-hour clock"]').click());
    await page.waitForFunction(() => /^\d{1,2}:\d{2}$/.test(document.querySelector('.wiz-time').textContent));
    assert.match(await clock(), /^\d{1,2}:\d{2}$/, 'the picture follows');
    const pick = (v) => page.$eval('.wiz-row select', (e, x) => { e.value = x; e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
    const other = await open({ profile: null, wait: '.wiz' }); // the switch goes with the region until somebody turns it
    await other.$eval('.wiz-row select', (e) => { e.value = 'de-DE'; e.dispatchEvent(new Event('change', { bubbles: true })); });
    await other.waitForFunction(() => document.querySelector('.wiz-title').textContent === 'Willkommen');
    assert.equal(await other.$eval('.wiz-row input[type=checkbox]', (e) => e.checked), true, '24 hours in Germany');
    await other.close();
    await pick('en-US');
    await next(page); await at(page, 2);
    await page.$eval('#wiz-device', (e) => { e.value = 'no spaces allowed'; e.dispatchEvent(new Event('input')); });
    await next(page);
    assert.match(await page.$eval('.wiz-err', (e) => e.textContent), /letters, numbers or dashes/);
    await page.$eval('#wiz-device', (e) => { e.value = 'STUDY'; e.dispatchEvent(new Event('input')); });
    await next(page); await at(page, 3);
    await next(page);
    assert.match(await page.$eval('.wiz-err', (e) => e.textContent), /what to call you/);
    await page.type('#wiz-name', 'Robin');
    assert.equal(await page.$eval('.wiz-person strong', (e) => e.textContent), 'Robin', 'the picture shows the name as it is typed');
    // A reload goes on here, with what was typed.
    await page.click('.wiz-nav .btn-ghost'); await at(page, 2); await next(page); await at(page, 3);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.wiz'); await at(page, 3);
    assert.equal(await page.$eval('#wiz-name', (e) => e.value), 'Robin');
    await next(page); await at(page, 4);
    await page.evaluate(() => [...document.querySelectorAll('.theme-card')].find((b) => /Light/.test(b.textContent)).click());
    await page.click('.swatch[aria-label="Violet"]');
    assert.deepEqual(await page.evaluate(() => [document.documentElement.dataset.theme, document.documentElement.dataset.accent]), ['light', 'violet']);
    await next(page); await at(page, 5);
    await page.waitForSelector('.wp-tile[aria-label="Porcelain"]');
    await page.click('.wp-tile[aria-label="Porcelain"]');
    await page.waitForSelector('.wp-tile.on[aria-label="Porcelain"]');
    await next(page); await at(page, 6);
    await page.evaluate(() => { const s = [...document.querySelectorAll('.wiz-row .select')].find((x) => x.getAttribute('aria-label') === 'Apps on the taskbar'); s.value = 'left'; s.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.waitForSelector('.mini-bar.left');
    await next(page); await at(page, 7);
    await page.evaluate(() => [...document.querySelectorAll('.wiz-nav button')].find((b) => /Skip/.test(b.textContent)).click()); await at(page, 8);
    assert.match(await page.$eval('.wiz-review', (e) => e.innerText), /STUDY[\s\S]*Robin[\s\S]*Light, Violet[\s\S]*Porcelain/);
    await page.type('[aria-label="PIN, 4 to 12 digits (optional)"]', '2468'); await page.type('[aria-label="Repeat the PIN"]', '2467');
    await next(page);
    assert.match(await page.$eval('.wiz-err', (e) => e.textContent), /do not match/);
    await page.$eval('[aria-label="Repeat the PIN"]', (e) => { e.value = '2468'; e.dispatchEvent(new Event('input')); });
    await next(page);
    await page.waitForSelector('.os-dock');
    await page.waitForFunction(() => document.getElementById('os-layer').hidden);
    assert.ok((await page.box('.os-dock-launcher')).left < 40, 'the taskbar is as chosen');
    const saved = await page.evaluate(() => ({ p: JSON.parse(localStorage.getItem('awx.os.profile')), raw: JSON.stringify({ ...localStorage }) }));
    assert.deepEqual([saved.p.deviceName, saved.p.displayName, saved.p.setupDone], ['STUDY', 'Robin', true]);
    assert.ok(!saved.raw.includes('2468'), 'the PIN itself is kept nowhere');
    // From now on the PIN is asked for.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.lock-pin');
    assert.equal(await page.evaluate(() => Boolean(window.__os.desktop)), false, 'no desktop behind the lock screen');
    await page.type('.lock-pin', '1111'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => /not right/.test(document.querySelector('.lock-msg').textContent));
    await page.type('.lock-pin', '2468'); await page.keyboard.press('Enter');
    await page.waitForSelector('.os-dock');
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('on a phone each step fits the screen, with its buttons in reach', async () => {
    const page = await open({ profile: null, wait: '.wiz', size: [390, 844] });
    for (let i = 1; i <= 8; i++) {
      await at(page, i);
      await sleep(80);
      const nav = await page.box('.wiz-nav');
      const wide = await page.evaluate(() => [...document.querySelectorAll('.wiz-main *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && !e.closest('.wiz-body [style*="overflow"]')).map((e) => e.className).slice(0, 4));
      assert.ok(nav.bottom <= 844 && nav.left >= 0, `step ${i}: the buttons are on the screen`);
      assert.deepEqual(wide, [], `step ${i}: nothing sticks out`);
      if (i === 3) await page.type('#wiz-name', 'Robin');
      if (i < 8) await next(page);
    }
    await page.close();
  });
});
