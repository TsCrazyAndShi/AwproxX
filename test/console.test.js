'use strict';
/**
 * The startup console (public/js/os/console.js, console-cmds.js, shell.js): it opens with a key while AWprox OS starts, edits the startup
 * settings with checks, looks at the network and the server, never changes the server, and does not get around the PIN. Needs Chrome or Edge.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { osServer, chrome, sleep } = require('./os-helpers');
const { staffServer } = require('./staff-helpers');

test('AWprox OS startup console', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const { srv, people, make } = await staffServer(t, {}, { SMTP_URL: 'smtp://user:hunter2-secret@mail.example.com' });
  await make('olive', 'owner'); await make('mira');
  const { open } = await osServer(t, { server: srv });
  const cookies = (who) => [...people[who].c.jar];
  /** Types a line and gives back what it printed, and who answered. `quiet`: a line that prints nothing. */
  const run = async (page, line, { quiet = false } = {}) => {
    const n = await page.evaluate(() => document.querySelector('.term-out').childElementCount);
    await page.$eval('.term-input', (e) => { e.value = ''; });
    await page.type('.term-input', line);
    await page.keyboard.press('Enter');
    await page.waitForFunction((k) => { const c = document.querySelector('.term-out'); return !c || c.childElementCount > k; }, { timeout: 8000 }, n + (quiet ? 0 : 1));
    await sleep(80);
    return page.evaluate((k) => { const all = [...document.querySelector('.term-out').children].slice(k + 1); return { text: all.filter((e) => !e.classList.contains('term-tag')).map((e) => e.innerText).join('\n'), from: all.filter((e) => e.classList.contains('term-tag')).map((e) => e.textContent) }; }, n);
  };
  const pref = (page, id) => page.evaluate((i) => JSON.parse(localStorage.getItem('awx.prefs.v1'))[i], id);

  await t.test('Esc while it starts opens the console, "boot" goes on to the desktop', async () => {
    const page = await open({ prefs: { 'startup.boot': true }, wait: '.boot-hint' });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.con .term-tag.server');
    const said = await page.$eval('.term-out', (e) => e.innerText);
    assert.match(said, /Starting the file system/, 'how this start went');
    assert.match(said, /Startup settings: nothing wrong/);
    assert.equal(await page.evaluate(() => Boolean(window.__os.desktop)), false, 'the desktop has not started');
    await page.type('.term-input', 'boot'); await page.keyboard.press('Enter');
    await page.waitForSelector('.os-dock');
    await page.waitForFunction(() => document.getElementById('os-layer').hidden);
    assert.equal(await page.evaluate(() => localStorage.getItem('awx.os.boot.pending')), null);
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('startup settings: listed, changed, refused with what is allowed, reset, and kept', async () => {
    const page = await open({ address: '/os?console=1', wait: '.con .term-tag.server' });
    let r = await run(page, 'config');
    assert.deepEqual(r.from, ['This browser']);
    assert.match(r.text, /boot\.animation\s+off\s+changed/);
    assert.match(r.text, /proxy\.through\s+direct/);
    r = await run(page, 'config set boot.windows off');
    assert.equal(r.text, 'boot.windows = off');
    assert.equal(await pref(page, 'startup.restoreSession'), false);
    assert.equal((await run(page, 'config set boot.windows perhaps')).text, 'boot.windows can be: on | off');
    assert.match((await run(page, 'config set lock.minutes 7')).text, /0 \| 1 \| 5 \| 15 \| 30/);
    assert.match((await run(page, 'config set proxy.test-url ftp://x')).text, /http/);
    assert.match((await run(page, 'config set boot.apps notes, nonsense')).text, /no app called "nonsense"/);
    assert.equal((await run(page, 'config set boot.apps notes, files')).text, 'boot.apps = notes, files');
    assert.match((await run(page, 'config set __proto__ on')).text, /not a startup setting/);
    assert.match((await run(page, 'config set proxy.through tor')).text, /proxy\.through = tor\nIt cannot work right now: Sign in to use Tor\./);
    assert.match((await run(page, 'config check')).text, /proxy\.through is tor, but: Sign in to use Tor\..*config set proxy\.through direct/);
    r = await run(page, 'pqc example.com');
    assert.match(r.text, /asking would go around Tor/);
    assert.ok(!r.from.includes('Server'), 'the server was not asked');
    assert.match((await run(page, 'config reset proxy.through')).text, /proxy\.through = direct/);
    assert.match((await run(page, 'config check')).text, /nothing wrong/);
    assert.match((await run(page, 'config reset')).text, /config reset all/, 'asks before it puts everything back');
    await run(page, 'config reset all');
    assert.deepEqual([await pref(page, 'startup.restoreSession'), await pref(page, 'startup.apps'), await pref(page, 'startup.boot')], [true, [], true]);
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('"config edit": nothing is saved while a line is wrong', async () => {
    const page = await open({ address: '/os?console=1', wait: '.con .term-tag.server' });
    await page.type('.term-input', 'config edit'); await page.keyboard.press('Enter');
    await page.waitForSelector('.term-edit textarea');
    const edit = (from, to) => page.$eval('.term-edit textarea', (e, a, b) => { if (!e.value.includes(a)) throw new Error(e.value); e.value = e.value.replace(a, b); }, from, to);
    assert.match(await page.$eval('.term-edit textarea', (e) => e.value), /^boot\.animation = off\s+# on \| off$/m);
    await edit('boot.windows = on', 'boot.windows = off'); await edit('lock.minutes = 0', 'lock.minutes = soon');
    const save = () => page.evaluate(() => [...document.querySelectorAll('.term-edit button')].find((b) => b.textContent === 'Save').click());
    await save();
    assert.match(await page.$eval('.term-edit .err', (e) => e.textContent), /^Line 13: lock\.minutes can be/);
    assert.notEqual(await pref(page, 'startup.restoreSession'), false, 'nothing saved yet');
    await edit('lock.minutes = soon', 'lock.minutes = 15');
    await save();
    await page.waitForFunction(() => !document.querySelector('.term-edit'));
    assert.deepEqual([await pref(page, 'startup.restoreSession'), await pref(page, 'security.lockMinutes')], [false, '15']);
    await page.close();
  });

  await t.test('history, Tab and pipes work as in the Terminal, and the history is shared with it', async () => {
    const page = await open({ address: '/os?console=1', wait: '.con .term-tag.server' });
    await run(page, 'echo one');
    await page.keyboard.press('ArrowUp');
    assert.equal(await page.$eval('.term-input', (e) => e.value), 'echo one');
    const tab = async (typed) => { await page.$eval('.term-input', (e, v) => { e.value = v; }, typed); await page.keyboard.press('Tab'); return page.$eval('.term-input', (e) => e.value); };
    assert.equal(await tab('conf'), 'config ');
    assert.equal(await tab('config set boot.an'), 'config set boot.animation ');
    assert.equal(await tab('proxy through i'), 'proxy through i2p ');
    assert.equal((await run(page, 'config list | grep boot | wc -l')).text, '4');
    await run(page, 'config list > Documents/startup.txt', { quiet: true });
    assert.match((await run(page, 'cat Documents/startup.txt | head -n 1')).text, /boot\.animation/);
    await page.evaluate(() => { document.querySelector('.con-head .btn-primary').click(); });
    await page.waitForSelector('.os-dock');
    await page.launch('terminal');
    await page.waitForSelector('.wm-win .term-row');
    await page.keyboard.press('ArrowUp');
    assert.match(await page.$eval('.wm-win .term-input', (e) => e.value), /startup\.txt/);
    assert.match((await run(page, 'config get proxy.through')).text, /proxy\.through = direct/, 'the same commands are in the Terminal');
    await page.close();
  });

  await t.test('network and proxy: real answers, each marked with who gave it', async () => {
    const page = await open({ address: '/os?console=1', wait: '.con .term-tag.server' });
    let r = await run(page, 'net');
    assert.deepEqual(r.from, ['This browser', 'Server']);
    assert.match(r.text, /Online\s+yes[\s\S]*Your address\s+127\.0\.0\.1 \(IPv4\)[\s\S]*Answers in\s+\d+ ms/);
    assert.match((await run(page, 'net ping 2')).text, /^1 {2}\d+ ms\n2 {2}\d+ ms\nfastest \d+ ms/);
    r = await run(page, 'proxy');
    assert.match(r.text, /Goes through\s+direct[\s\S]*Proxy\s+on\s+Tor\s+not set up\s+I2P\s+not set up\s+Post-quantum\s+hybrid/);
    assert.match((await run(page, 'tor on')).text, /Sign in to use Tor/);
    assert.match((await run(page, 'pqc')).text, /AWprox to websites:\s+hybrid mode/);
    assert.match((await run(page, 'pqc localhost')).text, /Refused/, 'the server\'s own network stays out of reach');
    await page.close();
  });

  await t.test('the server is only looked at: a page never installs a package, and only the owner sees its setup', async () => {
    const page = await open({ address: '/os?console=1', wait: '.con .term-tag.server', cookies: cookies('mira'), profile: { mode: 'account' } });
    for (const line of ['npm install left-pad', 'npm rm express', 'npm run cli']) {
      const r = await run(page, line);
      assert.match(r.text, /never installs or removes them.*npm run cli -- npm/, line);
    }
    for (const line of ['npm', 'npm list', 'db', 'server']) assert.match((await run(page, line)).text, /Only the owner may see this/, line);
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('.con-side h2')].some((e) => e.textContent === 'Server')), false);
    await page.close();
    const own = await open({ address: '/os?console=1', wait: '.con .term-tag.server', cookies: cookies('olive'), profile: { mode: 'account' } });
    let r = await run(own, 'npm');
    assert.deepEqual(r.from, ['Server']);
    assert.match(r.text, /Node\.js v\d+[\s\S]*express\s+\d+\.\d+/);
    assert.match((await run(own, 'db')).text, /ok {4}Answers[\s\S]*ok {4}Writes and reads/);
    r = await run(own, 'server');
    assert.match(r.text, /SMTP_URL\s+\(set, not shown\)/);
    assert.doesNotMatch(await own.$eval('.term-out', (e) => e.innerText), /hunter2-secret/);
    assert.deepEqual(own.problems, []);
    await own.close();
  });

  await t.test('with a PIN the console asks for it first', async () => {
    const page = await open();
    await page.evaluate(async () => { await (await import('/js/os/profile.js')).profile.setPin('2468'); (await import('/js/core/prefs.js')).prefs.set('startup.console', 'always'); });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.lock-pin');
    assert.equal(await page.$('.con'), null);
    await page.type('.lock-pin', '2468'); await page.keyboard.press('Enter');
    await page.waitForSelector('.con .term-tag.server');
    assert.equal(await page.$('.lock'), null);
    await page.close();
  });

  await t.test('over the desktop: Esc goes back, and locking puts the lock screen above it', async () => {
    const page = await open();
    await page.evaluate(() => { window.__os.console(); });
    await page.waitForSelector('.con .term-tag.server');
    await page.evaluate(() => { window.__os.lock(); });
    await page.waitForSelector('.lock');
    await page.evaluate(() => document.querySelector('.lock-open').click());
    await page.waitForFunction(() => !document.querySelector('.lock') && document.querySelector('.con'));
    await page.focus('.term-input');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => document.getElementById('os-layer').hidden && !document.querySelector('.con'));
    assert.equal(await page.evaluate(() => document.getElementById('os-desktop').inert), false, 'the desktop can be used again');
    await page.close();
  });
});
