'use strict';
/** What visitors see: the home screen message card, live effects, stopping them, and the panic key. Needs Chrome or Edge. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, chrome, sleep } = require('./staff-ui-helpers');
const { gotoApp } = require('./helpers');

const fxState = (page) => page.evaluate(() => ({ stage: Boolean(document.querySelector('.awx-fx-stage')), pill: document.querySelector('.awx-fx-pill')?.innerText.replace(/\s+/g, ' ') || '', filter: document.body.style.filter, anims: document.body.getAnimations().length, canvas: document.querySelectorAll('.awx-fx-stage canvas').length }));
const until = async (page, fn, arg) => page.waitForFunction(fn, { timeout: 6000, polling: 40 }, arg);
const chord = async (page) => { for (const k of ['Alt', 'Shift']) await page.keyboard.down(k); await page.keyboard.press('KeyX'); for (const k of ['Shift', 'Alt']) await page.keyboard.up(k); };

test('staff features for visitors', { skip: chrome ? false : 'no Chrome found', timeout: 200000 }, async (t) => {
  const { people, make, open, onLine, browser, srv } = await setup(t);
  await make('olive', 'owner');
  await make('mira');
  const fire = (body) => people.olive.c.post('/api/admin/effects', body);
  const stop = () => people.olive.c.del('/api/admin/effects');

  await t.test('the message card is on the desktop, new tab and home pages, and a click shows another', async () => {
    for (const [path, sel] of [['/os', '.os-desktop .sm-card.float'], ['/awprox', '.pb-newtab .sm-card'], ['/home', '.hm-hero .sm-card']]) {
      const page = await open('mira', path);
      await page.waitForSelector(`${sel}:not([hidden]) .sm-text`, { timeout: 8000 });
      await page.waitForFunction(() => !document.querySelector('.hm-boot'), { timeout: 6000 }); // /home plays a short intro first
      const first = await page.$eval(`${sel} .sm-text`, (e) => e.textContent);
      await page.click(`${sel} .sm-main`);
      await page.waitForFunction((s, f) => document.querySelector(`${s} .sm-text`)?.textContent !== f, { timeout: 5000 }, sel, first);
      assert.deepEqual(page.problems, [], path);
      await page.close();
    }
  });

  await t.test('the card is not on the XDS landing page, which stays a plain school site', async () => {
    const page = await open(null, '/');
    await sleep(700);
    assert.equal(await page.$('.sm-card'), null);
    assert.equal(await page.evaluate(() => performance.getEntriesByType('resource').some((r) => r.name.includes('socket.io') || r.name.includes('/fx/'))), false, 'no live connection either');
    await page.close();
  });

  await t.test('a new staff post appears live, and Settings can hide the card', async () => {
    const page = await open('mira', '/os');
    await page.waitForSelector('.sm-card:not([hidden]) .sm-text');
    await onLine(page);
    await people.olive.c.post('/api/admin/messages', { text: 'Fresh from the owner' });
    await until(page, () => document.querySelector('.sm-card .sm-text')?.textContent === 'Fresh from the owner');
    assert.equal(await page.$eval('.sm-card .sm-role', (e) => e.textContent), 'Owner');
    await page.evaluate(async () => (await import('/js/core/prefs.js')).prefs.set('events.messages', false));
    assert.equal(await page.$eval('.sm-card', (e) => e.hidden), true);
    await page.close();
  });

  await t.test('effects show, end, and a viewer can stop them', async () => {
    const page = await open('mira', '/os');
    await onLine(page);
    for (const [type, extra] of [['disto', {}], ['quake', {}], ['confetti', {}], ['noir', {}], ['dvd', {}], ['spotlight', {}], ['shout', { text: 'hello' }], ['emoji', { text: '🦆' }]]) {
      await fire({ type, seconds: 10, ...extra });
      await until(page, () => Boolean(document.querySelector('.awx-fx-stage')) && Boolean(document.querySelector('.awx-fx-pill')));
      assert.match((await fxState(page)).pill, /Owner olive used/, type);
      await stop();
      await until(page, () => !document.querySelector('.awx-fx-stage') && !document.querySelector('.awx-fx-pill'));
      const after = await fxState(page);
      assert.deepEqual([after.filter, after.anims], ['', 0], `${type} left nothing behind`);
    }
    await fire({ type: 'noir', seconds: 10 });
    await until(page, () => document.body.style.filter !== '');
    await page.click('.awx-fx-pill button[title="Stop this for me"]');
    assert.equal((await fxState(page)).filter, '', 'Stop works for this viewer');
    await stop();
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('the panic key clears a running effect at once, and Epilepsy mode keeps events off', async () => {
    const page = await open('mira', '/os', { prefs: { 'panic.config': { on: true, combo: 'Alt+Shift+KeyX', action: 'hide', url: '', silence: true } } });
    await onLine(page);
    await fire({ type: 'disco', seconds: 15 });
    await until(page, () => document.body.style.filter !== '');
    await chord(page);
    await until(page, () => Boolean(document.getElementById('awx-panic')));
    const hidden = await fxState(page);
    assert.deepEqual([hidden.filter, hidden.pill, hidden.canvas], ['', '', 0], 'nothing shows or runs behind the panic screen');
    await chord(page);
    await until(page, () => !document.getElementById('awx-panic') && document.body.style.filter !== '');
    await page.evaluate(() => [...document.querySelectorAll('.awx-fx-pill button')].find((b) => b.textContent === 'Epilepsy mode').click());
    assert.equal(await page.evaluate(async () => (await import('/js/core/prefs.js')).prefs.get('events.epilepsy')), true);
    await until(page, () => document.body.style.filter === '' && !document.querySelector('.awx-fx-pill'));
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('reduce-motion')), true, 'the rest of the site calms down too');
    await stop();
    await fire({ type: 'confetti', seconds: 5 });
    await sleep(500);
    assert.deepEqual([(await fxState(page)).stage, (await fxState(page)).pill], [false, ''], 'Epilepsy mode stays on');
    await stop();
    await page.close();
  });

  await t.test('devices set to reduce motion still get every effect, fully animated', async () => {
    await make('nora'); // a fresh account: Epilepsy mode, which follows an account, is on for mira now
    const page = await open('nora', '/os', { reduced: true });
    await onLine(page);
    await fire({ type: 'quake', seconds: 8 });
    await until(page, () => Boolean(document.querySelector('.awx-fx-stage')) && document.getAnimations().length > 0);
    assert.doesNotMatch((await fxState(page)).pill, /animation off|Show anyway/);
    await stop();
    await page.waitForFunction(() => !document.querySelector('.awx-fx-pill'), { timeout: 4000 });
    await fire({ type: 'shout', text: 'Words arrive', seconds: 6 });
    await until(page, () => document.querySelector('.awx-fx-shout-text')?.textContent === 'Words arrive');
    assert.equal(await page.$eval('.awx-fx-shout-text', (e) => getComputedStyle(e).animationName), 'awx-fx-shout', 'and they wobble');
    await stop();
    await page.close();
  });

  await t.test('Epilepsy mode is on the first step of the OS setup, and it blocks every event', async () => {
    await make('ezra');
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    await page.setCookie(...[...people.ezra.c.jar].map(([name, value]) => ({ name, value, url: srv.base })));
    await page.evaluateOnNewDocument(() => localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'Ezra', avatarColor: 3, mode: 'account', setupDone: false, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0 })));
    await gotoApp(page, srv.base, '/os', { waitUntil: 'networkidle2' });
    await page.waitForSelector('input[aria-label="Epilepsy mode"]', { timeout: 15000 });
    await page.click('input[aria-label="Epilepsy mode"]');
    assert.equal(await page.evaluate(async () => (await import('/js/core/prefs.js')).prefs.get('events.epilepsy')), true);
    await onLine(page);
    await fire({ type: 'disto', seconds: 6 });
    await sleep(700);
    assert.deepEqual([(await fxState(page)).stage, (await fxState(page)).pill], [false, '']);
    await stop();
    await ctx.close();
  });

  await t.test('Epilepsy mode is in Settings, and an old Turn off becomes Epilepsy mode', async () => {
    await make('lia');
    const page = await open('lia', '/os', { prefs: { 'events.enabled': false } });
    assert.equal(await page.evaluate(async () => (await import('/js/core/prefs.js')).prefs.get('events.epilepsy')), true, 'nobody who opted out gets events back without choosing to');
    await page.waitForFunction(() => window.__os?.desktop, { timeout: 20000 });
    await page.evaluate(() => window.__os.desktop.launch('settings', { category: 'events' }));
    await page.waitForSelector('input[aria-label="Epilepsy mode"]', { timeout: 10000 });
    assert.equal(await page.$eval('input[aria-label="Epilepsy mode"]', (e) => e.checked), true);
    await page.click('input[aria-label="Epilepsy mode"]');
    assert.equal(await page.evaluate(async () => (await import('/js/core/prefs.js')).prefs.get('events.epilepsy')), false);
    await onLine(page);
    await fire({ type: 'confetti', seconds: 6 });
    await until(page, () => Boolean(document.querySelector('.awx-fx-stage')));
    await stop();
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('a holiday event shows its greeting, particles and glow, then leaves nothing behind', async () => {
    await make('hana');
    const page = await open('hana', '/os');
    await onLine(page);
    await fire({ type: 'valentine', seconds: 10 }); // the owner can run holiday events all year
    await until(page, () => /Happy Valentine's Day/.test(document.querySelector('.awx-fx-greet')?.textContent || '') && Boolean(document.querySelector('.awx-fx-glow')));
    await sleep(600);
    const ink = await page.evaluate(() => { const cv = document.querySelector('.awx-fx-stage canvas'); const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let n = 0; for (let i = 3; i < d.length; i += 64) if (d[i]) n++; return n; });
    assert.ok(ink > 0, 'hearts are drawn');
    await stop();
    await until(page, () => !document.querySelector('.awx-fx-stage') && !document.querySelector('.awx-fx-pill'));
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('a viewer whose network blocks WebSockets still gets effects', async () => {
    await make('wes'); // a fresh account: an earlier test turned events off for mira on every device
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    const problems = [];
    page.on('pageerror', (e) => problems.push(e.message));
    await page.setCookie(...[...people.wes.c.jar].map(([name, value]) => ({ name, value, url: srv.base })));
    await page.evaluateOnNewDocument(() => {
      // What a filtering school or office network does: the WebSocket is refused.
      window.WebSocket = class { constructor() { setTimeout(() => { this.onerror?.(new Event('error')); this.onclose?.({ code: 1006, reason: '' }); }, 5); } close() {} send() {} };
    });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
    await gotoApp(page, srv.base, `/home`, { waitUntil: 'networkidle2' });
    await onLine(page);
    assert.equal(await page.evaluate(async () => (await (await import('/js/core/live.js')).startLive()).io.engine.transport.name), 'polling');
    await fire({ type: 'confetti', seconds: 6 });
    await until(page, () => Boolean(document.querySelector('.awx-fx-stage')));
    await stop();
    assert.deepEqual(problems, []);
    await ctx.close();
  });
});
