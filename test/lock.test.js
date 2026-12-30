'use strict';
/**
 * The PIN of AWprox OS (public/js/os/lock.js, kernel.js, profile.js): no way around it through recovery mode, setup, the startup console,
 * an open dialog or a second tab, while somebody who forgot it can still erase this browser's data. Needs Chrome or Edge.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { gotoApp } = require('./helpers');
const { osServer, chrome, sleep } = require('./os-helpers');

test('the PIN has no way around it', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const { srv, open } = await osServer(t);
  const setPin = (page) => page.evaluate(() => window.__os.profile.setPin('2468'));
  const give = async (page, pin) => { await page.waitForSelector('.lock-pin'); await page.focus('.lock-pin'); await page.type('.lock-pin', pin); await page.keyboard.press('Enter'); };
  const press = (page, scope, text) => page.evaluate((s, x) => [...document.querySelectorAll(`${s} button`)].find((b) => b.textContent.trim() === x).click(), scope, text);
  /** What a person at the keyboard can reach. */
  const reach = async (page, times = 14) => {
    const at = new Set();
    for (const back of [false, true]) {
      for (let i = 0; i < times; i++) {
        if (back) await page.keyboard.down('Shift');
        await page.keyboard.press('Tab');
        if (back) await page.keyboard.up('Shift');
        at.add(await page.evaluate(() => { const e = document.activeElement; return e === document.body ? 'body' : e.closest('.lock, .con, .modal, .menu, #os-desktop')?.className || e.id || e.className; }));
      }
    }
    return [...at].filter((x) => x !== 'body');
  };

  await t.test('recovery mode and running setup again ask for it', async () => {
    const page = await open();
    await setPin(page);
    await gotoApp(page, srv.base, '/os?recovery=1', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.boot-actions .btn-primary');
    await press(page, '.boot-actions', 'Open recovery mode');
    await page.waitForSelector('.lock-pin');
    assert.equal(await page.$('.recovery'), null, 'no tools and no backup yet');
    await give(page, '1111');
    await page.waitForFunction(() => /not right/.test(document.querySelector('.lock-msg').textContent));
    assert.equal(await page.$('.recovery'), null);
    await give(page, '2468');
    await page.waitForSelector('.recovery');
    assert.equal(await page.$('.lock'), null);
    await press(page, '.recovery', 'Run setup');
    await page.waitForSelector('.lock-pin');
    assert.equal(await page.$('.wiz'), null, 'setup can change the PIN, so it comes after it too');
    await give(page, '2468');
    await page.waitForSelector('.wiz');
    assert.equal(await page.$('.lock'), null);
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('a forgotten PIN: everything can still be erased, after a question, and the account is signed out', async () => {
    const page = await open();
    const me = () => page.evaluate(() => fetch('/api/auth/me').then((r) => r.json()).then((r) => r.user?.username || null));
    await page.evaluate(() => fetch('/api/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'locked_out', password: 'a long enough password' }) }));
    assert.equal(await me(), 'locked_out');
    await setPin(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.lock-pin');
    assert.equal(await page.$('.lock-forgot'), null, 'nothing about it before a wrong one');
    await give(page, '1111');
    await page.waitForSelector('.lock-forgot');
    await page.click('.lock-forgot');
    await page.waitForSelector('.boot-actions .btn-primary');
    await press(page, '.boot-actions', 'Open recovery mode');
    await page.waitForSelector('.lock-erase');
    await page.click('.lock-erase');
    await page.waitForSelector('.modal');
    await press(page, '.modal', 'Cancel');
    await page.waitForFunction(() => !document.querySelector('.modal'));
    assert.ok(await page.evaluate(() => { localStorage.setItem('awx.notes.mine', '1'); return JSON.parse(localStorage.getItem('awx.os.profile')).pin; }), 'nothing happened');
    // Without the server the account would stay signed in, with no PIN before it: then nothing is erased.
    const erase = async () => { await page.click('.lock-erase'); await page.waitForSelector('.modal .btn-danger'); await page.click('.modal .btn-danger'); };
    await page.setOfflineMode(true);
    await erase();
    await page.waitForFunction(() => /Nothing was erased/.test(document.querySelector('.lock-msg').textContent), { timeout: 20000 });
    await page.setOfflineMode(false);
    assert.ok(await page.evaluate(() => localStorage.getItem('awx.notes.mine') && JSON.parse(localStorage.getItem('awx.os.profile')).pin));
    await erase();
    await page.waitForSelector('.os-dock', { timeout: 20000 }); // the test's own profile, which it puts into every empty browser: it has no PIN
    assert.equal(await page.evaluate(() => localStorage.getItem('awx.notes.mine')), null);
    assert.equal(await me(), null, 'whoever erased it does not get the account');
    await page.close();
  });

  await t.test('nobody signs in with another account in front of the PIN: it could take the notes along', async () => {
    const page = await open({ profile: { mode: 'account' } });
    const button = () => page.evaluate(() => [...document.querySelectorAll('.lock-account button')].map((b) => b.textContent));
    await page.evaluate(() => { window.__os.lock(); });
    await page.waitForSelector('.lock-account .notice');
    assert.deepEqual(await button(), ['Sign in'], 'without a PIN it is offered');
    await page.click('.lock-open');
    await page.waitForFunction(() => document.getElementById('os-layer').hidden);
    await setPin(page);
    await page.evaluate(() => { window.__os.lock(); });
    await page.waitForSelector('.lock-account .notice');
    assert.deepEqual(await button(), []);
    await page.close();
  });

  await t.test('the tools of recovery mode do what they say, also those that ask first', async () => {
    const page = await open({ prefs: { 'appearance.theme': 'light', 'wallpaper.id': 'porcelain' } });
    await page.evaluate(() => { localStorage.setItem('awx.os.session', '{"windows":[]}'); window.__os.recovery(); });
    await page.waitForSelector('.recovery');
    await press(page, '.recovery', 'Clear session');
    await page.waitForFunction(() => /Saved windows cleared/.test(document.querySelector('.recovery-log').textContent));
    assert.equal(await page.evaluate(() => localStorage.getItem('awx.os.session')), null);
    await press(page, '.recovery', 'Reset settings');
    await page.waitForSelector('.modal');
    await press(page, '.modal', 'Reset settings');
    await page.waitForFunction(() => /Settings restored/.test(document.querySelector('.recovery-log').textContent));
    assert.notEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('awx.prefs.v1') || '{}')['appearance.theme']), 'light');
    assert.deepEqual(await page.$$eval('.recovery button', (l) => l.filter((b) => b.disabled).length), 0, 'and can be pressed again');
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('over the open console: the keyboard stays on the lock screen, and a command that ends meanwhile does not open the desktop', async () => {
    const page = await open();
    await setPin(page);
    await page.evaluate(() => { window.__os.console(); });
    await page.waitForSelector('.con .term-tag.server');
    await page.type('.term-input', 'net ping 3 && boot'); await page.keyboard.press('Enter');
    await page.evaluate(() => { window.__os.lock(); });
    await page.waitForSelector('.lock-pin');
    assert.deepEqual(await reach(page), ['lock']);
    await sleep(2500); // the command is through by now
    assert.ok(await page.$('.lock'), 'still locked');
    assert.equal(await page.evaluate(() => document.getElementById('os-desktop').inert), true);
    assert.deepEqual(await reach(page), ['lock']);
    await give(page, '2468');
    await page.waitForFunction(() => document.getElementById('os-layer').hidden);
    assert.equal(await page.evaluate(() => document.getElementById('os-desktop').inert), false);
    // A console that is still in use is there again afterwards.
    await page.evaluate(() => { window.__os.console(); });
    await page.waitForSelector('.con .term-tag.server');
    await page.evaluate(() => { window.__os.lock(); });
    await give(page, '2468');
    await page.waitForFunction(() => !document.querySelector('.lock'));
    await page.type('.term-input', 'whoami');
    assert.equal(await page.$eval('.term-input', (e) => e.value), 'whoami');
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('a dialog that was open does not stay above the lock screen', async () => {
    const page = await open();
    await setPin(page);
    await page.evaluate(() => { import('/js/core/ui.js').then((m) => m.confirmDialog({ title: 'Delete "Diary"?', confirmText: 'Delete' })); });
    await page.waitForSelector('.modal');
    await page.evaluate(() => { window.__os.lock(); });
    await page.waitForSelector('.lock-pin');
    await sleep(200);
    assert.equal(await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2).closest('.modal-backdrop, .lock')?.className), 'lock');
    assert.deepEqual(await reach(page), ['lock']);
    await page.close();
  });

  await t.test('a second tab keeps the PIN that the first one set, and asks for it', async () => {
    const one = await open();
    const two = await one.browserContext().newPage();
    two.setDefaultTimeout(15000);
    await gotoApp(two, srv.base, '/os', { waitUntil: 'domcontentloaded' });
    await two.waitForSelector('.os-dock');
    await setPin(one);
    const stored = (page, what) => page.waitForFunction((k) => { const p = JSON.parse(localStorage.getItem('awx.os.profile')); return k === 'pin' ? p.pin : p.deviceName === k; }, {}, what); // Chrome tells the other tab's process a moment later
    await stored(two, 'pin');
    await two.evaluate(() => window.__os.profile.patch({ deviceName: 'RENAMED' }));
    await stored(one, 'RENAMED');
    const saved = await one.evaluate(() => JSON.parse(localStorage.getItem('awx.os.profile')));
    assert.deepEqual([saved.deviceName, Boolean(saved.pin)], ['RENAMED', true]);
    await one.waitForFunction(() => window.__os.profile.data.deviceName === 'RENAMED'); // and the first one knows the new name
    await two.evaluate(() => { window.__os.lock(); });
    await two.waitForSelector('.lock');
    assert.ok(await two.$('.lock-pin'));
    await one.browserContext().close();
  });
});
