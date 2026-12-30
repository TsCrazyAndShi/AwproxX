'use strict';
/* What the backup key's Chromebook-style screen can do: its apps and windows, its settings (those that work and those the administrator
 * blocks), Quick Settings, menus and shortcuts. How it looks, and how the key behaves, is in panic.test.js. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startTestServer } = require('./helpers');
const { chrome, sleep, BACKUP, chord, state: tab, panic, opener } = require('./panic-helpers');

test("the backup key's screen: everything on it works", { skip: chrome ? false : 'no Chrome found', timeout: 150000 }, async (t) => {
  const srv = await startTestServer();
  const browser = await require('puppeteer-core').launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  t.after(async () => { await browser.close().catch(() => {}); await srv.stop(); });
  /** The screen, up on a fresh page of a browser that has never seen it. Real tabs are only written down, in __tabs. */
  const open = async (visit) => {
    visit ||= opener(await browser.createBrowserContext(), srv.base);
    const page = await visit('/home', panic({ on: false, backup: true }));
    await page.evaluate(() => {
      window.__tabs = []; window.open = (url, name, how) => { window.__tabs.push(`${url} ${name} ${how}`); return null; };
      window.$c = (s) => document.querySelector(`#awx-panic ${s}`); window.$$c = (s) => [...document.querySelectorAll(`#awx-panic ${s}`)];
    });
    await chord(page, BACKUP);
    await page.waitForFunction(() => document.querySelector('#awx-panic .cros-windows .wm-shield')); // its apps are there
    return page;
  };
  /** Presses what carries this name (or a selector), as a person would: once more when it was drawn anew just then. */
  const press = async (page, what, inside = '', tries = 4) => {
    const el = await page.waitForFunction((w, i) => (/^[.[#]/.test(w) ? $$c(`${i} ${w}`) : $$c(`${i} button`).filter((b) => (b.getAttribute('aria-label') || b.textContent).trim().startsWith(w))).filter((b) => b.getClientRects().length).at(-1), { timeout: 3000 }, what, inside).catch(() => { throw new Error(`"${what}" is not there`); });
    try {
      await el.evaluate((b) => b.scrollIntoView({ block: 'nearest' }));
      await el.click();
    } catch (err) {
      if (tries < 2 || await el.evaluate((b) => b.isConnected)) throw err;
      await press(page, what, inside, tries - 1);
    }
  };
  const start = async (page, app) => { await press(page, '.cros-launcher'); await press(page, `[aria-label="${app}"]`, '.cros-grid'); };
  const text = (page, s) => page.$eval(`#awx-panic ${s}`, (e) => e.textContent);
  const kept = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('awx.cros')));
  const front = '.wm-win.active:not(.closing)';

  await t.test('every app opens: in a window, in a real tab, or with a word from the administrator', async () => {
    const page = await open();
    const got = await page.evaluate(async () => {
      const out = {}; const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      for (const app of $$c('.cros-grid .cros-app').map((b) => b.getAttribute('aria-label'))) {
        $c('.cros-launcher').click(); window.__tabs.length = 0;
        $c(`.cros-grid [aria-label="${app}"]`).click();
        await wait(30);
        const notice = $c('[role=alertdialog]');
        out[app] = window.__tabs[0] || (notice ? notice.textContent : $c('.wm-win.active')?.getAttribute('aria-label'));
        [...notice?.querySelectorAll('button') || []].at(-1)?.click();
      }
      return out;
    });
    const real = (url) => `https://${url} _blank noopener,noreferrer`;
    const blocked = (name) => `${name} is blockedYour administrator has blocked this app. Contact your administrator for more info.OK`;
    assert.deepEqual(got, {
      Chromium: real('www.google.com/'), Files: 'Files', Text: 'Text', Mail: real('mail.google.com/'), Videos: blocked('Videos'), Camera: 'Camera', Settings: 'Settings',
      Docs: real('docs.google.com/document/'), Slides: real('docs.google.com/presentation/'), Sheets: real('docs.google.com/spreadsheets/'), Drive: real('drive.google.com/'), Classroom: real('classroom.google.com/'),
      Calculator: 'Calculator', Gallery: 'Gallery', Canvas: 'Canvas', Store: blocked('Store'), Clock: 'Clock', Explore: 'Explore', Screencast: blocked('Screencast'), Terminal: blocked('Terminal'),
    });
    assert.deepEqual(await page.evaluate(() => [$$c('.cros-shelf .cros-app.run').length, $$c('.cros-shelf .cros-app.front').map((b) => b.getAttribute('aria-label'))]), [10, ['Explore']], 'the shelf shows what runs, and what is in front');
    await press(page, '[aria-label=Explore]', '.cros-shelf');
    assert.notEqual(await page.$eval(`#awx-panic ${front}`, (w) => w.getAttribute('aria-label')), 'Explore', 'a second press puts it away');
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('there is nothing on it that does nothing', async () => {
    const page = await open();
    /** Their effect comes later, or cannot be seen: the test after this one, and those of the camera, the films, the timer and the shelf, have them. */
    const later = ['notes:System', 'notes:Text', 'notes:Canvas', 'notes:Clock', 'dnd', 'reverse', 'speak', 'caption', 'mute', 'restore', 'mirror', 'focusDnd', 'pin:Settings'];
    const dead = await page.evaluate(async (quiet) => {
      const { go, setPanel } = await import('/js/core/cros-screen.js'); const { PAGES, TRAY } = await import('/js/cros/settings.js');
      const wait = (ms) => new Promise((r) => setTimeout(r, ms)); const out = []; let looked = 0;
      // Only what is different afterwards counts. A press also closes what is closed already, and a switch that only moves itself does nothing.
      let moved = 0; let now = null;
      const real = (m) => !m.target.closest?.('[data-live],.cros-shot') && !(m.type === 'attributes' && (m.oldValue === m.target.getAttribute(m.attributeName) || (m.target === now && m.attributeName.startsWith('aria-')) || (m.target.matches('.cros-tip') && m.target.hidden)));
      new MutationObserver((all) => { moved += all.filter(real).length; }).observe($c('.cros'), { subtree: true, childList: true, attributes: true, attributeOldValue: true, characterData: true });
      HTMLInputElement.prototype.click = function () { moved += 1; }; URL.createObjectURL = ((real) => (b) => { moved += 1; return real.call(URL, b); })(URL.createObjectURL);
      /** Shows a place again and again, and presses the next thing on it each time. What is chosen already may stay as it is. */
      const hunt = async (place, show, inside) => {
        const things = () => $$c(`${inside} button, ${inside} select, ${inside} input`).filter((b) => b.getClientRects().length && !b.matches('[aria-current], [role=radio][aria-checked=true]'));
        await show();
        for (let i = 0, n = things().length; i < n; i++) {
          await show();
          const b = things()[i]; if (!b) continue;
          const name = `${place}: ${(b.getAttribute('aria-label') || b.textContent || b.tagName).trim()}`;
          looked += 1; moved = 0; now = b; window.__tabs.length = 0;
          if (b.tagName === 'SELECT') { b.selectedIndex = (b.selectedIndex + 1) % b.options.length; b.dispatchEvent(new Event('change', { bubbles: true })); } else if (b.type === 'range') { b.value = Number(b.value) > 50 ? 20 : 90; b.dispatchEvent(new Event('input', { bubbles: true })); } else if (b.tagName === 'INPUT') { b.value = '3'; b.dispatchEvent(new Event('input', { bubbles: true })); moved += 1; } else b.click();
          await wait(12);
          if (!moved && !window.__tabs.length && !quiet.includes(b.dataset.k)) out.push(name);
          if (!$c('.cros-dark').hidden) $c('.cros-dark').click();
        }
      };
      const calm = async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); setPanel(null); await wait(4); };
      for (const id of Object.keys(PAGES)) await hunt(`Settings, ${id}`, async () => { await calm(); go(`settings/${id}`); await wait(12); }, '.wm-win.active .cros-set-page');
      await hunt('Settings, menu', async () => { await calm(); go('settings/internet'); await wait(12); }, '.wm-win.active .cros-set-nav');
      for (const id of Object.keys(TRAY)) await hunt(`Quick Settings, ${id}`, async () => { await calm(); go(`qs/${id}`); await wait(12); }, '[data-panel=qs]');
      for (const id of ['qs', 'cal']) await hunt(id, async () => { await calm(); setPanel(id); await wait(4); }, `[data-panel=${id}]`);
      for (const app of ['Files', 'Text', 'Gallery', 'Canvas', 'Calculator', 'Clock', 'Explore', 'Camera']) await hunt(app, async () => { await calm(); go(`app/${app}`); await wait(12); }, '.wm-win.active .wm-body');
      return { out, looked };
    }, later);
    assert.deepEqual(dead.out, []);
    assert.ok(dead.looked > 250, `${dead.looked} things pressed`);
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('settings without anything to see at once do their work when it is time', async () => {
    const visit = opener(await browser.createBrowserContext(), srv.base);
    let page = await open(visit);
    const goTo = (where) => page.evaluate(async (w) => { (await import('/js/core/cros-screen.js')).go(w); await new Promise((r) => setTimeout(r, 30)); }, where);
    const turn = async (where, name) => { await goTo(`settings/${where}`); await press(page, name, front); };
    // Notifications of one app, and Do Not Disturb: how many there are, and whether the newest is in sight.
    const drawing = async () => { await goTo('app/Canvas'); await press(page, 'Save', front); return page.evaluate(() => [$$c('.cros-note').length, Boolean($c('.cros-note')?.getClientRects().length)]); };
    await turn('notes', 'Canvas');
    assert.deepEqual(await drawing(), [0, false], 'Canvas may not say anything');
    await turn('notes', 'Canvas');
    assert.deepEqual(await drawing(), [1, true]);
    await turn('notes', 'Do Not Disturb');
    assert.deepEqual(await drawing(), [2, false], 'it waits behind the counter');
    await turn('notes', 'Do Not Disturb');
    // Reverse scrolling.
    await goTo('settings/manage');
    const list = await page.$(`#awx-panic ${front} .cros-set-page`);
    const wheel = async (deltaY) => { await list.evaluate((e) => { e.scrollTop = 0; }); const at = await list.boundingBox(); await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2); await page.mouse.wheel({ deltaY }); await sleep(250); return (await list.evaluate((e) => e.scrollTop)) > 0; };
    assert.deepEqual([await wheel(100), await wheel(-100)], [true, false]);
    await turn('mouse', 'Reverse scrolling');
    await goTo('settings/manage');
    assert.deepEqual([await wheel(100), await wheel(-100)], [false, true]);
    // What it says aloud, and writes down.
    await page.evaluate(() => {
      window.__said = []; window.__voices = [{ name: 'Online', lang: 'en-US', default: true, localService: false }, { name: 'Hedda', lang: 'de-DE', default: false, localService: true }, { name: 'David', lang: 'en-US', default: false, localService: true }];
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
      speechSynthesis.getVoices = () => window.__voices; speechSynthesis.speak = (it) => { window.__said.push(`${it.voice?.name}: ${it.text}, ${it.volume.toFixed(1)}`); };
    });
    const heard = () => page.evaluate(() => [window.__said.splice(0).at(-1), $c('.cros-caption').hidden ? '' : $c('.cros-caption').textContent]);
    await turn('tts', 'ChromeVox');
    assert.deepEqual(await heard(), ['David: ChromeVox spoken feedback is ready, 0.6', ''], 'never with an online voice: its maker would hear the names of files');
    await page.evaluate(() => { window.__voices.length = 1; });
    await turn('tts', 'ChromeVox'); await turn('tts', 'ChromeVox');
    assert.deepEqual(await heard(), [null, 'ChromeVox spoken feedback is ready'], 'written down when this device has no voice');
    await page.evaluate(() => { window.__voices.push({ name: 'David', lang: 'en-US', default: false, localService: true }); });
    await turn('hearing', 'Live Caption');
    await page.keyboard.press('Tab');
    const [spoken, written] = await heard();
    assert.ok(written && spoken === `David: ${written}, 0.6`, `said "${spoken}", wrote "${written}"`);
    await turn('audio', 'Mute sound');
    await page.keyboard.press('Tab');
    assert.match((await heard())[0], /, 0\.0$/);
    // Welcome Recap.
    const names = () => page.evaluate(() => $$c('.wm-win:not(.closing)').map((w) => w.getAttribute('aria-label')).sort());
    for (const how of ['always', 'ask', 'no']) {
      if (how !== 'always') await goTo('app/Canvas');
      await goTo('settings/system');
      await page.select(`#awx-panic ${front} [data-k=restore]`, how);
      await sleep(500); // they are written down a moment later
      await page.close();
      page = await open(visit);
      if (how === 'always') await page.waitForFunction(() => $$c('.wm-win').length === 2);
      else if (how === 'ask') { assert.deepEqual(await names(), []); await press(page, 'Welcome Recap', '.cros-notes'); } else await sleep(200);
      assert.deepEqual(await names(), how === 'no' ? [] : ['Canvas', 'Settings'], how);
    }
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('settings that can be changed change the screen, and stay changed', async () => {
    const page = await open();
    await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'dark' }]);
    await page.evaluate(() => { localStorage.removeItem('awx.cros'); });
    await page.reload({ waitUntil: 'networkidle2' });
    await chord(page, BACKUP);
    await page.waitForFunction(() => document.querySelector('#awx-panic .wm-shield'));
    await page.evaluate(() => { window.$c = (s) => document.querySelector(`#awx-panic ${s}`); window.$$c = (s) => [...document.querySelectorAll(`#awx-panic ${s}`)]; });
    const css = (s, p) => page.$eval(`#awx-panic ${s}`, (e, k) => getComputedStyle(e)[k], p);
    const goTo = (where) => page.evaluate(async (w) => { (await import('/js/core/cros-screen.js')).go(w); await new Promise((r) => setTimeout(r, 30)); }, where);
    await goTo('settings/style');
    const wall = await css('.cros', 'backgroundImage');
    await press(page, 'Light', front);
    assert.equal(await css('.cros-shelf', 'backgroundColor'), 'rgba(226, 234, 246, 0.9)', 'light, although the device is dark');
    await press(page, '[data-k=wall][aria-checked=false]', front);
    assert.notEqual(await css('.cros', 'backgroundImage'), wall, 'another wallpaper');
    await goTo('settings/time');
    await press(page, 'Use 24-hour clock', front);
    const hour = await page.evaluate(() => new Date().getHours());
    assert.match(await text(page, '.cros-time'), new RegExp(`^0?${hour}:`));
    await goTo('settings/power');
    assert.ok(await page.evaluate(() => $c('.cros-set-nav [aria-current]').getBoundingClientRect().bottom <= $c('.cros-set-nav').getBoundingClientRect().bottom), 'the menu scrolls to where one is');
    await press(page, 'Show battery percentage', front);
    assert.match(await text(page, '.cros-sys'), /\d+%$/);
    await goTo('settings/display');
    await page.$eval(`#awx-panic ${front} [aria-label=Brightness]`, (i) => { i.value = 30; i.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(await css('.cros-dim', 'opacity'), '0.5');
    await press(page, 'Night Light', front);
    assert.notEqual(await css('.cros-warm', 'opacity'), '0');
    await goTo('settings/seeing');
    await press(page, 'Color inversion', front);
    assert.match(await css('.cros', 'filter'), /invert/);
    await press(page, 'Color inversion', front);
    await goTo('settings/app:Clock');
    await press(page, 'Pin to shelf', front);
    const shelf = () => page.evaluate(() => $$c('.cros-shelf .cros-app').map((b) => b.getAttribute('aria-label')));
    assert.ok((await shelf()).includes('Clock'));
    await chord(page, BACKUP);
    await page.reload({ waitUntil: 'networkidle2' });
    await chord(page, BACKUP);
    await page.waitForFunction(() => document.querySelector('#awx-panic .wm-shield'));
    await page.evaluate(() => { window.$c = (s) => document.querySelector(`#awx-panic ${s}`); window.$$c = (s) => [...document.querySelectorAll(`#awx-panic ${s}`)]; });
    assert.ok((await shelf()).includes('Clock'), 'after a reload too');
    assert.equal(await css('.cros-shelf', 'backgroundColor'), 'rgba(226, 234, 246, 0.9)');
    assert.equal(await css('.cros-dim', 'opacity'), '0.5');
    await page.evaluate(() => localStorage.removeItem('awx.cros'));
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('settings the school blocks say so, and stay as they are', async () => {
    const page = await open();
    const before = JSON.stringify(await kept(page));
    const got = await page.evaluate(async () => {
      const { go } = await import('/js/core/cros-screen.js'); const { PAGES } = await import('/js/cros/settings.js'); const out = [];
      for (const id of Object.keys(PAGES)) {
        go(`settings/${id}`); await new Promise((r) => setTimeout(r, 12));
        for (const b of $$c('.wm-win.active [data-managed]')) { const was = b.outerHTML; b.click(); out.push([b.querySelector('.cros-row-text')?.firstChild.textContent, $c('.cros-tip')?.textContent, b.outerHTML === was, b.getAttribute('aria-disabled')]); }
      }
      return out;
    });
    assert.ok(got.length >= 35, `${got.length} blocked settings`);
    assert.deepEqual([...new Set(got.map((g) => JSON.stringify(g.slice(1))))], ['["This setting is managed by your administrator",true,"true"]']);
    for (const name of ['VPN', 'Hotspot', 'Proxy', 'Add Google Account', 'Enable Guest browsing', 'Google Play Store', 'Linux development environment', 'Powerwash', 'Lock screen and sign-in', 'Time zone', 'Add printer']) assert.ok(got.some((g) => g[0] === name), name);
    assert.equal(JSON.stringify(await kept(page)), before);
    assert.equal(await page.$$eval('#awx-panic input[type=password]', (n) => n.length), 0, 'and nothing asks for a password');
    await page.close();
  });

  await t.test('Text, Files and Gallery share files that stay, apart from those of AWprox', async () => {
    const visit = opener(browser, srv.base);
    let page = await open(visit);
    await start(page, 'Text');
    await page.type(`#awx-panic ${front} textarea`, 'Homework 123');
    await page.keyboard.down('Control'); await page.keyboard.press('KeyS'); await page.keyboard.up('Control');
    await page.waitForFunction(() => $c('.cros-note')?.textContent.includes('Untitled.txt'));
    await start(page, 'Files');
    await press(page, 'Untitled.txt', front);
    await press(page, 'Rename', front);
    await page.keyboard.type('Essay'); // the ending is not selected
    await page.keyboard.press('Enter');
    await page.waitForFunction(async () => (await (await import('/js/core/storage.js')).createIdbStore('cros-files').entries()).some(([, f]) => f.name === 'Essay.txt')); // it is written down
    await page.close();
    page = await open(visit);
    await press(page, '.cros-launcher');
    await page.type('#awx-panic .cros-search', 'essay');
    await press(page, 'Essay.txt', '.cros-hits');
    assert.equal(await page.$eval(`#awx-panic ${front} textarea`, (a) => a.value), 'Homework 123', 'the launcher finds it, after a reload');
    await start(page, 'Files');
    await press(page, 'Essay.txt', front);
    await press(page, 'Delete', front);
    const names = () => page.evaluate(() => $$c('.wm-win.active .cros-file').map((f) => f.querySelector('.cros-file-name').textContent));
    assert.deepEqual(await names(), []);
    await press(page, 'Trash', front);
    assert.deepEqual(await names(), ['Essay.txt']);
    await press(page, 'Essay.txt', front);
    await press(page, 'Restore', front);
    await press(page, 'Recent', front);
    assert.deepEqual(await names(), ['Essay.txt']);
    const own = path.join(os.tmpdir(), `awx-${process.pid}.txt`);
    fs.writeFileSync(own, 'one\r\ntwo');
    const [chooser] = await Promise.all([page.waitForFileChooser(), press(page, 'Add files', front)]);
    await chooser.accept([own]);
    const row = await page.waitForFunction((name) => $$c('.wm-win.active .cros-file').find((f) => f.textContent.includes(name)), {}, path.basename(own));
    fs.rmSync(own);
    await row.click({ count: 2 });
    assert.equal(await text(page, `${front} .cros-tools h2`), path.basename(own), 'a double-click opens a file from the device, and the line ends of Windows are no change to it');
    assert.deepEqual(await page.evaluate(async () => { const { eraseEverything } = await import('/js/os/recovery.js'); await eraseEverything(); return (await indexedDB.databases()).map((d) => d.name).filter((n) => n === 'awx-cros-files'); }), [], '"Erase everything" takes them too');
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('what is typed in Text is kept without a press on Save: when the screen goes away, and when the page does', async () => {
    const visit = opener(await browser.createBrowserContext(), srv.base);
    let page = await open(visit);
    const texts = () => page.evaluate(async () => (await (await import('/js/core/storage.js')).createIdbStore('cros-files').entries()).map(([, f]) => f.data));
    await start(page, 'Text');
    await page.type(`#awx-panic ${front} textarea`, 'first');
    await chord(page, BACKUP);
    await page.waitForFunction(() => !document.querySelector('#awx-panic'));
    await sleep(100);
    assert.deepEqual(await texts(), ['first']);
    await chord(page, BACKUP);
    await page.type(`#awx-panic ${front} textarea`, ' and second');
    await page.reload({ waitUntil: 'networkidle2' });
    assert.deepEqual(await texts(), ['first and second'], 'the page went away with the screen up');
    await page.close();
  });

  await t.test('a film in Gallery is as loud as Volume says, and plays on while something else is saved', async () => {
    const page = await open();
    const change = (k, v) => page.evaluate(async (a, b) => (await import('/js/core/cros-screen.js')).set(a, b), k, v);
    await change('volume', 30);
    await start(page, 'Gallery');
    const own = path.join(os.tmpdir(), `awx-${process.pid}.webm`);
    fs.writeFileSync(own, 'a film');
    const [chooser] = await Promise.all([page.waitForFileChooser(), press(page, 'Open file', front)]);
    await chooser.accept([own]);
    const film = await page.waitForSelector(`#awx-panic ${front} video`);
    fs.rmSync(own);
    const now = () => film.evaluate((v) => [v.isConnected, v.volume, v.muted]);
    assert.deepEqual(await now(), [true, 0.3, false]);
    await change('volume', 80);
    await change('mute', true);
    assert.deepEqual(await now(), [true, 0.8, true]);
    await start(page, 'Text');
    await page.type(`#awx-panic ${front} textarea`, 'abc');
    await press(page, 'Save', front);
    assert.deepEqual(await now(), [true, 0.8, true], 'the same film');
    await start(page, 'Gallery');
    await press(page, 'Delete', front);
    assert.match(await text(page, `${front} .cros-view`), /No images yet/);
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('the camera takes pictures, and goes off with its window, its setting and the screen', async () => {
    const page = await open();
    await page.evaluate(() => { const m = navigator.mediaDevices; const real = m.getUserMedia.bind(m); window.__tracks = []; m.getUserMedia = async (c) => { const s = await real(c); window.__tracks.push(...s.getTracks()); return s; }; });
    const live = () => page.evaluate(() => window.__tracks.filter((x) => x.readyState === 'live').map((x) => x.kind));
    assert.deepEqual(await live(), [], 'it is off until its app opens');
    await start(page, 'Camera');
    await page.waitForFunction(() => $c('.wm-win.active video')?.videoWidth > 0);
    assert.deepEqual(await live(), ['video'], 'pictures only, never sound');
    const flipped = () => page.$eval(`#awx-panic ${front} video`, (v) => getComputedStyle(v).transform);
    assert.equal(await flipped(), 'matrix(-1, 0, 0, 1, 0, 0)', 'as in a mirror');
    await press(page, 'Mirror', front);
    assert.equal(await flipped(), 'none');
    await press(page, 'Take photo', front);
    await press(page, 'Go to gallery', front);
    await page.waitForFunction(() => $c('.wm-win.active img')?.naturalWidth > 0);
    assert.equal(await page.$eval(`#awx-panic ${front}`, (w) => w.getAttribute('aria-label')), 'Gallery');
    await chord(page, BACKUP);
    await sleep(1200);
    assert.deepEqual(await live(), [], 'off when the page is back');
    await chord(page, BACKUP);
    await start(page, 'Camera');
    await page.waitForFunction(() => $c('.wm-win.active video')?.videoWidth > 0);
    await press(page, 'Close', front);
    assert.deepEqual(await live(), []);
    await page.evaluate(async () => (await import('/js/core/cros-screen.js')).set('camera', false));
    await start(page, 'Camera');
    assert.match(await text(page, front), /Camera access is blocked/);
    assert.deepEqual(await live(), []);
    await page.evaluate(async () => (await import('/js/core/cros-screen.js')).set('camera', true));
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('Calculator, Canvas and Clock do their work', async () => {
    const page = await open();
    await start(page, 'Calculator');
    await page.keyboard.type('12*(3+4)');
    await page.keyboard.press('Enter');
    assert.equal(await text(page, `${front} .cros-calc-out`), '84', 'typed');
    for (const k of ['C', '9', '÷', '3', '=']) await press(page, k, front);
    assert.equal(await text(page, `${front} .cros-calc-out`), '3', 'and pressed');
    await start(page, 'Canvas');
    const box = await (await page.$(`#awx-panic ${front} canvas`)).boundingBox();
    const ink = () => page.$eval(`#awx-panic ${front} canvas`, (c) => new Set(new Uint32Array(c.getContext('2d').getImageData(0, 0, c.width, c.height).data.buffer)).size);
    assert.equal(await ink(), 1);
    await page.mouse.move(box.x + 60, box.y + 60); await page.mouse.down(); await page.mouse.move(box.x + 160, box.y + 120, { steps: 4 }); await page.mouse.up();
    assert.ok(await ink() > 1, 'a line');
    await press(page, 'Undo', front);
    assert.equal(await ink(), 1);
    await chord(page, ['Alt', 'BracketLeft']); // half the screen: another shape than the sheet's
    await page.$eval(`#awx-panic ${front}`, (w) => Promise.all(w.getAnimations().map((a) => a.finished)));
    const half = await (await page.$(`#awx-panic ${front} canvas`)).boundingBox(); const [x, y] = [half.x + half.width / 2 - 50, half.y + half.height / 2 - 50];
    await page.mouse.move(x, y); await page.mouse.down();
    for (const [right, down] of [[100, 0], [100, 100], [0, 100], [0, 0]]) await page.mouse.move(x + right, y + down);
    await page.mouse.up();
    const [wide, high, fromLeft, fromTop] = await page.$eval(`#awx-panic ${front} canvas`, (c) => {
      const all = new Uint32Array(c.getContext('2d').getImageData(0, 0, c.width, c.height).data.buffer); const at = [[], []];
      all.forEach((p, i) => { if (p !== 0xffffffff) { at[0].push(i % c.width); at[1].push(Math.floor(i / c.width)); } });
      const [[l, r], [t2, b]] = at.map((a) => [a.reduce((m, n) => Math.min(m, n)), a.reduce((m, n) => Math.max(m, n))]);
      return [r - l, b - t2, Math.round((l + r) / 2) - c.width / 2, Math.round((t2 + b) / 2) - c.height / 2];
    });
    assert.ok(Math.abs(wide - high) < 3 && Math.abs(fromLeft) < 3 && Math.abs(fromTop) < 3, `a square in the middle is ${wide} x ${high}, ${fromLeft} and ${fromTop} off`);
    await press(page, 'Save', front);
    await page.waitForFunction(() => $$c('.cros-note').some((n) => n.textContent.includes('Drawing.png')));
    await start(page, 'Clock');
    const cities = await text(page, `${front} .cros-card`);
    await page.evaluate(() => { const Real = Date; window.Date = class extends Real { constructor(...a) { super(...(a.length ? a : [Real.now() + 3600e3])); } }; }); // an hour later
    await page.waitForFunction((was) => $c('.wm-win.active .cros-card').textContent !== was, { timeout: 3000 }, cities).catch(() => { throw new Error('the other cities stand still'); });
    await page.evaluate(() => { window.Date = Object.getPrototypeOf(Date); });
    await press(page, 'Timer', front);
    await page.$eval(`#awx-panic ${front} [aria-label=Minutes]`, (i) => { i.value = '0'; i.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.$eval(`#awx-panic ${front} [aria-label=Seconds]`, (i) => { i.value = '1'; i.dispatchEvent(new Event('input', { bubbles: true })); });
    await press(page, 'Start', front);
    await page.waitForFunction(() => $$c('.cros-note').some((n) => n.textContent.includes("Time's up")), { timeout: 4000 });
    await press(page, 'Stopwatch', front);
    await press(page, 'Start', front);
    await sleep(150);
    await press(page, 'Lap', front);
    assert.match(await text(page, `${front} .cros-laps`), /00:00\.\d\d/);
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('Quick Settings: pages behind the tiles, a focus timer and the power button', async () => {
    const page = await open();
    const pageOf = async (name) => { await press(page, '.cros-sys'); await press(page, name, '[data-panel=qs]'); await page.waitForFunction(() => !$c('.cros-qs-page').hidden); };
    for (const [tile, says] of [['Wi-Fi', /School Wi-Fi.*Managed by your Administrator/], ['Bluetooth', /Pair new device/], ['Cast screen', /Cast your screen from your Chromebook/], ['Keyboard', /Input methods are configured by your administrator/], ['Audio settings', /Speaker \(internal\)/], ['Display settings', /Night Light.*Dark theme/]]) {
      await pageOf(tile);
      assert.match(await text(page, '.cros-qs-page'), says, tile);
      await press(page, 'Back', '[data-panel=qs]');
      assert.deepEqual(await page.evaluate(() => [$c('[data-panel=qs]').hidden, $c('.cros-qs-main').hidden, $c('.cros-qs-page').hidden]), [false, false, true], 'back to the tiles');
      await press(page, '.cros-sys');
    }
    await press(page, '.cros-sys');
    await press(page, 'Screen capture', '[data-panel=qs]');
    assert.match(await text(page, '.cros-notes'), /Can't capture contentAdministrator policy disables screen capture/);
    await pageOf('Focus');
    await press(page, 'Start', '.cros-qs-page');
    assert.match(await text(page, '.cros-qs-page'), /Focus is on.*Until \d/);
    assert.equal((await kept(page)).dnd, true, 'nothing disturbs in the meantime');
    for (const quiet of [false, true]) { await press(page, 'Do Not Disturb while in Focus', '.cros-qs-page'); assert.equal((await kept(page)).dnd, quiet, 'and that can be changed on the way'); }
    await page.evaluate(async () => { const m = await import('/js/core/cros-screen.js'); m.set('focus', Date.now() - 1); });
    await page.waitForFunction(() => $c('.cros-notes').textContent.includes('Great job!'), { timeout: 3000 });
    assert.deepEqual([(await kept(page)).focus, (await kept(page)).dnd], [0, false]);
    await page.evaluate(async () => (await import('/js/core/cros-screen.js')).setPanel(null));
    await start(page, 'Clock');
    await press(page, '.cros-sys');
    await press(page, 'Power', '[data-panel=qs]');
    assert.deepEqual(await page.evaluate(() => $$c('[role=menu] button').map((b) => b.textContent)), ['Shut down', 'Restart', 'Sign out']);
    await press(page, 'Shut down', '[role=menu]');
    assert.deepEqual(await page.evaluate(() => [getComputedStyle($c('.cros-dark')).backgroundColor, $c('.cros-dark').hidden, $$c('.wm-win:not(.closing)').length]), ['rgb(0, 0, 0)', false, 0]);
    await page.keyboard.press('Enter');
    assert.equal(await page.$eval('#awx-panic .cros-dark', (e) => e.hidden), true, 'any key turns it on again');
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('right-click menus, the calendar and shortcuts', async () => {
    const page = await open();
    const items = () => page.evaluate(() => $$c('[role=menu] button').map((b) => b.textContent));
    await page.mouse.click(300, 300, { button: 'right' });
    assert.deepEqual(await items(), ['Autohide shelf', 'Shelf position', 'Set wallpaper & style']);
    await press(page, 'Autohide shelf', '[role=menu]');
    await page.waitForFunction(() => $c('.cros-shelf').getBoundingClientRect().top > innerHeight - 10);
    await page.mouse.move(640, 799);
    await page.waitForFunction(() => $c('.cros-shelf').getBoundingClientRect().top === innerHeight - 48);
    await page.evaluate(async () => (await import('/js/core/cros-screen.js')).set('autohide', false));
    await (await page.$('#awx-panic .cros-shelf [aria-label=Files]')).click({ button: 'right' });
    assert.deepEqual(await items(), ['Open', 'Pinned by administrator', 'App info']);
    await page.keyboard.press('Escape');
    await (await page.$('#awx-panic .cros-shelf [aria-label=Text]')).click({ button: 'right' });
    await press(page, 'Unpin', '[role=menu]');
    assert.equal(await page.$('#awx-panic .cros-shelf [aria-label=Text]'), null);
    await page.evaluate(async () => (await import('/js/core/cros-screen.js')).set('pin:Text', true));
    await press(page, '.cros-date');
    await press(page, '15', '.cros-days');
    assert.match(await text(page, '.cros-day-info'), /15.*Open in Google Calendar/);
    await press(page, 'Open in Google Calendar', '[data-panel=cal]');
    assert.match((await page.evaluate(() => window.__tabs)).at(-1), /^https:\/\/calendar\.google\.com\//);
    // ChromeOS's own shortcuts, as far as a page hears them.
    await chord(page, ['Alt', 'Digit2']);
    await page.waitForSelector(`#awx-panic ${front}[aria-label=Files]`);
    await chord(page, ['Alt', 'BracketLeft']);
    assert.deepEqual(await page.$eval(`#awx-panic ${front}`, (w) => [w.style.left, w.style.width]), ['0px', '640px']);
    await chord(page, ['Alt', 'Minus']);
    assert.equal(await page.$(`#awx-panic ${front}`), null);
    await chord(page, ['Alt', 'Shift', 'KeyS']);
    assert.equal(await page.$eval('#awx-panic [data-panel=qs]', (e) => e.hidden), false);
    await page.mouse.click(300, 300, { button: 'right' });
    assert.deepEqual([(await items()).length, await page.$eval('#awx-panic [data-panel=qs]', (e) => e.hidden)], [3, true], 'a right-click next to a panel closes it');
    assert.ok(await page.evaluate(async () => { (await import('/js/core/cros-screen.js')).go('app/Explore/keys'); const key = $c('.cros-row kbd'); return getComputedStyle(key).color === getComputedStyle(key.closest('.cros-row')).color; }), 'the names of the keys can be read');
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('back in a window with its shelf key, typing goes on in it', async () => {
    const page = await open();
    await start(page, 'Text'); await start(page, 'Files');
    const nth = 1 + await page.evaluate(() => $$c('.cros-shelf .cros-app').findIndex((b) => b.getAttribute('aria-label') === 'Text'));
    await chord(page, ['Alt', `Digit${nth}`]);
    await page.waitForSelector(`#awx-panic ${front} textarea`);
    await page.keyboard.type('hello');
    assert.equal(await page.$eval(`#awx-panic ${front} textarea`, (a) => a.value), 'hello');
    await page.close();
  });

  await t.test('windows wait where they were while the page is back, and a narrow screen covers nothing', async () => {
    const page = await open();
    const before = await tab(page).then((s) => ({ ...s, cover: false, inert: false }));
    await start(page, 'Text');
    await page.type(`#awx-panic ${front} textarea`, 'abc');
    await chord(page, BACKUP);
    await sleep(200);
    assert.deepEqual([(await tab(page)).cover, (await tab(page)).inert], [before.cover, before.inert]);
    await chord(page, BACKUP);
    assert.equal(await page.$eval(`#awx-panic ${front} textarea`, (a) => a.value), 'abc');
    await page.setViewport({ width: 390, height: 844 });
    const fits = await page.evaluate(() => {
      const box = (s) => $c(s).getBoundingClientRect(); const [l, a, tray, win] = ['.cros-launcher', '.cros-apps', '.cros-tray', '.wm-win.active'].map(box);
      return [l.right <= a.left, a.right <= tray.left, tray.right <= 390, $$c('.cros-sys svg').map((s) => s.getBoundingClientRect().width).join(), $c('.cros-apps').children[0].getBoundingClientRect().height === 48, Math.round(win.width), Math.round(win.bottom), document.elementFromPoint(l.left + 18, l.top + 18).className];
    });
    assert.deepEqual(fits, [true, true, true, '16,16', true, 390, 796, 'cros-launcher']);
    assert.deepEqual(page.problems, []);
    await page.close();
  });
});
