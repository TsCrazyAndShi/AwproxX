'use strict';
/** Websites inside AWprox in a real Chrome (public/ax/), with AWprox's own address and with one for websites. Local websites only. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { openLab } = require('./awx-lab');
const { chrome, sleep } = require('./panic-helpers');

const options = { skip: chrome ? false : 'no Chrome found', timeout: 120000 };
const js = (body) => ({ type: 'text/javascript', body });
const dot = () => ({ type: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>' });

let away = true; // a website that does not answer
let arrived = () => {}; // called when somebody asks for "/moved-on"
const PAGES = {
  '/': () => '<h1>start</h1><a id="blank" target="_blank" href="/second">new tab</a> <a id="top" target="_top" href="/second">top</a> <a id="picture" href="/picture.svg">picture</a>',
  '/second': () => '<h1>second</h1>',
  // "../" above the front page, <base>, a form in a web component, a link in a drawing.
  '/edge': () => `<base href="/deep/"><div id="part"></div><svg width="50" height="20"><a href="/drawn"><rect width="50" height="20"/></a></svg><script>
    const root = document.getElementById('part').attachShadow({ mode: 'closed' }); root.innerHTML = '<form method="post" action="/sent"><button name="how" value="post">go</button></form>'; window.send = () => root.querySelector('button').click();
    window.result = []; const next = document.createElement('a'); next.href = 'login'; result.push(next.href); window.follow = () => { location.href = 'login'; };
    fetch('../../two/data').then((r) => r.text()).then((t) => result.push(t));</script>`,
  '/hash': () => '<base href="/deep/"><h1>hash</h1>',
  // One address from the top of the site, and one next to the page: they take different ways through the engine.
  '/blink': () => `<script>const there = []; const tell = (what) => { there.push(what); if (there.length === 2) result = there.join(); };</script>${['/blinked.svg', 'blinking.svg'].map((src) => `<img src="${src}" onload="tell('loaded')" onerror="tell('lost')">`).join('')}`,
  '/blinked.svg': dot, '/blinking.svg': dot,
  '/moved-file': () => ({ status: 302, headers: { location: '/get?moved' }, body: '' }),
  '/members': (req) => (req.headers.authorization === `Basic ${Buffer.from('ann:pass').toString('base64')}` ? '<h1>members</h1>' : { status: 401, headers: { 'www-authenticate': 'Basic realm="Members"' }, body: '<h1>refused</h1>' }),
  '/two/data': () => ({ type: 'text/plain', body: 'above the top' }),
  '/deep/login': () => '<h1>deep login</h1>',
  '/drawn': () => '<h1>drawn</h1>',
  '/sent': (req) => `<h1>${req.method} sent</h1>`,
  '//two/slashes': () => '<script>window.result = [location.pathname, document.URL]; fetch("//" + location.host + "//two/data").then((r) => r.text()).then((t) => result.push(t));</script>',
  '//two/data': () => ({ type: 'text/plain', body: 'its own' }),
  // Files the browser saves: one that says so, one it could not show, and one a link asks to save.
  '/files': () => '<a id="said" href="/get?1">a</a> <a id="zip" href="/some%20thing.zip">b</a> <a id="save" href="/picture.svg" download="mine.svg">c</a>',
  '/get': () => ({ type: 'text/plain', body: 'text', headers: { 'content-disposition': "attachment; filename=\"plain.txt\"; filename*=UTF-8''r%C3%A9sum%C3%A9.txt" } }),
  '/some%20thing.zip': () => ({ type: 'application/zip', body: 'PK' }),
  '/kinds': () => `<script>const hosts = [];</script>${['kind.*?next', '/kind.*?top'].map((u) => `<link rel="stylesheet" href="${u.replace('*', 'css')}"><script src="${u.replace('*', 'js')}"></script><img src="${u.replace('*', 'svg')}">`).join('')}<script>Promise.all(['kind.txt?next', '/kind.txt?top'].map((u) => fetch(u))).then(() => { result = hosts.join(); });</script>`,
  '/kind.css': () => ({ type: 'text/css', body: 'p{color:red}' }), '/kind.js': () => js('hosts.push(location.host);'), '/kind.svg': dot, '/kind.txt': () => ({ type: 'text/plain', body: 'text' }),
  '/nothing': () => ({ status: 204, body: '' }),
  '/moved-on': () => { arrived(); return '<h1>moved on</h1>'; },
  '/away': (req) => { if (away) req.socket.destroy(); return '<h1>here again</h1>'; },
  '/picture.svg': () => ({ type: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>' }),
  // What a page sees of itself.
  '/me': () => `<button id="b" onclick="this.value = location.host">b</button><script>
    const a = document.createElement('a'); a.href = '/x/y?q';
    document.cookie = 'mine=1'; localStorage.setItem('theme', 'dark'); localStorage.color = 'red';
    document.getElementById('b').click();
    window.result = { host: location.host, path: location.pathname, origin: window.origin, url: document.URL, domain: document.domain, a: a.href, aPath: a.pathname, base: document.baseURI, handler: document.getElementById('b').value,
      top: top === self, parent: parent === window, frame: window.frameElement, cookie: document.cookie, keys: Object.keys(localStorage).sort().join(), indirect: (0, eval)('location.hostname'), made: new Function('return location.origin')() };
  </script>`,
  '/other': () => `<script>window.result = { theme: localStorage.getItem('theme'), count: localStorage.length, cookie: document.cookie }; localStorage.clear();</script>`,
  // Frames talking to each other, each from another site.
  '/talk': (req) => `<iframe id="f" src="${new URL(req.url, 'http://x').searchParams.get('to')}/child"></iframe><script>
    window.got = []; const f = document.getElementById('f');
    addEventListener('message', (e) => {
      got.push([e.data.say, e.source === f.contentWindow, e.origin]);
      if (e.data.say === 'hello') { e.source.postMessage({ say: 'wrong site' }, 'https://elsewhere.test'); const c = new MessageChannel(); c.port1.onmessage = (m) => got.push(['port ' + m.data]); e.source.postMessage({ say: 'answer' }, e.origin, [c.port2]); }
      if (e.data.say === 'heard') window.result = { got, heard: e.data.heard };
    });
  </script>`,
  '/child': () => `<script>
    const heard = [];
    addEventListener('message', (e) => { heard.push([e.data.say, e.source === parent, e.origin, e.ports.length]); e.ports[0]?.postMessage('works'); setTimeout(() => parent.postMessage({ say: 'heard', heard }, '*'), 50); });
    parent.postMessage({ say: 'hello' }, '*');
  </script>`,
  // Frames a page makes itself.
  '/frames': () => `<body><script>
    window.result = {}; const done = {}; window.tell = (k, v) => { done[k] = v; if (Object.keys(done).length === 5) window.result.done = done; };
    const page = (k) => '<p>x</p><img src="/dot.png?' + k + '"><script>parent.tell("' + k + '", [location.protocol, document.baseURI, parent.location.host].join(" "))<\\/script>';
    const add = () => document.body.appendChild(document.createElement('iframe'));
    const w = add(); w.contentDocument.open(); w.contentDocument.write(page('written')); w.contentDocument.close();
    add().srcdoc = page('srcdoc');
    add().src = URL.createObjectURL(new Blob([page('blob')], { type: 'text/html' }));
    const s = add(); const el = s.contentDocument.createElement('script'); el.textContent = 'parent.tell("script", [typeof fetch, parent.location.host].join(" "))'; s.contentDocument.body.append(el);
    add().contentWindow.eval("fetch(URL.createObjectURL(new Blob(['its own file']))).then((r) => r.text()).then((x) => parent.tell('file', x))");
  </script></body>`,
  '/dot.png': () => ({ type: 'image/png', body: 'x' }),
  // Workers.
  '/workers': (req) => `<script>
    window.result = undefined; const got = {}; const want = ['file', 'blob', 'module', 'shared']; const tell = (k) => (e) => { got[k] = e.data; if (want.every((n) => got[n])) window.result = got; };
    new Worker('/worker.js').onmessage = tell('file');
    const code = "importScripts('http://" + location.host + "/part.js'); fetch('http://" + location.host + "/data').then((r) => r.text()).then((d) => postMessage([part, d].join(' ')))";
    new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))).onmessage = tell('blob');
    new Worker('/module.js', { type: 'module' }).onmessage = tell('module');
    const s = new SharedWorker('/shared.js'); s.port.onmessage = tell('shared'); s.port.start();
  </script>`,
  '/worker.js': () => js(`importScripts('/part.js'); const ws = new WebSocket('ws://' + location.host + '/ws'); ws.onopen = () => ws.send('hi'); ws.onmessage = (e) => fetch('/data').then((r) => r.text()).then((d) => postMessage([part, d, e.data, location.host].join(' ')));`),
  '/part.js': () => js('self.part = "part " + location.protocol;'),
  '/module.js': () => js(`import { word } from './word.js'; postMessage(word + ' ' + location.pathname);`),
  '/word.js': () => js('export const word = "module";'),
  '/shared.js': () => js('onconnect = (e) => e.ports[0].postMessage("shared " + location.host);'),
  '/data': () => ({ type: 'text/plain', body: 'data' }),
  // An address for relative links on the page plus a frame: it froze AWprox once.
  '/base': (req) => `<!doctype html><html><head><base href="http://${req.headers.host}/deep/"><title>base</title></head><body><a id="a" href="x">x</a><iframe src="http://${req.headers.host}/second"></iframe><script>document.body.append(document.createElement('iframe')); window.result = { a: document.getElementById('a').href };</script></body></html>`,
  // A frame that may not count as the site's own (no worker, no storage).
  '/sandboxed': () => '<iframe sandbox="allow-scripts" src="/inner"></iframe><script>addEventListener("message", (e) => { window.result = e.data; });</script>',
  '/inner': () => '<img id="i" src="/picture.svg"><script src="/inner.js"></script>',
  '/inner.js': () => js('let kept; try { kept = Boolean(localStorage); } catch (e) { kept = e.name; } onload = () => parent.postMessage({ host: location.host, picture: document.getElementById("i").naturalWidth, kept }, "*");'),
  // A sign-in window: it tells the page that opened it.
  '/login': () => '<h1>login</h1><script>opener.postMessage("signed in", "*")</script>',
  '/popup': (req) => `<script>addEventListener('message', (e) => { window.said = [e.data, e.source === window.w, e.origin]; });</script><button id="p" onclick="window.w = window.open('${new URL(req.url, 'http://x').searchParams.get('to')}/login')">open</button>` + '<button id="e" onclick="const w = window.open(\'\'); w.document.write(\'<title>written</title><script>opener.result = [location.href, opener.location.host].join()<\\/script>\'); w.document.close()">empty</button>',
};

for (const own of [false, true]) {
  test(`websites in AWprox ${own ? 'at an address of their own' : 'on AWprox\'s own address'}`, options, async (t) => {
    const lab = await openLab(t, { own, pages: PAGES });
    const { A, B, tab, open, result, until, frameOf } = lab;
    const host = new URL(A).host;

    await t.test('a page sees its own address, storage and cookies, and no frame around it', async () => {
      const { url, ...me } = await result(await open(`${A}/me`));
      assert.equal(url, `${A}/me`);
      assert.deepEqual(me, { host, path: '/me', origin: A, domain: '127.0.0.1', a: `${A}/x/y?q`, aPath: '/x/y', base: `${A}/me`, handler: host, top: true, parent: true, frame: null, cookie: 'mine=1', keys: 'color,theme', indirect: me.indirect, made: me.made });
      await tab.evaluate(() => localStorage.setItem('awx.test.keep', 'mine'));
      assert.deepEqual(await result(await open(`${B}/other`)), { theme: null, count: 0, cookie: '' });
      assert.equal(await tab.evaluate(() => localStorage.getItem('awx.test.keep')), 'mine', 'a site that clears its storage leaves the rest alone');
      const again = await open(`${A}/me`);
      assert.equal(await again.evaluate(() => localStorage.theme), 'dark');
      assert.equal(await again.evaluate(() => document.requestStorageAccess().then(() => 'open', (e) => e.message)), 'open', 'what it keeps is never closed to it');
    });

    await t.test('a path that starts with two slashes is a path', async () => {
      const f = await open(`${A}//two/slashes`);
      assert.deepEqual(await until(() => f.evaluate(() => window.result.length === 3 && window.result), 'the page reports'), ['//two/slashes', `${A}//two/slashes`, 'its own']);
    });

    await t.test('odd addresses, forms in web components and links in drawings lead where the site means', async () => {
      const f = await open(`${A}/edge`);
      assert.deepEqual(await until(() => f.evaluate(() => window.result.length === 2 && window.result), 'the page reports'), [`${A}/deep/login`, 'above the top']);
      for (const [how, to, title] of [[() => window.send(), '/sent', 'POST sent'], [() => window.follow(), '/deep/login', 'deep login'], [() => document.querySelector('svg a').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })), '/drawn', 'drawn']]) {
        const page = await open(`${A}/edge`);
        await page.evaluate(how);
        assert.equal(await (await frameOf(`${A}${to}`)).evaluate(() => document.querySelector('h1').textContent), title);
      }
    });

    await t.test('a move to another place on the page does not load it again', async () => {
      const loads = (path) => lab.seen.filter((s) => s.path === path).length;
      const f = await open(`${A}/hash`);
      const was = loads('/hash');
      await f.evaluate(() => { window.mark = 1; const l = window.$awxL(location); l.hash = 'a'; l.hash = ''; l.replace(`${l.href.split('#')[0]}#tab2`); });
      await sleep(400);
      assert.deepEqual([await f.evaluate(() => [window.mark, window.$awxL(location).href]), loads('/hash')], [[1, `${A}/hash#tab2`], was], 'also with a <base>');
      const g = await open(`${A}/second`);
      const before = loads('/second');
      await g.evaluate(() => { window.mark = 2; window.$awxL(location).href = '#'; });
      await sleep(400);
      assert.deepEqual([await g.evaluate(() => window.mark), loads('/second')], [2, before]);
      assert.deepEqual(await g.evaluate(() => ['cookieStore', 'WebTransport', 'WebSocketStream', 'fetchLater', 'IdentityCredential'].filter((k) => k in window)), [], 'what is off is not there');
    });

    await t.test('a site that asks for a name and password in the browser\'s own window (HTTP Basic) gets them', async () => {
      await tab.authenticate({ username: 'ann', password: 'pass' });
      // The browser loads such a page itself, and then once more with the engine's worker.
      try { await open(`${A}/members`); await until(async () => (await (await frameOf(`${A}/members`)).evaluate(() => document.querySelector('h1').textContent).catch(() => '')) === 'members', 'the page behind it'); } finally { await tab.authenticate(null); }
    });

    await t.test('the remote browser takes the place of an open page', async () => {
      await open(`${A}/second`);
      await tab.evaluate(async () => {
        (await import('/js/core/prefs.js')).prefs.set('proxy.remoteUrl', `${location.origin}/none?u={url}`);
        const b = window.__awproxBrowser; b.active.remote = true; b.loadUrl(b.active, b.active.url);
      });
      await sleep(600);
      const at = await tab.evaluate(() => window.__awproxBrowser.active.iframe.getAttribute('src'));
      assert.match(at, /^\/remote\?url=/);
      assert.ok(tab.frames().some((f) => f.url().includes('/remote?url=')), 'it shows');
      assert.ok(!lab.seen.some((s) => s.path.startsWith('/remote')), 'the website is not asked for it');
      const back = await tab.evaluate(async () => { (await import('/js/core/prefs.js')).prefs.reset(['proxy.remoteUrl']); const b = window.__awproxBrowser; b.active.remote = false; return b.active.url; });
      await open(back);
    });

    await t.test('messages between frames of different sites say who sends them, and only reach the site they are for', async () => {
      const r = await result(await open(`${A}/talk?to=${encodeURIComponent(B)}`));
      assert.deepEqual(r.got, [['hello', true, B], ['port works'], ['heard', true, B]]);
      assert.deepEqual(r.heard, [['answer', true, A, 1]]);
    });

    await t.test('frames a page writes itself run their scripts, know the site and load through the engine', async () => {
      const f = await open(`${A}/frames`);
      const { done } = await until(() => f.evaluate(() => window.result.done && window.result), 'all five frames');
      assert.equal(done.file, 'its own file', 'a file the page made (blob:) has no engine address');
      assert.equal(done.written.split(' ').at(-1), host);
      assert.equal(done.srcdoc.split(' ').at(-1), host);
      assert.equal(done.blob.split(' ').at(-1), host);
      assert.equal(done.script, `function ${host}`);
      for (const k of ['written', 'srcdoc']) await until(() => lab.seen.some((s) => s.path === `/dot.png?${k}`), `the picture in the ${k} frame`);
    });

    await t.test('wherever a file lies, the site hears what it is for, and a script reads the site\'s address', async () => {
      assert.equal(await result(await open(`${A}/kinds`)), `${host},${host}`);
      const heard = (way) => lab.seen.filter((s) => s.path.startsWith('/kind.') && s.path.endsWith(way)).map((s) => `${/\w+(?=\?)/.exec(s.path)} ${s.headers['sec-fetch-dest']} ${s.headers['sec-fetch-mode']}`).sort();
      const kinds = ['css style no-cors', 'js script no-cors', 'svg image no-cors', 'txt empty cors'];
      assert.deepEqual([heard('?next'), heard('?top')], [kinds, kinds]);
    });

    await t.test('workers of every kind run, with the site\'s address, its files and WebSockets', async () => {
      const r = await result(await open(`${A}/workers`));
      assert.deepEqual(r, { file: `part http: data hi ${host}`, blob: r.blob, module: 'module /module.js', shared: `shared ${host}` });
      assert.match(r.blob, /^part \w+: data$/);
    });

    await t.test('a page with <base> and frames opens, and AWprox does not freeze', async () => {
      assert.deepEqual(await result(await open(`${A}/base`)), { a: `${A}/deep/x` });
      assert.equal(await tab.evaluate(() => 1 + 1), 2);
    });

    await t.test('a sandboxed frame loads its script and picture', async () => {
      assert.deepEqual(await result(await open(`${A}/sandboxed`)), { host, picture: 9, kept: 'SecurityError' });
    });

    await t.test('a link for a new tab opens one in AWprox, and _top stays in the tab', async () => {
      const f = await open(`${A}/`);
      const count = () => tab.evaluate(() => window.__awproxBrowser.tabs.length);
      const before = await count();
      await f.click('#blank');
      await until(async () => (await count()) === before + 1, 'a new tab');
      await frameOf(`${A}/second`);
      const again = await open(`${A}/`);
      await again.click('#top');
      await until(async () => (await lab.omni()) === `${A}/second`, 'the same tab went on');
      assert.equal(await count(), before + 1);
    });

    await t.test('a picture opened by a link: the address follows, loading ends, and Back returns', async () => {
      const f = await open(`${A}/`);
      await f.click('#picture');
      await until(async () => (await lab.omni()) === `${A}/picture.svg`, 'the address of the picture');
      assert.equal(await tab.evaluate(() => window.__awproxBrowser.active.loading), false);
      await tab.click('[aria-label="Back"]');
      await until(async () => (await lab.omni()) === `${A}/`, 'back on the page');
    });

    await t.test('every page of the browser itself opens by its address', async () => {
      const names = await tab.evaluate(async () => Object.keys((await import('/js/proxy/browser-pages.js')).INTERNAL_TITLES));
      assert.ok(names.includes('about') && names.length > 5);
      for (const name of names) assert.equal(await tab.evaluate((n) => { window.__awproxBrowser.navigate(`awprox://${n}`); return window.__awproxBrowser.active.internal; }, name), name);
    });

    const onScreen = (f, label) => until(() => f.evaluate(() => document.querySelector('h1').getClientRects().length), label, 2000);
    await t.test('a website opened from one of AWprox\'s own pages is not left blank', async () => {
      for (let i = 0; i < 12; i++) {
        const url = `${A}/${i % 2 ? '' : 'second'}`;
        await tab.evaluate(() => window.__awproxBrowser.navigate('awprox://about')); // the page's frame is out of view
        await sleep(40);
        // In view again at once, but Chrome hears of it some ms later, while it is getting the page ready.
        await tab.evaluate((u, ms) => { window.__awproxBrowser.navigate(u); const end = performance.now() + ms; while (performance.now() < end); }, url, (i % 4) * 5);
        await onScreen(await frameOf(url), `page ${i}`);
      }
    });

    await t.test('a page that arrives just as its tab comes back into view is not left blank', async () => {
      for (let i = 0; i < 9; i++) {
        const f = await open(`${A}/`);
        const id = await tab.evaluate(() => { const b = window.__awproxBrowser; const was = b.active.id; b.newTab({ activate: true }); return was; });
        await sleep(40);
        const asked = new Promise((r) => { arrived = r; });
        await f.evaluate(() => { setTimeout(() => { const a = document.createElement('a'); a.href = '/moved-on'; document.body.append(a); a.click(); }); });
        await asked;
        await sleep((i % 3) * 3);
        await tab.evaluate((x) => { const b = window.__awproxBrowser; const { id: other } = b.active; b.activate(x); b.closeTab(other); }, id);
        await onScreen(await frameOf(`${A}/moved-on`), `page ${i}`);
      }
    });

    await t.test('a file to save is listed under Downloads, and the tab is as it was', async () => {
      const listed = () => tab.evaluate(async () => (await import('/js/proxy/library.js')).downloads.all().map((d) => `${d.name} ${new URL(d.url).pathname}`).reverse());
      const state = () => tab.evaluate(() => { const { url, loading, internal } = window.__awproxBrowser.active; return { url, loading, internal }; });
      const f = await open(`${A}/files`);
      const want = [];
      for (const [id, line] of [['said', 'résumé.txt /get'], ['zip', 'some thing.zip /some%20thing.zip'], ['save', 'mine.svg /picture.svg']]) {
        want.push(line);
        await f.click(`#${id}`);
        await until(async () => (await listed()).length === want.length, `${id} is listed`);
      }
      assert.deepEqual(await listed(), want);
      assert.deepEqual(await state(), { url: `${A}/files`, loading: false, internal: null });
      // Typed into the address bar: over a page, which stays, and in a new tab, where nothing was.
      await tab.evaluate((u) => window.__awproxBrowser.navigate(u), `${A}/get?2`);
      const stays = () => until(async () => { const s = await state(); return s.url === `${A}/files` && !s.loading; }, 'the page is still there');
      await stays();
      for (const url of [`${A}/nothing`, 'https://doubleclick.net/']) { await tab.evaluate((u) => window.__awproxBrowser.navigate(u), url); await stays(); } // a site with nothing to say, and an address the ad blocker stops
      await tab.evaluate((u) => window.__awproxBrowser.newTab({ url: u }), `${A}/get?3`);
      await until(async () => { const s = await state(); return s.internal === 'newtab' && !s.loading; }, 'a new tab again');
      const [onScreen, behind] = await tab.evaluate((u) => { const b = window.__awproxBrowser; const was = b.activeId; const { id } = b.newTab({ url: u }); b.activate(was); return [was, id]; }, `${A}/get?4`);
      assert.deepEqual(await until(() => tab.evaluate((id) => { const b = window.__awproxBrowser; const t = b.tabs.find((x) => x.id === id); return !t.loading && t.internal && [b.activeId, t.internal]; }, behind), 'a file opened in a tab nobody looks at'), [onScreen, 'newtab'], 'the tab on screen stays');
      await tab.evaluate((u) => window.__awproxBrowser.newTab({ url: u }), `${A}/moved-file`);
      await until(async () => { const s = await state(); return s.internal === 'newtab' && !s.loading; }, 'also when the file was somewhere else');
      const all = (await listed()).length;
      await tab.evaluate((u) => window.__awproxBrowser.newTab({ url: u, incognito: true }), `${A}/get?secret`);
      await until(async () => { const s = await state(); return s.internal === 'newtab' && !s.loading; }, 'incognito');
      assert.equal((await listed()).length, all, 'of an incognito tab nothing is kept');
      await tab.evaluate(() => { const b = window.__awproxBrowser; b.closeTab(b.active.id); });
    });

    await t.test('Ctrl+Shift+R loads a page without the worker: it loads once more, with it, and only once', async () => {
      const page = await lab.browser.newPage();
      await page.goto((await open(`${A}/second`)).url());
      const cdp = await page.createCDPSession();
      for (const time of ['first', 'second']) {
        await page.evaluate(() => { window.before = true; });
        await cdp.send('Page.reload', { ignoreCache: true });
        await until(() => page.evaluate(() => !window.before && document.readyState === 'complete' && performance.getEntriesByType('navigation')[0].workerStart > 0), `the worker has it, the ${time} time`, 4000);
        assert.deepEqual(await page.evaluate(() => Object.keys(sessionStorage)), [], 'the site sees nothing of it');
      }
      // What a form was answered with is not loaded once more: the browser would send the form again.
      await page.goto((await open(`${A}/edge`)).url());
      const sent = () => lab.seen.filter((s) => s.path === '/sent').length; const first = sent();
      await Promise.all([page.waitForNavigation(), page.evaluate(() => window.send())]);
      await cdp.send('Page.reload', { ignoreCache: true });
      await sleep(1000);
      assert.deepEqual([sent() - first, await page.evaluate(() => document.querySelector('h1').textContent)], [2, 'POST sent'], 'by the visitor, and by the visitor once more');
      await page.goto((await open(`${A}/second`)).url());
      await page.setBypassServiceWorker(true); // a browser that never lets the worker have it
      const asked = () => lab.seen.filter((s) => s.path === '/second').length; const before = asked();
      await page.reload();
      await sleep(1000);
      assert.ok(asked() - before <= 2, `loaded ${asked() - before} times`);
      await page.close();
    });

    await t.test('a site that does not answer: AWprox says so, and Try again opens it once it does', async () => {
      away = true;
      const f = await open(`${A}/away`);
      assert.match(await f.evaluate(() => document.body.innerText), /could not be reached \(it closed the connection/);
      away = false;
      await f.click('button');
      await until(async () => (await (await frameOf(`${A}/away`)).evaluate(() => document.querySelector('h1').textContent)) === 'here again', 'the page');
    });

    await t.test('the last word of a page that is gone when it arrives still counts', async () => {
      await open(`${A}/second`);
      const id = await until(() => tab.evaluate(async (u) => [...(await import('/js/proxy/runtime.js')).runtime.frames].find((x) => x.page?.url === u)?.page.id, `${A}/second`), 'the page is known');
      const next = (who, url) => tab.evaluate(async (i, u, page) => {
        const { runtime } = await import('/js/proxy/runtime.js');
        window.dispatchEvent(new MessageEvent('message', { origin: runtime.web, data: { awx: 'next', id: i, url: u } })); // Chrome names no sender then
        return [...runtime.frames].find((x) => x.page?.url === page).next;
      }, who, url, `${A}/second`);
      assert.equal(await next('somebody', `${A}/wrong`), `${A}/second`, 'not from anybody');
      assert.equal(await next(id, `${A}/picture.svg`), `${A}/picture.svg`);
      const sent = await tab.evaluate(async () => { const got = new Promise((r) => { addEventListener('message', (e) => { if (e.data?.awx === 'next') r(e.data.id); }); }); window.__awproxBrowser.active.frame.send({ do: 'reload' }); return got; });
      assert.equal(sent, id, 'and pages do say who they are');
    });

    await t.test('AWprox shortcuts and the panic key work while a page has the keyboard', async () => {
      await tab.evaluate(async () => (await import('/js/core/prefs.js')).prefs.set('panic.config', { on: true, combo: 'Alt+Shift+KeyX', action: 'hide' }));
      const f = await open(`${A}/`);
      await f.click('h1');
      const count = () => tab.evaluate(() => window.__awproxBrowser.tabs.length);
      const before = await count();
      await tab.keyboard.down('Alt'); await tab.keyboard.press('KeyT'); await tab.keyboard.up('Alt');
      await until(async () => (await count()) === before + 1, 'Alt+T');
      await (await open(`${A}/second`)).click('h1');
      await tab.keyboard.down('Alt'); await tab.keyboard.down('Shift'); await tab.keyboard.press('KeyX'); await tab.keyboard.up('Shift'); await tab.keyboard.up('Alt');
      await until(() => tab.evaluate(() => Boolean(document.getElementById('awx-panic'))), 'the screen is hidden');
      await tab.evaluate(async () => (await import('/js/core/panic.js')).showScreen());
    });

    await t.test('a page nobody is using cannot press AWprox\'s shortcuts', async () => {
      const f = await open(`${A}/second`);
      await tab.evaluate(() => window.__awproxBrowser.newTab({}));
      const count = () => tab.evaluate(() => window.__awproxBrowser.tabs.length);
      const before = await count();
      await f.evaluate(() => { for (let i = 0; i < 3; i++) window['parent'].postMessage({ awx: 'key', key: 'w', code: 'KeyW', altKey: true }, '*'); });
      await sleep(400);
      assert.equal(await count(), before);
      await tab.evaluate(() => { const b = window.__awproxBrowser; b.closeTab(b.active.id); });
    });

    await t.test('popups stay in the engine, an empty one too', async () => {
      const f = await open(`${A}/popup?to=${encodeURIComponent(B)}`);
      const [popup] = await Promise.all([new Promise((r) => { tab.once('popup', r); }), f.click('#p')]);
      await until(async () => popup.url().startsWith(`${lab.web}/ax/~`) && (await popup.evaluate(() => document.querySelector('h1')?.textContent)) === 'login', 'the popup shows the page');
      assert.deepEqual(await until(() => f.evaluate(() => window.said), 'the popup reaches the page that opened it'), ['signed in', true, B]);
      await popup.close();
      const [empty] = await Promise.all([new Promise((r) => { tab.once('popup', r); }), f.click('#e')]);
      assert.equal(await result(f), `${A}/popup?to=${encodeURIComponent(B)},${host}`, 'a written window takes the address of the page that wrote it, as in any browser');
      await empty.close();
    });

    if (own) await t.test('AWprox itself is out of a website\'s reach', async () => {
      const f = await open(`${A}/second`);
      const reach = await f.evaluate(async () => { const w = window.__awx && Object.getPrototypeOf(window) && window.parent; const out = {}; try { out.page = Boolean(w.document.body); } catch (e) { out.page = e.name; } try { out.keys = Object.keys(w.localStorage).length; } catch (e) { out.keys = e.name; } return out; });
      assert.deepEqual(reach, { page: 'SecurityError', keys: 'SecurityError' });
      const status = async (path, init) => (await fetch(`${lab.srv.base}${path}`, { ...init, headers: { ...init?.headers } })).status;
      assert.equal(await status('/api/auth/me'), 200, 'AWprox answers at its own address');
      const asWeb = (path, method = 'GET') => new Promise((resolve) => { require('node:http').request({ port: lab.srv.port, host: '127.0.0.1', path, method, headers: { host: new URL(lab.web).host } }, (res) => { res.resume(); resolve(res.statusCode); }).end(); });
      for (const path of ['/', '/api/auth/me', '/api/proxy/ticket', '/js/proxy/runtime.js', '/socket.io/?EIO=4&transport=polling']) assert.ok([403, 404].includes(await asWeb(path)), path);
    });

    await t.test("a line that drops for a moment (a school's Wi-Fi) costs no page and no file", async () => {
      const first = new Map(); // address -> when it was asked for the first time: all of its requests are cut off until 0.3 seconds later
      const cut = (req) => {
        const [name] = /\/blink(?:(?:ed|ing)\.svg)?$/.exec(req.url) || [];
        if (!name) return;
        if (!first.has(name)) first.set(name, Date.now());
        if (Date.now() - first.get(name) < 300) req.socket.destroy();
      };
      lab.srv.app.server.prependListener('request', cut);
      try { assert.equal(await result(await open(`${A}/blink`)), 'loaded,loaded'); } finally { lab.srv.app.server.off('request', cut); }
      assert.equal(first.size, 3);
    });

    await t.test('with "clear when closing" what websites kept is gone the moment AWprox closes', async () => {
      const f = await open(`${A}/second`);
      await f.evaluate(() => { document.cookie = 'mine=1; path=/'; localStorage.kept = 'x'; });
      const signs = async () => (await tab.cookies(`${lab.web}/ax/~x/`)).find((c) => c.name === 'awx_axg')?.value;
      const before = await signs();
      await tab.evaluate(async () => { (await import('/js/core/prefs.js')).prefs.set('privacy.clearOnExit', true); });
      await sleep(200);
      await tab.goto('about:blank');
      assert.ok((await signs()) && (await signs()) !== before, 'every site cookie is left behind');
    });

    assert.deepEqual(lab.problems, []);
    assert.deepEqual(lab.strayed, []);
    await sleep(0);
  });
}
