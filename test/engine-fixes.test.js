'use strict';
/* Engine speed fixes (server/proxy.js ENGINE_FIXES), exact text edits to the packaged engine files:
 *  - Scramjet builds its rewriter once per page instead of on every rewrite.
 *  - Ultraviolet walks script syntax trees without wasted work, calls its listeners directly, and keeps one cookie
 *    database connection. Its rewritten pages and scripts must stay byte-for-byte what the packaged engine makes.
 * The fixed files are what browsers get (plain and pre-compressed), and PROXY_ENGINE_FIXES=false turns them off. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');
const zlib = require('node:zlib');
const { startTestServer, gotoApp } = require('./helpers');
const { chrome, sleep } = require('./panic-helpers');
const { ENGINE_FIXES } = require('../server/proxy');
const { VIEWS, renderView } = require('../server/views');

const ROOT = path.join(__dirname, '..');
const UV_DIST = path.join(ROOT, 'node_modules', '@titaniumnetwork-dev', 'ultraviolet', 'dist');

const get = (base, p, enc = 'identity') => new Promise((resolve, reject) => {
  http.get(base + p, { headers: { 'accept-encoding': enc } }, (res) => {
    const parts = [];
    res.on('data', (c) => parts.push(c));
    res.on('end', () => {
      const body = Buffer.concat(parts);
      resolve({ status: res.statusCode, headers: res.headers, text: (res.headers['content-encoding'] === 'br' ? zlib.brotliDecompressSync(body) : body).toString('utf8') });
    });
  }).on('error', reject);
});

test('Scramjet is served with its rewriter built once, and the switch turns that off', async (t) => {
  const on = await startTestServer({ PROXY_PRECOMPRESS: 'true' });
  const off = await startTestServer({ PROXY_ENGINE_FIXES: 'false' });
  t.after(async () => { await on.stop(); await off.stop(); });
  await on.app.ctx.proxy.whenPrecompressed();

  const plain = await get(on.base, '/scramjet/scramjet.js');
  assert.equal(plain.status, 200);
  assert.match(plain.headers['content-type'], /javascript/);
  assert.ok(plain.text.includes('self.__awxSjReady||'), 'the fixed file');
  assert.ok(!plain.text.includes(';(0,n.QR)({module:new WebAssembly.Module(i)});'), 'no rebuild on every rewrite');

  const br = await get(on.base, '/scramjet/scramjet.js', 'br');
  assert.equal(br.headers['content-encoding'], 'br');
  assert.equal(br.text, plain.text, 'the pre-compressed copy is the fixed file too');

  const original = await get(off.base, '/scramjet/scramjet.js');
  assert.ok(!original.text.includes('__awxSjReady'), 'served exactly as packaged');
  const find = '(0,n.QR)({module:new WebAssembly.Module(i)})';
  assert.equal(plain.text, original.text.replace(find, '(self.__awxSjReady||((0,n.QR)({module:new WebAssembly.Module(i)}),self.__awxSjReady=1))'), 'only that one expression differs');
});

test('Ultraviolet is served with its speed fixes, and the switch turns them off', async (t) => {
  const on = await startTestServer({ PROXY_PRECOMPRESS: 'true' });
  const off = await startTestServer({ PROXY_ENGINE_FIXES: 'false' });
  t.after(async () => { await on.stop(); await off.stop(); });
  await on.app.ctx.proxy.whenPrecompressed();

  const original = await get(off.base, '/uv/uv.bundle.js');
  assert.equal(original.text, fs.readFileSync(path.join(UV_DIST, 'uv.bundle.js'), 'utf8'), 'served exactly as packaged');
  const { edits } = ENGINE_FIXES.find((f) => f.url === '/uv/uv.bundle.js');
  let expected = original.text;
  for (const e of edits) {
    assert.equal(expected.split(e.find).length, 2, 'each edit matches the packaged file exactly once');
    expected = expected.replace(e.find, () => e.replace);
  }
  const plain = await get(on.base, '/uv/uv.bundle.js');
  assert.equal(plain.status, 200);
  assert.equal(plain.text, expected, 'only those edits differ');
  const br = await get(on.base, '/uv/uv.bundle.js', 'br');
  assert.equal(br.headers['content-encoding'], 'br');
  assert.equal(br.text, plain.text, 'the pre-compressed copy is the fixed file too');
});

/** Runs an Ultraviolet bundle the way a browser would and returns a ready rewriter for one page. */
function ultraviolet(source) {
  const noop = () => {};
  const ctx = {
    console: { debug: noop, log: noop, info: noop, warn: noop, error: noop },
    URL, TextEncoder, TextDecoder, atob, btoa, setTimeout, clearTimeout, queueMicrotask, EventTarget, Event,
    navigator: {}, location: new URL('https://proxy.test/'),
    MessagePort: class { postMessage() {} }, WebSocket: class { send() {} }, BroadcastChannel: class {}, SharedWorker: class {},
  };
  ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(source, ctx);
  const UV = ctx.Ultraviolet;
  const uv = new UV({ prefix: '/service/', encodeUrl: UV.codec.xor.encode, decodeUrl: UV.codec.xor.decode });
  uv.meta.base = uv.meta.url = new URL('https://www.example.com/dir/page.html');
  uv.meta.origin = 'https://proxy.test';
  return uv;
}

