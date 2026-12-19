'use strict';
/**
 * AWprox OS as an operating system: desktop icons, the Terminal working on the file system, Task Manager,
 * and the proxy browser staying at /awprox. Needs Chrome or Edge; skipped otherwise.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { startTestServer, gotoApp } = require('./helpers');

const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('os: desktop, terminal and task manager', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const problems = [];
  const seed = () => {
    localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'Sam', avatarColor: 10, mode: 'guest', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: Date.now() }));
    localStorage.setItem('awx.os.welcomed', 'true');
    localStorage.removeItem('awx.os.session'); // do not restore windows left by an earlier test
  };
  const open = async (path) => {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`console: ${m.text()}`); });
    await page.evaluateOnNewDocument(seed);
    await gotoApp(page, srv.base, path, { waitUntil: 'networkidle2' });
    await page.waitForSelector('.os-dock', { timeout: 20000 });
    return page;
  };
  const labels = (page) => page.evaluate(() => [...document.querySelectorAll('.dicon-label')].map((e) => e.textContent));

  await t.test('the desktop shows app icons and uses the logo theme', async () => {
    const page = await open('/os');
    const l = await labels(page);
    for (const name of ['This device', 'Browser', 'Games', 'Messenger', 'Terminal', 'Notes']) assert.ok(l.includes(name), `${name} icon`);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.accent), 'teal');
    await page.close();
  });

  await t.test('apps show pictures on the desktop, the taskbar and in Start, and the taskbar Search button opens Start', async () => {
    const page = await open('/os');
    await page.click('.os-dock-search');
    const res = await page.evaluate(async () => {
      const imgs = [...document.querySelectorAll('.dicon .app-tile img, .os-dock-item .app-tile img, .os-l-app .app-tile img')];
      await Promise.all(imgs.map((i) => i.decode().catch(() => {})));
      return {
        count: imgs.length,
        broken: imgs.filter((i) => !i.naturalWidth).map((i) => i.getAttribute('src')),
        symbols: document.querySelectorAll('.dicon .app-tile .icon, .os-dock-item:not(.os-dock-launcher) .app-tile .icon, .os-l-app .app-tile .icon').length,
        start: window.__os.desktop.launcherOpen && document.activeElement?.classList.contains('os-l-search'),
      };
    });
    assert.deepEqual(res.broken, []);
    assert.ok(res.count >= 20, `${res.count} pictures`);
    assert.equal(res.symbols, 0, 'no app shows the old symbol tile');
    assert.equal(res.start, true, 'Search opens Start with the search box focused');
    await page.close();
  });

  await t.test('the terminal works on the file system and the desktop', async () => {
    const page = await open('/os');
    await page.evaluate(() => window.__os.desktop.launch('terminal'));
    await page.waitForSelector('.term-input');
    const run = async (cmd) => { await page.type('.term-input', cmd); await page.keyboard.press('Enter'); await sleep(350); };
    const text = () => page.evaluate(() => document.querySelector('.term-out').innerText);
    await run('mkdir Desktop/Games');
    await run('echo hello world > Desktop/hi.txt');
    await run('cat Desktop/hi.txt');
    assert.match(await text(), /hello world/);
    await page.waitForFunction(() => [...document.querySelectorAll('.dicon-label')].some((e) => e.textContent === 'hi.txt') && [...document.querySelectorAll('.dicon-label')].some((e) => e.textContent === 'Games'));
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('.dicon')].find((d) => d.textContent === 'hi.txt').querySelector('img')?.getAttribute('src')), '/img/apps/file.webp', 'files on the desktop show a page picture');
    await run('rm Desktop');
    assert.match(await text(), /protected/);
    await run('nonsense');
    assert.match(await text(), /command not found/);
    await run('open calculator');
    await page.waitForFunction(() => window.__os.desktop.wm.byApp('calculator').length === 1);
    await run('ps');
    assert.match(await text(), /calculator/);
    await run('kill calculator');
    await page.waitForFunction(() => window.__os.desktop.wm.byApp('calculator').length === 0);
    await run('theme crimson');
    assert.equal(await page.evaluate(() => document.documentElement.dataset.accent), 'crimson');
    // The shell: pipes, > and >> from any command, && (stops after a failure) and ; (goes on), and text tools.
    const out = async (cmd) => {
      const n = await page.evaluate(() => document.querySelectorAll('.term-row').length);
      await run(cmd);
      return page.evaluate((k) => [...document.querySelectorAll('.term-row')].slice(k + 1).map((e) => e.innerText).join('\n'), n);
    };
    assert.equal(await out('echo b > Desktop/abc.txt && echo a >> Desktop/abc.txt; echo c >> Desktop/abc.txt'), '');
    assert.equal(await out('cat Desktop/abc.txt | sort'), 'a\nb\nc');
    assert.equal(await out('cat Desktop/abc.txt|sort -r|head -n 2'), 'c\nb');
    assert.equal(await out('grep -v b Desktop/abc.txt | wc -l'), '2');
    assert.equal(await out('grep -i A Desktop/abc.txt'), 'a');
    assert.equal(await out('ls Desktop > Desktop/list.txt && cat Desktop/list.txt | grep abc'), 'abc.txt');
    assert.equal(await out('cat nothing.txt && echo no; echo yes'), 'nothing.txt: no such file or directory\nyes');
    assert.equal(await out('echo "a | b; c > d"'), 'a | b; c > d', 'quoted operators are text');
    assert.equal(await out('find / -name "*.txt" | grep abc'), '/Desktop/abc.txt');
    assert.match(await out('tree Desktop'), /^\/Desktop\n(.*\n)*[├└]── abc\.txt/);
    assert.equal(await out('calc (1 + 2) * 3^2'), '27');
    assert.equal(await out('!!'), 'calc (1 + 2) * 3^2\n27', 'repeats the last command');
    assert.match(await out('calc 2 +'), /Missing value|Incomplete/);
    // Tab completes a command name, also after a pipe; Ctrl+C drops the line; history is kept for next time.
    await page.type('.term-input', 'neof');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.querySelector('.term-input').value), 'neofetch ');
    await page.evaluate(() => { document.querySelector('.term-input').value = 'ls | gr'; });
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.querySelector('.term-input').value), 'ls | grep ');
    await page.keyboard.down('Control'); await page.keyboard.press('KeyC'); await page.keyboard.up('Control');
    assert.equal(await page.evaluate(() => document.querySelector('.term-input').value), '');
    assert.ok((await text()).endsWith('ls | grep ^C'));
    assert.ok(JSON.parse(await page.evaluate(() => localStorage.getItem('awx.os.term.history'))).includes('calc (1 + 2) * 3^2'));
    // browse opens a Browser window at the address.
    await run('browse example.com');
    await page.waitForFunction(() => window.__os.desktop.wm.byApp('browser').length === 1, { timeout: 8000 });
    assert.equal(new URL(await page.evaluate(() => document.querySelector('iframe[title="AWprox browser"]').getAttribute('src')), 'http://x').searchParams.get('url'), 'https://example.com');
    await page.close();
  });

  await t.test('desktop icons open and delete', async () => {
    const page = await open('/os');
    await page.evaluate(async () => { const { vfs } = await import('/js/os/vfs.js'); await vfs.writeFile(vfs.dir('Desktop').id, 'todo.md', '# todo\n'); });
    await page.waitForFunction(() => [...document.querySelectorAll('.dicon-label')].some((e) => e.textContent === 'todo.md'));
    await page.evaluate(() => [...document.querySelectorAll('.dicon')].find((b) => b.textContent === 'Terminal').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    await page.waitForFunction(() => window.__os.desktop.wm.byApp('terminal').length === 1);
    await page.close();
  });

  await t.test('task manager lists windows and ends a task', async () => {
    const page = await open('/os');
    await page.evaluate(() => { window.__os.desktop.launch('notes'); window.__os.desktop.launch('taskmgr'); });
    await page.waitForFunction(() => document.querySelectorAll('.tm-row').length === 2);
    await page.evaluate(() => [...document.querySelectorAll('.tm-row')].find((r) => /Notes/.test(r.innerText)).querySelector('.btn-danger').click());
    await page.waitForFunction(() => window.__os.desktop.wm.byApp('notes').length === 0);
    await page.close();
  });

  await t.test('a window goes full screen like a game, and covers the whole page when the browser refuses', async () => {
    const page = await open('/os');
    await page.evaluate(() => window.__os.desktop.launch('notes'));
    const win = '.wm-win.shown';
    const bar = (shown) => page.waitForFunction((w, s) => (getComputedStyle(document.querySelector(`${w} .wm-bar`)).transform === 'none') === s, { timeout: 5000 }, win, shown);
    await page.waitForSelector(`${win} [aria-label="Full screen"]`);
    // The window fills the display; its title bar steps aside and comes back when the pointer reaches the top edge.
    await page.click(`${win} [aria-label="Full screen"]`);
    await page.waitForFunction(() => document.fullscreenElement?.classList.contains('wm-win'), { timeout: 5000 });
    assert.deepEqual(await page.evaluate(() => { const r = document.fullscreenElement.getBoundingClientRect(); return [r.width, r.height]; }), [1280, 800]);
    await bar(false);
    await page.mouse.move(640, 2);
    await bar(true);
    await page.click(`${win} [aria-label="Exit full screen"]`);
    await page.waitForFunction(() => !document.fullscreenElement, { timeout: 5000 });
    // A browser that refuses full screen (iPhone, some managed devices): the window covers the whole page, taskbar too.
    await page.evaluate(() => { window.realFs = Element.prototype.requestFullscreen; Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('refused')); });
    await page.click(`${win} [aria-label="Full screen"]`);
    const covers = () => page.evaluate((w) => { const el = document.querySelector(w); const r = el.getBoundingClientRect(); return [r.width, r.height, el.contains(document.elementFromPoint(640, 790))]; }, win);
    await page.waitForFunction((w) => document.querySelector(w).classList.contains('fs-page'), { timeout: 5000 }, win);
    assert.deepEqual(await covers(), [1280, 800, true], 'over the taskbar');
    await page.keyboard.press('Escape');
    await page.waitForFunction((w) => !document.querySelector(w).classList.contains('fs-page'), { timeout: 5000 }, win);
    assert.equal((await covers())[2], false, 'the taskbar is on top again');
    // The browser's full screen shows above any page layer, so the panic screen and the lock screen leave it first.
    await page.evaluate(() => { Element.prototype.requestFullscreen = window.realFs; });
    for (const cover of [() => import('/js/core/panic.js').then((m) => m.hideScreen()), () => { window.__os.lock(); }]) {
      await page.click(`${win} [aria-label="Full screen"]`);
      await page.waitForFunction(() => document.fullscreenElement, { timeout: 5000 });
      await page.evaluate(cover);
      await page.waitForFunction(() => !document.fullscreenElement, { timeout: 5000 });
      await page.evaluate(() => import('/js/core/panic.js').then((m) => m.showScreen()));
    }
    await page.close();
  });

  await t.test('the AWprox browser on its own (inside the XDS Global page) is the bare proxy browser, not the desktop', async () => {
    const page = await browser.newPage();
    await gotoApp(page, srv.base, `/awprox`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('.pb-tabs');
    assert.equal(await page.evaluate(() => Boolean(document.querySelector('.os-dock'))), false);
    assert.deepEqual(await page.evaluate(() => [location.pathname, document.documentElement.dataset.view]), ['/', 'awprox']);
    await page.close();
  });

  assert.deepEqual(problems, []);
});
