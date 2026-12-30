'use strict';
/**
 * AWprox OS as an operating system: desktop icons, the Terminal working on the file system, Task Manager,
 * and the proxy browser staying at /awprox. Needs Chrome or Edge; skipped otherwise.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { startTestServer, gotoApp, contrastOf } = require('./helpers');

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

  await t.test('links, labels and warnings are readable on light backgrounds, whatever the accent color', async () => {
    const page = await open('/os');
    await page.evaluate(`window.contrastOf = ${contrastOf}`);
    const weak = await page.evaluate(() => {
      const root = document.documentElement; const out = [];
      const accents = [...document.styleSheets].flatMap((s) => [...s.cssRules]).map((r) => /data-accent="(\w+)"/.exec(r.selectorText)?.[1]).filter(Boolean);
      const box = document.body.appendChild(document.createElement('div'));
      box.innerHTML = '<a>link</a><p style="color:var(--text-2)">second</p><p style="color:var(--text-3)">third</p><span class="set-req">needs</span><button class="btn btn-danger">erase</button><button class="btn btn-primary">go</button><b class="os-badge">3</b><b class="os-cal-d today">22</b>' + ['accent', 'ok', 'warn', 'err', 'info'].map((k) => `<span class="chip ${k}">${k}</span>`).join('');
      // The button again, as it looks under the mouse.
      document.head.append(Object.assign(document.createElement('style'), { textContent: [...document.styleSheets].flatMap((s) => [...s.cssRules]).filter((r) => /btn-primary:hover/.test(r.selectorText)).map((r) => r.cssText.replaceAll(':hover', '.hovered')).join('\n') }));
      box.insertAdjacentHTML('beforeend', '<button class="btn btn-primary hovered">go</button>');
      root.dataset.theme = 'light';
      for (const accent of new Set(accents)) for (const ground of ['--bg-1', '--bg-2', '--win-bg']) { // the last: a window, see-through, over a black wallpaper
        root.dataset.accent = accent; box.style.background = `var(${ground})`;
        for (const e of box.children) {
          if (ground === '--win-bg' && !/^[AP]$/.test(e.tagName)) continue;
          const contrast = window.contrastOf(e, '#000', getComputedStyle(box).backgroundColor);
          if (contrast < 4.45) out.push(`${e.className || e.textContent} on ${ground} with ${accent}: ${contrast.toFixed(1)}`);
        }
      }
      return { accents: new Set(accents).size, out };
    });
    assert.ok(weak.accents >= 10, 'every accent color was tried');
    assert.deepEqual(weak.out, []);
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
    const run = async (cmd) => { await page.type('.term-input', cmd); await page.keyboard.press('Enter'); };
    const text = () => page.evaluate(() => document.querySelector('.term-out').innerText);
    /** Types a line and waits for its whole answer: a string is all of it, a pattern is somewhere in it. */
    const gives = async (cmd, want, why) => {
      const n = await page.evaluate(() => document.querySelectorAll('.term-row').length);
      await run(cmd);
      let got;
      for (let i = 0; i < 80; i++) {
        got = await page.evaluate((k) => [...document.querySelectorAll('.term-row')].slice(k + 1).map((e) => e.innerText).join('\n'), n);
        if (typeof want === 'string' ? got === want : want.test(got)) return;
        await sleep(100);
      }
      assert.equal(got, want, why || cmd);
    };
    await run('mkdir Desktop/Games');
    await run('echo hello world > Desktop/hi.txt');
    await gives('cat Desktop/hi.txt', 'hello world');
    await page.waitForFunction(() => [...document.querySelectorAll('.dicon-label')].some((e) => e.textContent === 'hi.txt') && [...document.querySelectorAll('.dicon-label')].some((e) => e.textContent === 'Games'));
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('.dicon')].find((d) => d.textContent === 'hi.txt').querySelector('img')?.getAttribute('src')), '/img/apps/file.webp', 'files on the desktop show a page picture');
    await gives('rm Desktop', /protected/);
    await gives('nonsense', /command not found/);
    await run('open calculator');
    await page.waitForFunction(() => window.__os.desktop.wm.byApp('calculator').length === 1);
    await gives('ps', /calculator/);
    await run('kill calculator');
    await page.waitForFunction(() => window.__os.desktop.wm.byApp('calculator').length === 0);
    await run('theme crimson');
    await page.waitForFunction(() => document.documentElement.dataset.accent === 'crimson');
    // The shell: pipes, > and >> from any command, && (stops after a failure) and ; (goes on), and text tools.
    await gives('echo b > Desktop/abc.txt && echo a >> Desktop/abc.txt; echo c >> Desktop/abc.txt; echo done', 'done');
    await gives('cat Desktop/abc.txt | sort', 'a\nb\nc');
    await gives('cat Desktop/abc.txt|sort -r|head -n 2', 'c\nb');
    await gives('grep -v b Desktop/abc.txt | wc -l', '2');
    await gives('grep -i A Desktop/abc.txt', 'a');
    await gives('ls Desktop > Desktop/list.txt && cat Desktop/list.txt | grep abc', 'abc.txt');
    await gives('cat nothing.txt && echo no; echo yes', 'nothing.txt: no such file or directory\nyes');
    await gives('echo "a | b; c > d"', 'a | b; c > d', 'quoted operators are text');
    await gives('find / -name "*.txt" | grep abc', '/Desktop/abc.txt');
    await gives('tree Desktop', /^\/Desktop\n(.*\n)*[├└]── abc\.txt/);
    await gives('calc (1 + 2) * 3^2', '27');
    await gives('!!', 'calc (1 + 2) * 3^2\n27', 'repeats the last command');
    await gives('calc 2 +', /Missing value|Incomplete/);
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

  await t.test('a name confirmed with Enter is asked for once', async () => {
    const page = await open('/os');
    await page.evaluate(() => window.__os.desktop.launch('files'));
    const names = () => page.$$eval('.wm-win.active .fm-name', (e) => e.map((x) => x.textContent).filter((n) => /^Trip/.test(n)));
    for (const want of [['Trip'], ['Trip', 'Trip (2)']]) {
      await page.waitForSelector('.wm-win.active [aria-label="New folder"]', { visible: true });
      await sleep(300);
      await page.click('.wm-win.active [aria-label="New folder"]');
      await page.waitForFunction(() => document.activeElement.matches('.modal input'), { timeout: 5000 });
      await page.$eval('.modal input', (e) => e.select());
      await page.keyboard.type('Trip');
      await page.keyboard.press('Enter');
      await page.waitForFunction((n) => [...document.querySelectorAll('.wm-win.active .fm-name')].filter((e) => /^Trip/.test(e.textContent)).length === n, { timeout: 8000 }, want.length); // saving takes a moment on a busy computer
      await sleep(500);
      assert.deepEqual([await names(), await page.$$eval('.modal', (e) => e.length)], [want, 0]);
    }
    await page.close();
  });

  await t.test('Files keeps every file picked at once', async () => {
    const page = await open('/os');
    await page.evaluate(() => window.__os.desktop.launch('files'));
    await (await page.waitForSelector('.wm-win.active .fm input[type=file]')).uploadFile(__filename, require.resolve('./helpers'));
    await page.waitForFunction(() => ['os-ui.test.js', 'helpers.js'].every((n) => [...document.querySelectorAll('.wm-win.active .fm-name')].some((e) => e.textContent === n)), { timeout: 5000 });
    await page.close();
  });

  await t.test('a PDF in Files shows: Chrome has no viewer in a sandboxed frame', async () => {
    const page = await open('/os');
    await page.evaluate(async () => {
      const { vfs } = await import('/js/os/vfs.js'); await vfs.init();
      window.__os.openFile(await vfs.writeFile('root', 'letter.pdf', new Blob(['%PDF-1.4'], { type: 'application/x-pdf' })));
    });
    await page.waitForSelector('.vw iframe', { timeout: 5000 });
    assert.deepEqual(await page.$eval('.vw iframe', async (f) => [f.hasAttribute('sandbox'), (await fetch(f.src)).headers.get('content-type')]), [false, 'application/pdf'], 'and nothing else than a PDF can be in there');
    await page.close();
  });

  await t.test('without your own wallpaper the standard one is back', async () => {
    const page = await open('/os');
    const now = await page.evaluate(async () => {
      const { prefs } = await import('/js/core/prefs.js'); const standard = prefs.get('wallpaper.id');
      const c = document.createElement('canvas'); c.width = c.height = 9;
      const { saveCustomWallpaper } = await import('/js/os/wallpapers.js');
      await saveCustomWallpaper(new File([await new Promise((r) => { c.toBlob(r); })], 'mine.png', { type: 'image/png' }));
      prefs.set('wallpaper.id', 'custom');
      window.__os.desktop.launch('settings', { category: 'wallpaper' });
      const find = () => [...document.querySelectorAll('.wm-win.active button')].find((b) => b.textContent === 'Remove my image');
      for (let i = 0; i < 100 && !find(); i++) await new Promise((r) => { setTimeout(r, 50); });
      find().click();
      for (let i = 0; i < 100 && prefs.get('wallpaper.id') === 'custom'; i++) await new Promise((r) => { setTimeout(r, 50); });
      return { standard, back: prefs.get('wallpaper.id') };
    });
    assert.equal(now.back, now.standard);
    await page.close();
  });

  await t.test('a locked desktop does not hear its shortcuts', async () => {
    const page = await open('/os');
    const apps = () => page.evaluate(() => [window.__os.desktop.wm.list.map((w) => w.appId).join(), Boolean(document.querySelector('.os-l-panel'))]);
    await page.evaluate(() => { window.__os.desktop.launch('notes'); });
    await page.waitForSelector('.wm-win.shown');
    const before = await apps();
    await page.evaluate(() => { window.__os.lock(); });
    await page.waitForSelector('.lock', { visible: true });
    for (const key of ['Space', 'Digit2', 'KeyW']) { await page.keyboard.down('Alt'); await page.keyboard.press(key); await page.keyboard.up('Alt'); }
    await sleep(700);
    assert.deepEqual(await apps(), before);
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
    const press = async (label) => (await page.waitForSelector(`${win} [aria-label="${label}"]`)).click(); // the label changes a moment after full screen does
    // The window fills the display; its title bar steps aside and comes back when the pointer reaches the top edge.
    await press('Full screen');
    await page.waitForFunction(() => document.fullscreenElement?.classList.contains('wm-win'), { timeout: 5000 });
    assert.deepEqual(await page.evaluate(() => { const r = document.fullscreenElement.getBoundingClientRect(); return [r.width, r.height]; }), [1280, 800]);
    await bar(false);
    await page.mouse.move(640, 2);
    await bar(true);
    await press('Exit full screen');
    await page.waitForFunction(() => !document.fullscreenElement, { timeout: 5000 });
    // A browser that refuses full screen (iPhone, some managed devices): the window covers the whole page, taskbar too.
    await page.evaluate(() => { window.realFs = Element.prototype.requestFullscreen; Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('refused')); });
    await press('Full screen');
    const covers = () => page.evaluate((w) => { const el = document.querySelector(w); const r = el.getBoundingClientRect(); return [r.width, r.height, el.contains(document.elementFromPoint(640, 790))]; }, win);
    await page.waitForFunction((w) => document.querySelector(w).classList.contains('fs-page'), { timeout: 5000 }, win);
    assert.deepEqual(await covers(), [1280, 800, true], 'over the taskbar');
    await page.keyboard.press('Escape');
    await page.waitForFunction((w) => !document.querySelector(w).classList.contains('fs-page'), { timeout: 5000 }, win);
    assert.equal((await covers())[2], false, 'the taskbar is on top again');
    // The browser's full screen shows above any page layer, so the panic screen and the lock screen leave it first.
    await page.evaluate(() => { Element.prototype.requestFullscreen = window.realFs; });
    for (const cover of [() => import('/js/core/panic.js').then((m) => m.hideScreen()), () => { window.__os.lock(); }]) {
      await press('Full screen');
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