// Everything Ultraviolet treats specially (location, top, parent, eval, postMessage, computed members, imports,
// its own __uv calls when turning code back), around syntax the walker must get through.
const SCRIPTS = [
  'location.href = "/x"; window.location.assign(a[b]); top.parent.postMessage(m, "*"); document.location = top.location;',
  'var location = 1; function f(location, ...top) { return location + top; } ({ location, eval: 1, top: parent });',
  'eval("1+1"); window.eval(code); x = obj[key][other](1)?.[k]; delete o[k]; o[k]++; --o[j];',
  'import a from "./a.js"; export * from "../b.js"; export { c } from "/c.js"; import("./d.js").then((m) => m);',
  'class A extends B { m() { return super.x + super["y"]; } static #p = 1; get [k]() { return this.#p + this[k]; } }',
  'const re = /ab+c/gi, big = 10n, t = `a${location}b${x[y]}`, s = tag`q${top}`; outer: for (const k in o) { if (k) continue outer; }',
  'async function* g() { for await (const v of s) yield* v[0]; } const o = { a, ...rest, [computed]: location, location() {} };',
  'if (a) { let { location: l = top, ...r } = obj; [x, , y = parent] = arr; } x ||= 1; y ??= z?.w; import.meta.url;',
  'try { throw parent } catch ({ message }) { location.replace(message) } finally { self[name] = eval }',
];
const PAGE = '<!doctype html><html><head><base href="/b/"><script>location.reload(); top[x] = 1</script><style>a{background:url(x.png)}</style>'
  + '<script type="module">import m from "./m.js"; parent.postMessage(m, "*")</script></head><body onload="parent.postMessage(1,\'*\')">'
  + '<a href="/p" style="color:red">x</a><img srcset="a.png 1x, b.png 2x"><iframe srcdoc="<script>top.location=\'/\'</script>"></iframe>'
  + '<form action="/f"><input formaction="/g"></form><script>window[key](location)</script></body></html>';

