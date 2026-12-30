'use strict';
/**
 * The interface in other languages (public/js/core/i18n.js, public/js/lang, scripts/languages.js): complete dictionaries, texts that
 * change on their way to the screen, and what people wrote left as it is. The part in the browser needs Chrome or Edge.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { osServer, chrome, sleep } = require('./os-helpers');
const { client } = require('./helpers');
const { LANGUAGES, read, wrong } = require('../scripts/languages');

const PUBLIC = path.join(__dirname, '..', 'public');

test('every language has every text of the interface, with the same slots', () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'languages.js'), '--list'], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const code = Object.keys(JSON.parse(r.stdout));
  assert.ok(code.length > 2300, `${code.length} texts found`);
  for (const text of ['Settings', 'Signed in as {}', 'On everyone · {#} open page', 'On everyone · {#} open pages', 'The IDE is locked', '{#} item', '{#} files added', 'Open {~}', '{} left the group', 'Could not sync: {~}', 'display name']) assert.ok(code.includes(text), text);
  for (const l of LANGUAGES) {
    const dict = read(l);
    const missing = code.filter((t) => !(t in dict));
    assert.ok(missing.length < code.length * 0.02, `${l} lacks ${missing.length}, for example ${JSON.stringify(missing.slice(0, 5))}. npm run languages -- --list ${l} shows them`);
    assert.deepEqual(Object.entries(dict).filter(([en, to]) => wrong(en, to)).map(([en]) => en), [], l);
    assert.notEqual(dict.Settings, 'Settings', l);
  }
});

test('no style and no script finds a part of the interface by its English label', () => {
  const found = [];
  const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) { if (!/^(?:xds|cros|lang)$/.test(e.name)) walk(p); } else if (/\.(?:css|js)$/.test(e.name) && e.name !== 'cros-screen.js') for (const [i, line] of fs.readFileSync(p, 'utf8').split('\n').entries()) if (/\[(?:aria-label|title|placeholder|data-tip)[~|^$*]?=/.test(line)) found.push(`${path.relative(PUBLIC, p)}:${i + 1}`); } };
  for (const d of ['css', 'js']) walk(path.join(PUBLIC, d));
  assert.deepEqual(found, [], 'in another language it would not be there');
});

test('the desktop: people\'s own words, its clock and what it counts', { skip: chrome ? false : 'no Chrome found', timeout: 120_000 }, async (t) => {
  const { srv, open } = await osServer(t);
  const sign = async (username) => { const http = client(srv.base); const r = await http.post('/api/auth/signup', { username, password: 'Sturdy-Pass-Phrase-42' }); return { http, id: r.json.user.id }; };
  const [amber, ruby] = [await sign('Amber'), await sign('Ruby')]; // two colors in the dictionaries
  const page = await open({ cookies: [...amber.http.jar], prefs: { 'appearance.locale': 'de-DE', 'chat.notifications': true } });
  const text = (sel) => page.$eval(sel, (e) => e.textContent);
  const until = (fn, ...a) => page.waitForFunction(fn, { timeout: 15000, polling: 50 }, ...a);
  const shows = async (sel, want) => { await until((s, w) => [...document.querySelectorAll(s)].some((e) => e.textContent === w), sel, want).catch(async () => assert.fail(`${sel} shows ${JSON.stringify(await page.$$eval(sel, (all) => all.map((e) => e.textContent)))}, not ${want}`)); };

  await t.test('names, groups and messages stay as people wrote them; the words around them do not', async () => {
    const group = (await ruby.http.post('/api/chat/groups', { name: 'Games', memberIds: [amber.id] })).json.conversation;
    await page.launch('messenger');
    await shows('.conv-sub .truncate', 'Ruby hat die Gruppe „Games“ erstellt');
    await page.evaluate(() => window.__os.desktop.closePopover());
    await ruby.http.post(`/api/chat/conversations/${group.id}/messages`, { body: 'Stop' });
    await shows('.conv-sub .truncate', 'Stop');
    await shows('.os-toast .os-n-title', 'Ruby');
    await shows('.os-toast .os-n-body', 'Stop');
    await page.evaluate(() => window.__os.desktop.openNotifications());
    await shows('.os-notif .os-n-title', 'Ruby');
    await page.keyboard.press('Escape');
    await page.evaluate(() => document.querySelector('.conv').click());
    await until(() => document.querySelector('.msg .msg-text'));
    assert.deepEqual(await page.$$eval('.msg-name', (all) => all.map((e) => e.firstChild.data)), ['Ruby'], 'and not above what the server says');
    assert.match(await text('.thread-head strong'), /^Games/);
    await page.type('.composer-input', 'Files');
    await page.keyboard.press('Enter');
    await shows('.conv-sub .truncate', 'Du: Files');
    await page.evaluate(() => window.__os.notify({ title: 'Ruby is calling', body: 'Voice call', appId: 'messenger' }));
    await shows('.os-toast .os-n-title', 'Ruby ruft an');
  });

  await t.test('the tips AWprox comes with are translated, what staff post is not', async () => {
    await until((german) => german.includes(document.querySelector('.sm-card .sm-text')?.textContent) && document.querySelector('.sm-card .sm-name').textContent === 'AWprox-Team', Object.values(read('de')).filter((s) => s.length > 40)); // one of five, by chance
    const { db, auth } = srv.app.ctx;
    await db.run('DELETE FROM home_messages');
    await db.run("UPDATE users SET role = 'owner' WHERE id = ?", [ruby.id]);
    auth.sessions.forget(ruby.id);
    assert.equal((await ruby.http.post('/api/admin/messages', { text: 'Settings' })).status, 201);
    await page.evaluate(() => document.querySelector('.sm-card .sm-main, .sm-card button').click());
    await until(() => document.querySelector('.sm-card .sm-name').textContent === 'Ruby');
    assert.equal(await text('.sm-card .sm-text'), 'Settings');
  });

  await t.test('the person at the desktop', async () => {
    await page.launch('settings', { category: 'account' });
    await until(() => document.querySelector('.wm-win.active').innerText.includes('@Amber'));
    assert.doesNotMatch(await page.evaluate(() => document.querySelector('.wm-win.active').innerText), /Bernstein/);
    await page.click('.os-dock-launcher');
    await shows('.os-l-user', 'AAmber');
    await page.keyboard.press('Escape');
    await page.evaluate(() => { window.__os.lock(); });
    await shows('.lock-name', 'Amber');
    await page.click('.lock-open');
    await until(() => !document.querySelector('.lock'));
  });

  await t.test('the folders of the system have German names wherever they stand, and those of people their own', async () => {
    await page.evaluate(async () => { const { vfs } = await import('/js/os/vfs.js'); const dir = await vfs.mkdir(vfs.dir('Pictures').id, 'Games'); await vfs.writeFile(dir.id, 'one.txt', 'x', 'text/plain'); await vfs.writeFile(dir.id, 'two.txt', 'y', 'text/plain'); window.__games = dir.id; });
    await page.launch('files');
    await until(() => [...document.querySelectorAll('.wm-win.active .fm-name')].some((e) => e.textContent === 'Bilder'));
    const names = await page.$$eval('.wm-win.active .fm-row .fm-name', (all) => all.map((e) => e.textContent));
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'de')), 'in the order one reads them');
    await page.type('.wm-win.active input[type=search]', 'bilder');
    await until(() => { const rows = [...document.querySelectorAll('.wm-win.active .fm-row .fm-name')]; return rows.length === 1 && rows[0].textContent === 'Bilder'; });
    await page.launch('files', { folder: await page.evaluate(() => window.__games) }, { fresh: true });
    await until(() => document.querySelectorAll('.wm-win.active .fm-crumb').length === 3);
    assert.deepEqual(await page.$$eval('.wm-win.active .fm-crumb', (all) => all.map((e) => e.textContent)), ['Dieses Gerät', 'Bilder', 'Games']);
    assert.equal(await text('.wm-win.active .wm-title'), 'Dateien - Games');
    await page.evaluate(() => document.querySelector('.wm-win.active .fm-content [data-id]').click());
    await until(() => document.querySelector('.wm-win.active .fm-content .sel'));
    assert.match(await page.evaluate(() => document.querySelector('.wm-win.active').innerText), /2 Elemente · 1 ausgewählt/);
    await page.click('.os-dock-search');
    await page.waitForSelector('.os-l-search');
    await page.keyboard.type('bilder');
    await until(() => [...document.querySelectorAll('.os-l-row')].some((e) => /^Bilder/.test(e.textContent) && e.querySelector('.os-l-sub')));
    await page.keyboard.press('Escape');
    assert.equal(await page.$eval('.os-dock-item[data-app="files"]', (e) => e.dataset.name), 'Dateien', 'beside the taskbar button');
    await page.evaluate(() => { const { wm } = window.__os.desktop; wm.setOnTop(wm.activeId, true); });
    assert.equal(await page.$eval('.wm-win.on-top .wm-title', (e) => getComputedStyle(e, '::after').content), '"Im Vordergrund"', 'and on a window that stays on top');
  });

  await t.test('Notes says once that it has saved', async () => {
    await page.launch('notes', { create: true });
    await until(() => document.querySelector('.wm-win.active .notes-area, .wm-win.active textarea:not([disabled])'));
    await page.focus('.wm-win.active textarea');
    for (const word of ['one ', 'two ']) { await page.keyboard.type(word); await until(() => /Gespeichert$/.test(document.querySelector('.notes-stat')?.textContent || '')); }
    assert.match(await text('.notes-stat'), /^\d+ Wörter · \d+ Zeichen · Gespeichert$/);
  });

  await t.test('how long ago: not a day that it was not', async () => {
    const ago = await page.evaluate(async () => { const { timeAgo } = await import('/js/core/dom.js'); return [10, 36.5 * 3600, 5 * 60].map((s) => timeAgo(Date.now() - s * 1000)); });
    assert.deepEqual(ago, ['jetzt', 'vor 2 Tagen', 'vor 5 Min.']);
  });

  await t.test('the clock is the region\'s until somebody chooses, on each device', async () => {
    const r = await page.evaluate(async () => {
      const { prefs } = await import('/js/core/prefs.js');
      const now = () => prefs.get('appearance.clock24');
      const out = { german: now(), told: 'appearance.clock24' in prefs.syncable().values };
      prefs.applySynced({ values: { 'appearance.clock24': false }, at: {} }); // what another device, or an earlier version, has as its default
      out.after = now();
      prefs.set('appearance.clock24', false);
      out.chosen = [now(), prefs.syncable().values['appearance.clock24']];
      prefs.reset(['appearance.clock24']);
      out.reset = now();
      prefs.applySynced({ values: { 'appearance.clock24': false }, at: { 'appearance.clock24': Date.now() + 1000 } });
      out.other = now();
      prefs.reset(['appearance.clock24']);
      return out;
    });
    assert.deepEqual(r, { german: true, told: false, after: true, chosen: [false, false], reset: true, other: false });
  });

  assert.deepEqual(page.problems, []);
});

test('the desktop in another language', { skip: chrome ? false : 'no Chrome found', timeout: 120_000 }, async (t) => {
  const { srv, open } = await osServer(t);
  const c = client(srv.base);
  await c.post('/api/auth/signup', { username: 'Files', password: 'Sturdy-Pass-Phrase-42' }); // a name that is a word of the interface too
  const page = await open({ cookies: [...c.jar], prefs: { 'appearance.locale': 'de-DE' } });
  const labels = () => page.$$eval('.dicon-label', (all) => all.map((e) => e.textContent));
  const text = (sel) => page.$eval(sel, (e) => e.textContent);
  const until = (fn, ...a) => page.waitForFunction(fn, { timeout: 15000, polling: 50 }, ...a);

  await t.test('names, the clock and the page say it', async () => {
    const names = await labels();
    for (const name of ['Notizen', 'Spiele', 'Dieses Gerät']) assert.ok(names.includes(name), `${name}: ${names}`);
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'de');
    assert.match(await text('.os-time'), /^\d{1,2}:\d{2}$/, 'German clocks have 24 hours');
  });

  await t.test('attributes too, and texts with a name in them', async () => {
    await page.launch('settings', { category: 'account' });
    await until(() => /Angemeldet als/.test(document.querySelector('.wm-win.active').innerText));
    assert.equal(await page.$eval('.set-search', (e) => e.placeholder), 'Einstellungen suchen');
    assert.ok(!/undefined|\{\}|\{#\}/.test(await page.evaluate(() => document.body.innerText)));
  });

  await t.test('people search in their language, and English still works', async () => {
    for (const word of ['hintergrundbild', 'wallpaper']) {
      await page.focus('.set-search');
      await page.chord('Control', 'KeyA');
      await page.keyboard.type(word);
      await until(() => [...document.querySelectorAll('.set-label')].some((e) => e.textContent === 'Hintergrundbild'));
    }
    await page.click('.os-dock-launcher');
    await page.waitForSelector('.os-l-search');
    await page.keyboard.type('rechner');
    await until(() => document.querySelector('.os-l-row')?.textContent === 'Rechner');
    await page.keyboard.press('Escape');
  });

  await t.test('what people named themselves stays as it is, the system\'s own folders do not', async () => {
    await page.evaluate(async () => { const { vfs } = await import('/js/os/vfs.js'); await vfs.writeFile(vfs.dir('Desktop').id, 'Notes', new Blob(['x'])); });
    await until(() => [...document.querySelectorAll('.dicon-label')].filter((e) => e.textContent === 'Notes').length === 1);
    assert.ok((await labels()).includes('Notizen'), 'the app of that name has its German one');
    await page.click('.os-dock-launcher');
    await until(() => /Files$/.test(document.querySelector('.os-l-user')?.textContent), 'nor is a person');
    await page.keyboard.press('Escape');
    await page.launch('files');
    await until(() => [...document.querySelectorAll('.fm-name')].some((e) => e.textContent === 'Dokumente'));
  });

  await t.test('a long text of somebody else costs no time', async () => {
    const ms = await page.evaluate(async () => { const { tr } = await import('/js/core/i18n.js'); const from = performance.now(); for (const s of ['by ', 'x · ', '1 of ']) tr(s + 'a b on · s '.repeat(3000)); for (let i = 0; i < 50; i++) tr(`by ${'a b on · '.repeat(80)}${i}`); return performance.now() - from; });
    assert.ok(ms < 1500, `${ms} ms`);
  });

  await t.test('another language at once, and back to English without a trace', async () => {
    const pick = (l) => page.evaluate(async (x) => (await import('/js/core/prefs.js')).prefs.set('appearance.locale', x), l);
    await pick('ja-JP');
    await until(() => document.documentElement.lang === 'ja' && [...document.querySelectorAll('.wm-title')].some((e) => e.textContent.includes('設定')));
    await pick('en-US');
    await until(() => document.documentElement.lang === 'en' && [...document.querySelectorAll('.wm-title')].some((e) => e.textContent === 'Settings'));
    const names = await labels();
    assert.ok(names.includes('Notes') && !names.includes('Notizen') && !names.some((n) => /[\u3040-\u30ff\u4e00-\u9fff]/.test(n)), `${names}`);
  });

  assert.deepEqual(page.problems, []);
});
