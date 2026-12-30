'use strict';
/** Panic key: shortcut rules, hide and restore, the neutral tab title, media, and the backup key's Chromebook screen. Needs Chrome or Edge. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startTestServer } = require('./helpers');
const { chrome, sleep, COMBO, BACKUP, chord, state, panic, opener } = require('./panic-helpers');

test('panic key', { skip: chrome ? false : 'no Chrome found', timeout: 150000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const open = opener(browser, srv.base);

  await t.test('shortcut rules: it needs Ctrl, Alt or Meta, or an F key', async () => {
    const page = await open('/home');
    const r = await page.evaluate(async () => { const m = await import('/js/core/panic.js'); return { bare: m.validCombo('KeyX'), shift: m.validCombo('Shift+KeyX'), alt: m.validCombo('Alt+KeyX'), f9: m.validCombo('F9'), junk: m.validCombo('Alt+Key X!'), dup: m.validCombo('Alt+Alt+KeyX'), url1: m.validLeaveUrl('https://example.com/a'), url2: m.validLeaveUrl('javascript:alert(1)'), url3: m.validLeaveUrl('about:blank') }; });
    assert.deepEqual(r, { bare: false, shift: false, alt: true, f9: true, junk: false, dup: false, url1: true, url2: false, url3: true });
    await page.close();
  });

  await t.test('a browser that names no proper language (Chrome on a Linux without one) starts AWprox all the same', async () => {
    const page = await (await browser.createBrowserContext()).newPage();
    await page.evaluateOnNewDocument(() => { Object.defineProperty(Navigator.prototype, 'language', { get: () => 'en-US@posix' }); });
    await page.goto(`${srv.base}/home`);
    const [keyboard, time] = await page.evaluate(async () => [(await import('/js/core/cros-screen.js')).says.keyboard(), (await import('/js/core/theme.js')).formatTime(new Date(2026, 0, 1, 15, 42))]);
    assert.deepEqual([keyboard, time.replace(/\s/g, ' ')], ['en-US@posix', '3:42 PM']);
    await page.close();
  });

  await t.test('it is off by default', async () => {
    const page = await open('/home');
    const before = await state(page);
    await chord(page, COMBO);
    await chord(page, BACKUP);
    await sleep(200);
    assert.deepEqual(await state(page), before);
    await page.close();
  });

  await t.test('hide covers the page, swaps title and icon, and the same key brings it back', async () => {
    const page = await open('/home', panic());
    const before = await state(page);
    await chord(page, COMBO);
    await sleep(250);
    const hidden = await state(page);
    assert.deepEqual([hidden.cover, hidden.inert, hidden.title], [true, true, 'New Tab']);
    assert.notEqual(hidden.icon, before.icon, 'the real icon is gone');
    assert.match(hidden.icon, /^data:image\/svg\+xml/);
    await chord(page, COMBO);
    await sleep(300);
    assert.deepEqual(await state(page), before, 'everything is restored');
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('with a tab cloak on, hiding shows the cloak instead of a blank tab', async () => {
    const page = await open('/home', { ...panic(), 'cloak.config': { on: true, title: 'Homework', icon: 'notes', href: '' } });
    await chord(page, COMBO);
    await sleep(250);
    assert.equal((await state(page)).title, 'Homework');
    await chord(page, COMBO);
    await page.close();
  });

  await t.test('media is paused while hidden and resumed after', async () => {
    const page = await open('/home', panic());
    await page.evaluate(() => { const v = document.createElement('video'); window.__calls = []; Object.defineProperty(v, 'paused', { get: () => false }); v.pause = () => window.__calls.push('pause'); v.play = () => { window.__calls.push('play'); return Promise.resolve(); }; document.body.append(v); });
    await chord(page, COMBO);
    await sleep(200);
    await chord(page, COMBO);
    await sleep(200);
    assert.deepEqual(await page.evaluate(() => window.__calls), ['pause', 'play']);
    await page.close();
  });

  await t.test('the backup key shows a Chromebook-style desktop in full screen, and the same key brings the page back', async () => {
    const page = await open('/home', panic({ on: false, backup: true }));
    const before = await state(page);
    await chord(page, BACKUP);
    await sleep(300);
    const shown = await page.evaluate(() => {
      const c = document.querySelector('#awx-panic .cros');
      return c && { full: document.fullscreenElement?.id || null, apps: c.querySelectorAll('.cros-shelf .cros-app').length, time: c.querySelector('.cros-time').textContent, date: c.querySelector('.cros-date').textContent, closed: c.querySelector('.cros-bubble[data-panel=launcher]').hidden };
    });
    assert.ok(shown, 'the desktop is up');
    assert.equal(shown.full, 'awx-panic', 'full screen, so no browser bars show');
    assert.ok(shown.apps >= 5, 'apps on the shelf');
    assert.match(shown.time, /^\d{1,2}:\d{2}$/);
    assert.ok(shown.date, 'the date shows');
    assert.equal(shown.closed, true, 'the launcher starts closed');
    assert.equal((await state(page)).title, 'New Tab');
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]); // headless Chromium defaults to light
    const look = await page.evaluate(() => {
      const q = (s) => document.querySelector(`#awx-panic ${s}`);
      const box = (s) => { const r = q(s).getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; };
      const cs = (s, p) => getComputedStyle(q(s))[p];
      const run = getComputedStyle(q('.cros-shelf .cros-app.run'), '::after');
      return { shelf: box('.cros-shelf')[1], shelfBg: cs('.cros-shelf', 'backgroundColor'), launcher: box('.cros-launcher'),
        app: box('.cros-shelf .cros-app'), ico: box('.cros-shelf .cros-ico'), run: [run.width, run.height],
        date: [box('.cros-date')[1], cs('.cros-date', 'borderRadius')], sys: [box('.cros-sys')[1], cs('.cros-sys', 'borderRadius')],
        order: [...q('.cros-sys').children].filter((e) => !e.hidden).map((e) => e.tagName.toLowerCase()), text: cs('.cros-time', 'color'), bars: cs('.cros-grid', 'scrollbarColor') };
    });
    assert.deepEqual(look, { shelf: 48, shelfBg: 'rgba(46, 49, 55, 0.9)', launcher: [36, 36], app: [48, 48], ico: [36, 36],
      run: ['6px', '2px'], date: [32, '16px 4px 4px 16px'], sys: [32, '4px 16px 16px 4px'], order: ['span', 'svg', 'svg'],
      text: 'rgb(227, 227, 227)', bars: 'rgba(116, 119, 117, 0.6) rgba(0, 0, 0, 0)' });
    assert.deepEqual(await page.$eval('#awx-panic .cros-shelf .cros-app', (b) => [b.getAttribute('aria-label'), b.querySelector('img')?.src.startsWith('data:image/svg+xml')]), ['Chromium', true]);
    const notices = fs.readFileSync(path.join(__dirname, '..', 'THIRD_PARTY_NOTICES.md'), 'utf8');
    assert.match(notices, /The Chromium Authors/);
    assert.match(notices, /Redistribution and use in source and binary forms/);
    const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'core', 'cros-screen.js'), 'utf8');
    assert.ok(source.includes('IN NO EVENT SHALL THE COPYRIGHT'), 'the licence travels with the logo, in the file browsers download');
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
    assert.deepEqual(await page.evaluate(() => { const q = (s) => getComputedStyle(document.querySelector(`#awx-panic ${s}`)); return [q('.cros-shelf').backgroundColor, q('.cros-time').color, q('.cros-grid').scrollbarColor]; }),
      ['rgba(226, 234, 246, 0.9)', 'rgb(31, 31, 31)', 'rgba(142, 145, 143, 0.6) rgba(0, 0, 0, 0)'], 'the light theme repaints');
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await page.click('#awx-panic .cros-launcher');
    assert.equal(await page.$eval('#awx-panic .cros-bubble[data-panel=launcher]', (e) => e.hidden), false, 'the launcher opens');
    await chord(page, BACKUP);
    await sleep(300);
    assert.deepEqual(await state(page), before, 'everything is restored');
    assert.equal(await page.evaluate(() => document.fullscreenElement), null, 'full screen ends');
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test("the launcher looks and searches like ChromeOS's", async () => {
    const page = await open('/home', panic({ on: false, backup: true }));
    const before = await state(page);
    await chord(page, BACKUP);
    await sleep(300);
    await page.click('#awx-panic .cros-launcher');
    const l = await page.$eval('#awx-panic [data-panel=launcher]', (b) => { const r = b.getBoundingClientRect(); return { w: Math.round(r.width), left: Math.round(r.left), bottom: Math.round(innerHeight - r.bottom), ph: b.querySelector('.cros-search').placeholder, focused: document.activeElement === b.querySelector('.cros-search') }; });
    assert.deepEqual([l.w, l.left, l.bottom, l.focused], [640, 8, 56, true]); // 1280 px wide screen: 640; 8 px above the 48 px shelf
    assert.match(l.ph, /^Search your (shortcuts|tabs|settings|images), files, apps, and more\.\.\.$/);
    await page.type('#awx-panic .cros-search', 'cal');
    assert.deepEqual(await page.$$eval('#awx-panic .cros-grid .cros-app:not([hidden]) .cros-name', (n) => n.map((e) => e.textContent)), ['Calculator']);
    await page.keyboard.press('Escape');
    assert.equal(await page.$eval('#awx-panic [data-panel=launcher]', (e) => e.hidden), true, 'Escape closes it');
    await page.click('#awx-panic .cros-launcher');
    await page.$eval('#awx-panic .cros-search', (i) => { i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(await page.$$eval('#awx-panic .cros-grid .cros-app[hidden]', (n) => n.length), 0, 'empty search shows every app');
    await page.click('#awx-panic .cros-grid .cros-app[aria-label=Files]');
    assert.equal(await page.$eval('#awx-panic [data-panel=launcher]', (e) => e.hidden), true, 'starting an app closes the launcher');
    await page.click('#awx-panic .cros-launcher');
    await chord(page, BACKUP);
    await sleep(300);
    assert.deepEqual(await state(page), before, 'the backup key works while typing in the search box');
    await page.close();

    const small = await open('/home', panic({ on: false, backup: true }));
    await small.setViewport({ width: 1100, height: 700 });
    await chord(small, BACKUP);
    await sleep(300);
    await small.click('#awx-panic .cros-launcher');
    const s = await small.$eval('#awx-panic [data-panel=launcher]', (b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width), r.top >= 0]; });
    assert.deepEqual(s, [544, true], 'a 1100 px screen: narrower, and fully on screen');
    assert.deepEqual(small.problems, []);
    await small.close();

    const narrow = await open('/home', panic({ on: false, backup: true }));
    await narrow.setViewport({ width: 390, height: 844 });
    await chord(narrow, BACKUP);
    await sleep(300);
    await narrow.click('#awx-panic .cros-launcher');
    assert.deepEqual(await narrow.$$eval('#awx-panic [data-panel=launcher], #awx-panic .cros-grid', (e) => e.map((x) => x.scrollWidth <= x.clientWidth)), [true, true], 'a phone-width window: the grid does not overflow sideways');
    assert.deepEqual(narrow.problems, []);
    await narrow.close();
  });

  await t.test('the clock opens Quick Settings', async () => {
    const page = await open('/home', panic({ on: false, backup: true }));
    await chord(page, BACKUP);
    await sleep(300);
    await page.click('#awx-panic .cros-launcher');
    await page.type('#awx-panic .cros-search', 'cal');
    await page.click('#awx-panic .cros-sys');
    const qs = await page.evaluate(() => {
      const p = document.querySelector('#awx-panic [data-panel=qs]'), r = p.getBoundingClientRect();
      return { open: !p.hidden, launcher: document.querySelector('#awx-panic [data-panel=launcher]').hidden,
        pill: getComputedStyle(document.querySelector('#awx-panic .cros-sys')).backgroundColor, w: Math.round(r.width),
        right: Math.round(innerWidth - r.right), bottom: Math.round(innerHeight - r.bottom),
        tiles: [...p.querySelectorAll('.cros-tile-label')].map((e) => e.textContent),
        sliders: [...p.querySelectorAll('.cros-slider')].map((e) => e.getAttribute('aria-label')),
        buttons: [...p.querySelectorAll('button[aria-label=Power], button[aria-label=Settings]')].length };
    });
    assert.deepEqual(qs, { open: true, launcher: true, pill: 'rgb(168, 199, 250)', w: 400, right: 8, bottom: 56,
      tiles: ['Wi-Fi', 'Screen capture', 'Do Not Disturb', 'Bluetooth', 'Cast screen', 'Focus', 'Keyboard'],
      sliders: ['Volume', 'Brightness'], buttons: 2 });
    assert.match(await page.$eval('#awx-panic .cros-battery', (e) => e.textContent), /^(Battery full|\d+%)/, 'the footer shows the battery');
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    const foot = await page.evaluate(() => {
      const p = document.querySelector('#awx-panic [data-panel=qs]'), r = (s) => p.querySelector(s).getBoundingClientRect(), css = (s) => getComputedStyle(p.querySelector(s));
      const rows = [...p.querySelectorAll('.cros-slidewrap')].map((w) => { const b = w.querySelector('.cros-slidebar').getBoundingClientRect(), f = w.querySelector('.cros-fill').getBoundingClientRect(), t = w.querySelector('.cros-track').getBoundingClientRect();
        return { fill: [Math.round(f.width / b.width * 100), Math.round(f.height)], track: Math.round(t.height), extras: [w.querySelectorAll('button').length, w.querySelectorAll('.icon').length] }; });
      return { power: [Math.round(r('button[aria-label=Power]').height), css('button[aria-label=Power]').backgroundColor === getComputedStyle(p.querySelector('.cros-tile[aria-pressed=false]')).backgroundColor, p.querySelectorAll('button[aria-label=Power] .icon').length],
        order: r('button[aria-label=Power]').right < r('.cros-battery').left && r('.cros-battery').right <= r('button[aria-label=Settings]').left,
        battery: [css('.cros-battery').fontSize, p.querySelectorAll('.cros-battery svg').length, css('.cros-battery').color],
        rows, focusTile: [...p.querySelectorAll('.cros-tile')].filter((t) => t.textContent.startsWith('Focus')).map((t) => [t.classList.contains('wide'), t.querySelector('.cros-tile-sub')?.textContent ?? null, t.querySelectorAll('.icon').length]) };
    });
    assert.deepEqual(foot, { power: [32, true, 2], order: true, battery: ['13px', 0, 'rgb(196, 199, 197)'], rows: [{ fill: [60, 32], track: 4, extras: [2, 3] }, { fill: [80, 32], track: 4, extras: [2, 3] }], focusTile: [[true, '', 2]] });
    const fillOf = () => page.$eval('#awx-panic [aria-label=Volume]', (i) => Math.round(i.parentElement.querySelector('.cros-fill').getBoundingClientRect().width));
    const w60 = await fillOf();
    await page.focus('#awx-panic [aria-label=Volume]');
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.$eval('#awx-panic [aria-label=Volume]', (i) => i.value), '61');
    assert.ok(await fillOf() > w60, 'arrow keys move the fill');
    const box = await (await page.$('#awx-panic [aria-label=Volume]')).boundingBox();
    await page.mouse.click(box.x + box.width * 0.9, box.y + 16);
    assert.ok(await fillOf() > w60 * 1.4, 'a click on the bar moves the fill');
    const dnd = () => page.$$eval('#awx-panic [data-panel=qs] .cros-tile', (b) => b.find((x) => x.textContent.includes('Do Not Disturb')).getAttribute('aria-pressed'));
    assert.equal(await dnd(), 'false');
    await page.evaluate(() => [...document.querySelectorAll('#awx-panic [data-panel=qs] .cros-tile')].find((x) => x.textContent.includes('Do Not Disturb')).click());
    assert.equal(await dnd(), 'true', 'a tile toggles');
    const isOpen = () => page.$eval('#awx-panic [data-panel=qs]', (e) => !e.hidden);
    assert.equal(await isOpen(), true, 'a click inside the panel keeps it open');
    await page.click('#awx-panic .cros-sys');
    assert.equal(await isOpen(), false, 'the pill closes its own panel');
    await page.click('#awx-panic .cros-launcher');
    assert.deepEqual(await page.$eval('#awx-panic .cros-search', (i) => [i.value, i.closest('.cros').querySelectorAll('.cros-grid .cros-app[hidden]').length]), ['', 0], 'closing the launcher clears its search');
    await page.click('#awx-panic .cros-sys');
    assert.equal(await page.$eval('#awx-panic [data-panel=launcher]', (e) => e.hidden), true, 'one panel at a time');
    await page.mouse.click(600, 300);
    assert.deepEqual(await page.evaluate(() => [!document.querySelector('#awx-panic [data-panel=qs]').hidden, document.querySelector('#awx-panic .cros-sys').classList.contains('on')]), [false, false], 'the wallpaper closes it');
    await page.click('#awx-panic .cros-sys');
    assert.equal(await isOpen(), true);
    await page.keyboard.press('Escape');
    assert.equal(await isOpen(), false, 'Escape closes it');
    const labels = await page.evaluate(async () => { const { batteryLabel: b } = await import('/js/core/cros-screen.js');
      return [b(), b({ level: 1, charging: true }), b({ level: 0.42, charging: false, dischargingTime: 11100 }),
        b({ level: 0.5, charging: true, chargingTime: 1800 }), b({ level: 0.5, charging: false, dischargingTime: Infinity })]; });
    assert.deepEqual(labels, ['Battery full', 'Battery full', '42% - 3:05 left', '50% - 0:30 until full', '50%']);
    assert.deepEqual(page.problems, []);
    await page.close();

    const small = await open('/home', panic({ on: false, backup: true }));
    await small.setViewport({ width: 1100, height: 700 });
    await chord(small, BACKUP);
    await sleep(300);
    await small.click('#awx-panic .cros-sys');
    assert.equal(await small.$eval('#awx-panic [data-panel=qs]', (b) => b.getBoundingClientRect().top >= 0), true, 'fully on a 1100x700 screen');
    assert.deepEqual(small.problems, []);
    await small.close();
  });

  await t.test('the date opens the calendar', async () => {
    const page = await open('/home', panic({ on: false, backup: true }));
    // Freeze the clock at Sat 19 Dec 2026 15:42 for every document from here on, then reload (the opener has already navigated).
    await page.evaluateOnNewDocument(() => { const T = new Date(2026, 11, 19, 15, 42).getTime(); const D = Date; globalThis.Date = class extends D { constructor(...a) { super(...(a.length ? a : [T])); } static now() { return T; } }; });
    await page.reload({ waitUntil: 'networkidle2' });
    await chord(page, BACKUP);
    await sleep(300);
    await page.click('#awx-panic .cros-sys');
    await page.click('#awx-panic .cros-date');
    const cal = () => page.evaluate(() => { const p = document.querySelector('#awx-panic [data-panel=cal]');
      return { open: !p.hidden, qs: document.querySelector('#awx-panic [data-panel=qs]').hidden,
        title: p.querySelector('.cros-cal-title').textContent, days: p.querySelectorAll('.cros-days .day').length,
        lead: p.querySelectorAll('.cros-days .blank').length, today: p.querySelector('.cros-days .today')?.textContent || null }; });
    assert.deepEqual(await cal(), { open: true, qs: true, title: 'December 2026', days: 31, lead: 2, today: '19' });
    assert.equal(await page.$eval('#awx-panic .cros-days .today', (e) => e.getAttribute('aria-current')), 'date', "today's cell says so to screen readers");
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#awx-panic [data-panel=cal] .cros-week span')].map((s) => s.textContent)), ['S', 'M', 'T', 'W', 'T', 'F', 'S']);
    assert.deepEqual(await page.evaluate(() => { const d = document.querySelector('#awx-panic .cros-date'), r = document.querySelector('#awx-panic [data-panel=cal]').getBoundingClientRect();
      return [d.textContent, d.classList.contains('on'), Math.round(r.width), Math.round(innerWidth - r.right), Math.round(innerHeight - r.bottom)]; }), ['Dec 19', true, 400, 8, 56]);
    const col = () => page.$eval('#awx-panic .cros-days .today', (e) => { const s = getComputedStyle(e); return [s.backgroundColor, s.color]; });
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    assert.deepEqual(await col(), ['rgb(168, 199, 250)', 'rgb(4, 30, 73)'], 'dark: the accent circle');
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
    assert.deepEqual(await col(), ['rgb(11, 87, 208)', 'rgb(255, 255, 255)'], 'light: the blue circle');
    await page.click('#awx-panic [aria-label="Next month"]');
    assert.deepEqual(await cal(), { open: true, qs: true, title: 'January 2027', days: 31, lead: 5, today: null }, 'Next from December crosses the year end');
    await page.click('#awx-panic [aria-label="Previous month"]');
    assert.equal((await cal()).title, 'December 2026', 'Previous from January crosses it back');
    await page.click('#awx-panic [aria-label="Next month"]');
    await page.click('#awx-panic .cros-today');
    assert.equal((await cal()).title, 'December 2026');
    assert.equal((await cal()).open, true, 'clicks inside the calendar keep it open');
    for (let i = 0; i < 14; i++) await page.click('#awx-panic [aria-label="Next month"]');
    assert.deepEqual(await cal(), { open: true, qs: true, title: 'February 2028', days: 29, lead: 2, today: null }, 'a leap February');
    await page.click('#awx-panic .cros-date');
    assert.equal((await cal()).open, false, 'the date closes its own panel');
    assert.equal(await page.$eval('#awx-panic .cros-date', (e) => e.classList.contains('on')), false);
    await page.click('#awx-panic .cros-date');
    assert.equal((await cal()).title, 'December 2026', 'it opens on the current month again');
    assert.deepEqual(page.problems, []);
    await page.close();

    const small = await open('/home', panic({ on: false, backup: true }));
    await small.setViewport({ width: 1100, height: 700 });
    await chord(small, BACKUP);
    await sleep(300);
    await small.click('#awx-panic .cros-date');
    assert.deepEqual(await small.$eval('#awx-panic [data-panel=cal]', (b) => { const r = b.getBoundingClientRect(); return [Math.round(r.width), r.top >= 0]; }), [400, true], 'still 400 px on a 1100x700 screen');
    assert.deepEqual(small.problems, []);
    await small.close();

    const short = await open('/home', panic({ on: false, backup: true }));
    await short.setViewport({ width: 1280, height: 360 });
    await chord(short, BACKUP);
    await sleep(300);
    await short.click('#awx-panic .cros-date');
    assert.equal(await short.$eval('#awx-panic [data-panel=cal]', (b) => b.getBoundingClientRect().top >= 0), true, 'fully on a 1280x360 screen');
    assert.deepEqual(short.problems, []);
    await short.close();
  });

  await t.test('keys on the backup screen stay on it', async () => {
    const page = await open('/home', panic({ on: false, backup: true }));
    const before = await state(page);
    await chord(page, BACKUP);
    await sleep(300);
    // What the hidden page would hear: a bubbling listener, and a capture one that swallows Escape like a modal does (ui.js).
    await page.evaluate(() => { window.__heard = { bubble: 0, modal: 0 }; document.addEventListener('keydown', () => window.__heard.bubble++); document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { window.__heard.modal++; e.stopPropagation(); } }, true); });
    const isOpen = (s) => page.$eval(`#awx-panic [data-panel=${s}]`, (e) => !e.hidden);
    await page.keyboard.press('Digit1');
    await page.click('#awx-panic .cros-launcher');
    await page.keyboard.type('asd1');
    assert.deepEqual(await page.$eval('#awx-panic .cros-search', (i) => [i.value, i.closest('.cros').querySelectorAll('.cros-grid .cros-app:not([hidden])').length]), ['asd1', 0], 'typing still filters');
    await page.keyboard.press('Escape');
    assert.equal(await isOpen('launcher'), false, 'Escape closes the launcher');
    await page.click('#awx-panic .cros-sys');
    await page.click('#awx-panic [data-panel=qs] .cros-tile');
    await page.mouse.click(600, 300);
    assert.equal(await isOpen('qs'), false, 'the wallpaper closes it');
    await page.click('#awx-panic .cros-sys');
    await page.keyboard.press('Escape');
    assert.equal(await isOpen('qs'), false, 'Escape closes Quick Settings');
    assert.deepEqual(await page.evaluate(() => window.__heard), { bubble: 0, modal: 0 }, 'the hidden page heard nothing');
    await chord(page, BACKUP);
    await sleep(300);
    assert.deepEqual(await state(page), before, 'the backup key still brings the page back');
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('in full screen the keyboard is locked for Esc until the page is back', async () => {
    const page = await open('/home', panic({ on: false, backup: true }));
    await page.evaluateOnNewDocument(() => { window.__kb = []; Object.defineProperty(navigator, 'keyboard', { configurable: true, value: { lock: (k) => { window.__kb.push(['lock', k]); return Promise.resolve(); }, unlock: () => window.__kb.push(['unlock']) } }); });
    await page.reload({ waitUntil: 'networkidle2' });
    await chord(page, BACKUP);
    await sleep(300);
    assert.deepEqual((await page.evaluate(() => window.__kb))[0], ['lock', ['Escape']], 'Esc is held so a tap closes panels');
    await chord(page, BACKUP);
    await sleep(300);
    assert.deepEqual((await page.evaluate(() => window.__kb)).at(-1), ['unlock'], 'later full screens keep the normal Esc');
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('focus returns to the opener, in the ChromeOS focus ring', async () => {
    const page = await open('/home', panic({ on: false, backup: true }));
    await chord(page, BACKUP);
    await sleep(300);
    const active = () => page.evaluate(() => document.activeElement.className);
    const expanded = () => page.$eval('#awx-panic .cros-sys', (e) => e.getAttribute('aria-expanded'));
    assert.equal(await expanded(), 'false');
    await page.click('#awx-panic .cros-sys');
    assert.equal(await expanded(), 'true', 'the opener says its panel is open');
    await page.click('#awx-panic [data-panel=qs] .cros-tile'); // focus is inside the panel
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.querySelector('#awx-panic .cros-sys').getAttribute('aria-expanded') === 'false', { timeout: 5000 });
    assert.match(await active(), /cros-sys/, 'focus goes back to the pill');
    const ring = async (scheme) => { await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]); return page.$eval('#awx-panic .cros-sys', (e) => { const s = getComputedStyle(e); return [s.outlineStyle, s.outlineColor]; }); };
    assert.deepEqual(await ring('dark'), ['solid', 'rgb(168, 199, 250)']);
    assert.deepEqual(await ring('light'), ['solid', 'rgb(11, 87, 208)']);
    await page.click('#awx-panic .cros-launcher');
    assert.equal(await page.evaluate(() => document.activeElement.className), 'cros-search');
    await page.keyboard.press('Escape');
    assert.match(await active(), /cros-launcher/, 'and from the launcher to its button');
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('the other key switches screens and never shows the page in between', async () => {
    const page = await open('/home', panic({ backup: true }));
    const look = async () => { await sleep(250); return page.evaluate(() => { const c = document.getElementById('awx-panic'); return c ? (c.querySelector('.cros') ? 'cros' : 'blank') : 'page'; }); };
    await chord(page, COMBO);
    assert.equal(await look(), 'blank');
    await chord(page, BACKUP);
    assert.equal(await look(), 'cros');
    await chord(page, COMBO);
    assert.equal(await look(), 'blank');
    await chord(page, COMBO);
    assert.equal(await look(), 'page');
    await page.close();
  });
});