test('Ultraviolet rewrites scripts and pages exactly as the packaged engine does', { timeout: 120000 }, () => {
  const packaged = fs.readFileSync(path.join(UV_DIST, 'uv.bundle.js'), 'utf8');
  let fixedSource = packaged;
  for (const e of ENGINE_FIXES.find((f) => f.url === '/uv/uv.bundle.js').edits) fixedSource = fixedSource.replace(e.find, () => e.replace);
  assert.notEqual(fixedSource, packaged);
  const before = ultraviolet(packaged);
  const after = ultraviolet(fixedSource);

  const files = [];
  const walk = (dir) => { for (const d of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, d.name); if (d.isDirectory()) walk(p); else if (d.name.endsWith('.js')) files.push(p); } };
  walk(path.join(ROOT, 'public', 'js'));
  files.push(path.join(UV_DIST, 'uv.client.js'), path.join(UV_DIST, 'uv.handler.js'), path.join(ROOT, 'node_modules', '@mercuryworkshop', 'scramjet', 'dist', 'scramjet.js'));
  const scripts = [...SCRIPTS, ...files.map((f) => fs.readFileSync(f, 'utf8'))];

  let changed = 0;
  for (const [i, code] of scripts.entries()) {
    const label = i < SCRIPTS.length ? `sample ${i}` : path.relative(ROOT, files[i - SCRIPTS.length]);
    const rewritten = before.rewriteJS(code);
    assert.equal(after.rewriteJS(code), rewritten, `${label}: rewritten`);
    assert.equal(after.sourceJS(rewritten), before.sourceJS(rewritten), `${label}: turned back`);
    if (rewritten !== code) changed++;
  }
  // A script that fails to parse comes back unchanged from both, which would make this comparison meaningless.
  for (let i = 0; i < SCRIPTS.length; i++) assert.notEqual(before.rewriteJS(SCRIPTS[i]), SCRIPTS[i], `sample ${i} was really rewritten`);
  assert.ok(changed > scripts.length / 2, `most scripts were really rewritten (${changed} of ${scripts.length})`);

  const template = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
  for (const html of [PAGE, ...VIEWS.map((v) => renderView(template, v))]) {
    const page = before.rewriteHtml(html, { document: true, injectHead: [] });
    assert.ok(page.includes('__uv'), 'the page was really rewritten');
    assert.equal(after.rewriteHtml(html, { document: true, injectHead: [] }), page);
  }
});

test('Ultraviolet cookies reach the site, and Clear site data removes them without stalling the next request', { skip: chrome ? false : 'no Chrome found', timeout: 120000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const site = http.createServer((q, s) => {
    if (q.url.startsWith('/echo')) { s.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }); return s.end(q.headers.cookie || ''); }
    s.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store', 'set-cookie': 'a=1; Path=/' });
    return s.end('<!doctype html><title>c</title><p>cookie page</p>');
  });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const srv = await startTestServer({ PROXY_ALLOW_LOOPBACK: 'true', PROXY_ALLOW_PRIVATE: 'true', PROXY_CONNECTIONS_PER_IP: '200' });
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  t.after(async () => { await browser.close(); await srv.stop(); site.close(); });
  const page = await browser.newPage();
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await gotoApp(page, srv.base, `/awprox?engine=ultraviolet`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__awproxBrowser?.ready, { polling: 40, timeout: 30000 });
  await page.evaluate((u) => window.__awproxBrowser.navigate(u), `http://127.0.0.1:${site.address().port}/`);
  await page.waitForFunction(() => { try { return window.__awproxBrowser.active.iframe.contentWindow.document.body.innerText.includes('cookie page'); } catch { return false; } }, { polling: 50, timeout: 20000 });
  const frame = 'window.__awproxBrowser.active.iframe.contentWindow';
  const echo = () => page.evaluate(`Promise.race([${frame}.fetch('/echo').then((r) => r.text()), new Promise((r) => setTimeout(r, 6000, 'TIMED OUT'))])`);
  const until = async (want) => { let seen = ''; for (let i = 0; i < 50 && !want(seen); i++) { seen = await echo(); if (!want(seen)) await sleep(100); } return seen; };

  await page.evaluate(`${frame}.document.cookie = 'b=2; path=/'`);
  const before = await until((s) => s.includes('a=1') && s.includes('b=2'));
  assert.match(before, /a=1/, 'a cookie the site set');
  assert.match(before, /b=2/, 'a cookie the page set');

  await page.evaluate(async () => (await import('/js/proxy/runtime.js')).runtime.clearSiteData());
  const started = Date.now();
  const after = await echo();
  assert.notEqual(after, 'TIMED OUT', 'the first request after clearing was not held up');
  assert.ok(Date.now() - started < 3000, `answered in ${Date.now() - started} ms`);
  assert.doesNotMatch(after, /a=1|b=2/, 'the cookies are gone');

  await page.evaluate(`${frame}.document.cookie = 'c=3; path=/'`);
  assert.match(await until((s) => s.includes('c=3')), /c=3/, 'cookies work again afterwards');
  assert.deepEqual(problems, []);
});
