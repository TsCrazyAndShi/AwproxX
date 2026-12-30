'use strict';
/** The owner's IDE in AWprox OS (public/js/os/apps/ide.js): the lock, files, saving, search and terminal. Works on a folder of its own. Needs Chrome or Edge. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startTestServer, client } = require('./helpers');
const { osServer, chrome, sleep } = require('./os-helpers');
const { hashPassword } = require('../server/auth/passwords');

const PASSWORD = 'Sturdy-Pass-Phrase-42';
const PASSCODE = '4711 owner';

test('the IDE', { skip: chrome ? false : 'no Chrome found', timeout: 180_000 }, async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'awx-ide-')));
  const file = (name) => path.join(root, name);
  fs.mkdirSync(file('server'));
  fs.writeFileSync(file('server/hello.js'), "'use strict';\nconst greeting = 'hello';\nconsole.log(greeting);\n");
  fs.writeFileSync(file('notes.md'), '# Notes\n');
  const clock = { ahead: 0 };
  const srv = await startTestServer({ PROXY_SUBDOMAIN: 'web' }, { ideRoot: root, ideNow: () => Date.now() + clock.ahead });
  t.after(async () => { await srv.stop(); for (let i = 0; i < 20; i++) { try { fs.rmSync(root, { recursive: true, force: true }); break; } catch { await sleep(200); } } });
  const { db, auth } = srv.app.ctx;
  const person = async (username, role, passcode = '') => {
    const c = client(srv.base);
    const { user } = (await c.post('/api/auth/signup', { username, password: PASSWORD })).json;
    await db.run('UPDATE users SET role = ?, passcode_hash = ? WHERE id = ?', [role, passcode && await hashPassword(passcode, { N: 1024 }), user.id]);
    auth.sessions.forget(user.id);
    return [...c.jar];
  };
  const boss = await person('boss', 'owner', PASSCODE);
  const base = `http://localhost:${srv.port}`; // the websites' own address is web.localhost
  const { open } = await osServer(t, { server: { ...srv, base } });
  const inIde = (page, fn, ...args) => page.evaluate(fn, ...args);
  const shows = (page, sel, text) => page.waitForFunction((s, x) => [...document.querySelectorAll(s)].some((e) => e.offsetParent && e.textContent.includes(x)), { timeout: 15000 }, sel, text);
  const unlock = async (page, code = PASSCODE) => { await page.waitForFunction(() => document.activeElement?.matches('.ide-card input')); await page.keyboard.type(code); await page.keyboard.press('Enter'); };
  const look = async (page, name) => { if (process.env.IDE_SHOTS) await page.screenshot({ path: path.join(process.env.IDE_SHOTS, `${name}.png`) }); };

  await t.test('only an owner has it, and one without a passcode is told how to get one', async () => {
    const helper = await open({ cookies: await person('helper', 'coowner') });
    await sleep(500);
    assert.equal(await inIde(helper, async () => (await import('/js/os/apps.js')).APP_BY_ID.has('ide')), false);
    await helper.close();
    const second = await open({ cookies: await person('second', 'owner') });
    await second.launch('ide');
    await shows(second, '.ide-command', 'npm run passcode -- second');
    assert.equal(await second.$('.ide-card input'), null, 'nothing to type into');
    await look(second, 'no-passcode');
    await second.close();
  });

  const page = await open({ cookies: boss });
  const keys = [];
  page.on('response', async (r) => { if (/ide\/unlock$/.test(r.url()) && r.ok()) keys.push((await r.json()).key); });
  await page.launch('ide');

  const read = (name) => fs.readFileSync(file(name), 'utf8');
  const value = () => inIde(page, () => window.ace.edit(document.querySelector('.ide-editor')).getValue());
  const press = (label) => inIde(page, (x) => [...document.querySelectorAll('.ide-bar button')].find((b) => b.textContent === x).click(), label);
  const atEnd = async () => { await page.click('.ace_content'); await page.chord('Control', 'End'); };
  const dot = () => page.$('.ide-tab.on .ide-dot').then(Boolean);
  const until = async (fn, what) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await sleep(100); } assert.fail(what); };

  await t.test('locked until the passcode is right', async () => {
    await page.waitForSelector('.ide-card input');
    await inIde(page, async () => (await import('/js/core/auth.js')).auth.emit('change')); // a new picture or name, say
    await sleep(300);
    assert.doesNotMatch(await page.$eval('.ide-card', (e) => e.textContent), /signed out/, 'nobody did');
    await unlock(page, 'not this one');
    await shows(page, '.ide-card .err', 'not your passcode');
    assert.equal(await inIde(page, () => getComputedStyle(document.querySelector('.ide-in')).visibility), 'hidden');
    await look(page, 'locked');
    await unlock(page);
    await shows(page, '.ide-row', 'notes.md');
    assert.equal(await inIde(page, () => getComputedStyle(document.querySelector('.ide-gate')).display), 'none');
    assert.equal(keys[0]?.length, 43);
    assert.ok(!(await inIde(page, () => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, Object.keys(window), document.documentElement.outerHTML]))).includes(keys[0]), 'the key is written down nowhere');
  });

  await t.test('a file opens with its colors, is changed, and saved with Ctrl+S', async () => {
    await inIde(page, () => [...document.querySelectorAll('.ide-row')].find((b) => b.textContent === 'server').click());
    await shows(page, '.ide-row', 'hello.js');
    await inIde(page, () => [...document.querySelectorAll('.ide-row')].find((b) => b.textContent === 'hello.js').click());
    await shows(page, '.ace_content .ace_string', 'hello');
    await page.keyboard.down('Control'); await page.keyboard.press('End'); await page.keyboard.up('Control');
    await page.keyboard.type('// from the browser');
    await page.waitForSelector('.ide-tab .ide-dot');
    await look(page, 'open');
    await page.chord('Control', 'KeyS');
    await page.waitForFunction(() => !document.querySelector('.ide-tab .ide-dot'));
    assert.match(fs.readFileSync(file('server/hello.js'), 'utf8'), /\/\/ from the browser$/);
  });

  await t.test('what is typed while a save is on its way counts as not saved', async () => {
    await inIde(page, () => { const real = window.fetch; window.__late = (_u, o) => o?.method === 'PUT'; window.fetch = async (u, o) => { const r = await real(u, o); if (window.__late(String(u), o)) await new Promise((x) => { setTimeout(x, 700); }); return r; }; }); // a slow connection, for what `late` names
    await atEnd();
    await page.keyboard.type(' first');
    await page.chord('Control', 'KeyS');
    await page.keyboard.type(' second');
    await sleep(1200);
    assert.match(read('server/hello.js'), /first$/);
    assert.equal(await dot(), true, 'the rest is still to be saved');
    await page.keyboard.type(' third');
    await page.chord('Control', 'KeyS');
    await page.keyboard.type(' fourth');
    await page.chord('Control', 'KeyS'); // before the first has an answer
    await until(() => / fourth$/.test(read('server/hello.js')), 'both are saved, one after the other');
    await until(async () => !await dot(), 'and nothing is left');
    assert.equal(await page.$('.modal'), null, 'it is not somebody else who saved');
    await inIde(page, () => { window.__late = () => false; });
  });

  await t.test('writing without saving counts as use, told to the server once a minute', async () => {
    const told = [];
    page.on('request', (r) => { if (/ide\/here$/.test(r.url())) told.push(r); });
    await inIde(page, () => { const now = Date.now; Date.now = () => now() + 61_000; });
    await atEnd();
    await page.keyboard.type('\n// one');
    await until(() => told.length === 1, 'once');
    await page.keyboard.type(' two three');
    await sleep(300);
    assert.equal(told.length, 1);
    await page.chord('Control', 'KeyS');
    await until(async () => !await dot(), 'saved');
  });

  await t.test('there is one IDE window, and a connection that fails for a moment does not close it', async () => {
    await inIde(page, () => window.__os.desktop.launch('ide', {}, { fresh: true }).then(() => {}));
    assert.deepEqual(await inIde(page, () => [window.__os.desktop.wm.byApp('ide').length, document.querySelectorAll('.ide.open').length]), [1, 1]);
    await inIde(page, () => { const el = document.querySelector('.os-dock-item[data-app="ide"]'); window.__os.desktop.dockMenu(el, 'ide'); });
    await page.waitForSelector('.menu');
    assert.doesNotMatch(await page.$eval('.menu', (e) => e.textContent), /New window/);
    await page.keyboard.press('Escape');
    const offline = await inIde(page, async () => {
      const real = window.fetch;
      window.fetch = (u, o) => (/auth\/me/.test(u) ? Promise.reject(new TypeError('Failed to fetch')) : real(u, o));
      const { auth } = await import('/js/core/auth.js');
      await auth.refresh();
      window.fetch = real;
      return auth.offline;
    });
    assert.equal(offline, true);
    await sleep(300);
    assert.equal((await page.$$('.ide.open')).length, 1, 'nobody signed out');
    await inIde(page, async () => (await import('/js/core/auth.js')).auth.refresh().then(() => {}));
    await sleep(300);
    assert.equal((await page.$$('.ide.open')).length, 1);
  });

  await t.test('what somebody else saved meanwhile is not overwritten without asking', async () => {
    fs.writeFileSync(file('server/hello.js'), 'theirs\n');
    await page.click('.ace_content');
    await page.keyboard.type('mine ');
    await page.chord('Control', 'KeyS');
    await page.waitForSelector('.modal .btn-danger');
    assert.equal(fs.readFileSync(file('server/hello.js'), 'utf8'), 'theirs\n');
    await sleep(100);
    await page.click('.modal .btn-danger');
    for (let i = 0; i < 50 && !/mine/.test(fs.readFileSync(file('server/hello.js'), 'utf8')); i++) await sleep(100);
    assert.match(fs.readFileSync(file('server/hello.js'), 'utf8'), /mine/);
  });

  await t.test('the search finds a line and opens it', async () => {
    await page.click('.ide-side input[type=search]');
    await page.keyboard.type('greeting');
    await page.keyboard.press('Enter');
    await shows(page, '.ide-hit', 'hello.js:2');
    await inIde(page, () => [...document.querySelectorAll('.ide-hit')].find((b) => b.textContent.includes('hello.js:2')).click());
    await page.focus('.ide-side input[type=search]');
    await page.chord('Control', 'KeyA');
    await page.keyboard.press('Backspace');
    await page.waitForFunction(() => document.querySelector('.ide-tree').offsetParent);
  });

  await t.test('a terminal on the server', async () => {
    await inIde(page, () => [...document.querySelectorAll('.ide-bar button')].find((b) => b.textContent === 'Terminal').click());
    await page.waitForSelector('.ide-shell .xterm-rows');
    await sleep(1200);
    await page.keyboard.type(process.platform === 'win32' ? 'echo "sum $(6*7)"' : 'echo "sum $((6*7))"');
    await page.keyboard.press('Enter');
    await shows(page, '.xterm-rows', 'sum 42');
    await look(page, 'terminal');
  });

  await t.test('a terminal goes on behind the lock and is back with the passcode', async () => {
    clock.ahead += 16 * 60_000;
    for (let i = 0; i < 2; i++) await inIde(page, () => document.querySelector('.ide-row').click()); // folds the folder and opens it again, which asks the server
    await page.waitForSelector('.ide-card input');
    assert.equal(await inIde(page, () => getComputedStyle(document.querySelector('.ide-in')).visibility), 'hidden');
    await unlock(page);
    await page.waitForFunction(() => document.querySelector('.ide.open .ide-shell .xterm-rows'));
    await shows(page, '.xterm-rows', 'sum 42');
    await page.click('.ide-shell');
    await page.keyboard.type(process.platform === 'win32' ? 'echo "sum $(9*7)"' : 'echo "sum $((9*7))"');
    await page.keyboard.press('Enter');
    await shows(page, '.xterm-rows', 'sum 63');
  });

  await t.test('a terminal that cannot start says why', async () => {
    const pty = require('@lydell/node-pty');
    const real = pty.spawn;
    pty.spawn = () => { throw new Error('there is no shell here'); };
    await press('Terminal');
    await shows(page, '.toast', 'there is no shell here');
    pty.spawn = real;
    assert.equal((await page.$$('.ide-shell')).length, 1, 'the other one stays');
  });

  await t.test('a renamed folder takes its open files along', async () => {
    await inIde(page, () => { const r = [...document.querySelectorAll('.ide-row')].find((b) => b.textContent === 'server').getBoundingClientRect(); document.elementFromPoint(r.x + 20, r.y + 8).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.x + 20, clientY: r.y + 8 })); });
    await page.waitForSelector('.menu');
    await inIde(page, () => [...document.querySelectorAll('.menu button')].find((b) => b.textContent.includes('Rename')).click());
    await page.waitForFunction(() => document.activeElement?.matches('.modal input'));
    await page.chord('Control', 'KeyA');
    await page.keyboard.type('backend');
    await page.keyboard.press('Enter');
    await until(() => fs.existsSync(file('backend/hello.js')), 'renamed');
    await sleep(300);
    await atEnd();
    await page.keyboard.type('\n// moved');
    await page.chord('Control', 'KeyS');
    await until(() => /moved$/.test(read('backend/hello.js')), 'saved where it is now');
    assert.equal(fs.existsSync(file('server')), false);
  });

  await t.test('signing out closes it at once, and the next person sees nothing of it', async () => {
    assert.equal(await page.$('.ide-gate input'), null, 'the passcode does not stay in the page');
    await page.click('.ace_content');
    await page.keyboard.type('private ');
    const [name, old] = boss[0];
    await inIde(page, async () => { const { auth } = await import('/js/core/auth.js'); await (auth.logout || auth.signOut).call(auth); });
    await page.waitForFunction(() => !document.querySelector('.ide') && !window.__os.desktop.wm.byApp('ide').length);
    const again = client(srv.base); // signing out ended the session: a new one for the same owner
    await again.post('/api/auth/login', { identifier: 'boss', password: PASSWORD });
    await page.setCookie({ name, value: again.jar.get(name) || old, url: base });
    await inIde(page, async () => { const { auth } = await import('/js/core/auth.js'); await auth.refresh(); });
    await page.waitForFunction(async () => (await import('/js/os/apps.js')).APP_BY_ID.has('ide'));
    await page.launch('ide');
    await inIde(page, () => { window.__late = (u) => /ide\/files/.test(u); });
    await unlock(page);
    await page.waitForFunction(() => document.querySelector('.ide.open'));
    assert.match(await value(), /private/, 'the same owner finds it again, before the list of files is there: what is typed at once goes into it');
    await inIde(page, () => { window.__late = () => false; });
    await shows(page, '.ide-row', 'notes.md');
  });

  await t.test('locking hides everything and loses nothing; closing its window ends what runs', async () => {
    await press('Terminal');
    await page.waitForFunction(() => document.querySelector('.ide-shell .xterm-rows'));
    await page.click('.ace_content');
    await page.keyboard.type('unsaved ');
    await inIde(page, () => [...document.querySelectorAll('.ide-bar button')].find((b) => b.textContent === 'Lock').click());
    await page.waitForSelector('.ide-card input');
    assert.equal(await inIde(page, () => getComputedStyle(document.querySelector('.ide-shell')).visibility), 'hidden');
    await unlock(page);
    await page.waitForFunction(() => document.querySelector('.ide.open'));
    assert.ok(await page.$('.ide-shell'), 'the terminal is back');
    assert.match(await inIde(page, () => window.ace.edit(document.querySelector('.ide-editor')).getValue()), /unsaved/);
    await inIde(page, () => { for (const w of window.__os.desktop.wm.byApp('ide')) window.__os.desktop.wm.close(w.id); });
    await until(async () => !srv.app.ctx.io.of('/ide').sockets.size, 'its terminal has ended');
    await page.waitForFunction(() => !document.querySelector('.ide')); // it fades out
    await page.launch('ide');
    await unlock(page);
    await page.waitForSelector('.ide-tab .ide-dot');
    assert.match(await inIde(page, () => window.ace.edit(document.querySelector('.ide-editor')).getValue()), /unsaved/, 'also after its window was closed');
    await page.chord('Control', 'KeyS');
    await until(async () => !await dot(), 'saved');
    await atEnd();
    await page.keyboard.type(' more');
    await until(dot, 'a file of the closed window shows it too when it changes');
    await page.chord('Control', 'KeyS');
    await until(async () => !await dot(), 'saved');
  });

  await t.test('after a reload the open files are there again', async () => {
    await sleep(900); // the desktop writes down what is open
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.ide-card input', { timeout: 30000 });
    await unlock(page);
    await shows(page, '.ide-tab', 'hello.js');
    await until(async () => / more$/.test(await value().catch(() => '')), 'with what was saved');
  });

  assert.deepEqual(page.problems, []);
});
