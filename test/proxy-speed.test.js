'use strict';
/* Server side of the proxy speed work: module preloading, cache headers and DNS settings. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createPreloader } = require('../server/preload');
const { loadConfig } = require('../server/config');
const { startTestServer, client, FRAMED } = require('./helpers');

test('preloader follows static imports and ignores the rest', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awx-preload-'));
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
  write('js/app.js', "import { a } from './a.js';\nimport '/js/side.js';\nexport * from './re.js';\nconst lazy = () => import('./lazy.js');\nimport pkg from 'some-package';\n");
  write('js/a.js', "import { b } from './sub/b.js';\nexport const a = 1;\n");
  write('js/sub/b.js', "import { up } from '../up.js';\nexport const b = up;\n");
  write('js/up.js', 'export const up = 1;\n');
  write('js/side.js', '// side effect only\n');
  write('js/re.js', "export const r = 1; // a comment mentioning import 'nope.js'\n");
  write('js/lazy.js', 'export default 1;\n');
  const p = createPreloader(dir);
  assert.deepEqual(p.graph('/js/app.js').sort(), ['/js/a.js', '/js/app.js', '/js/re.js', '/js/side.js', '/js/sub/b.js', '/js/up.js']);
  const html = p.inject('<html><head><title>x</title></head><body><script type="module" src="/js/app.js"></script></body></html>');
  assert.equal((html.match(/rel="modulepreload"/g) || []).length, 6);
  assert.ok(html.indexOf('modulepreload') < html.indexOf('</head>'));
  assert.ok(!html.includes('lazy.js'), 'dynamic imports stay lazy');
  assert.equal(p.inject('<html><head></head><body>no scripts</body></html>'), '<html><head></head><body>no scripts</body></html>');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('pages ship with preload hints for their module graph', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.stop());
  const c = client(srv.base);
  const html = (await c.get('/awprox', { headers: FRAMED })).text; // as an AWprox OS window loads it
  const hints = [...html.matchAll(/rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]);
  for (const need of ['/js/proxy/app.js', '/js/proxy/runtime.js', '/js/proxy/baremux-transport.js', '/js/core/panic.js']) assert.ok(hints.includes(need), `hint for ${need}`);
  assert.ok(hints.length > 25);
  for (const h of hints) assert.equal((await c.get(h)).status, 200, `${h} exists`);
  assert.ok(!(await c.get('/')).text.includes('/js/proxy/runtime.js'), 'other pages only preload their own modules');
});

test('engine files are cached with stale-while-revalidate and the DNS defaults favour IPv4', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.stop());
  const c = client(srv.base);
  const r = await c.get('/uv/uv.bundle.js');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('cache-control'), /max-age=3600, stale-while-revalidate=86400/);
  assert.ok(!/must-revalidate/.test(r.headers.get('cache-control')));
  const p = loadConfig({}).proxy;
  assert.deepEqual([p.dnsOrder, p.dnsTtlSeconds], ['ipv4first', 300]);
  assert.equal(loadConfig({ PROXY_DNS_ORDER: 'verbatim', PROXY_DNS_TTL: '60' }).proxy.dnsOrder, 'verbatim');
  assert.equal(loadConfig({ PROXY_DNS_ORDER: 'nonsense' }).proxy.dnsOrder, 'ipv4first', 'a bad value falls back');
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'cloud-server.js'), 'utf8'), /UV_THREADPOOL_SIZE/);
});

test('engine files are served pre-compressed, once, and correctly', async (t) => {
  const http = require('node:http');
  const zlib = require('node:zlib');
  const express = require('express');
  const { createPrecompressor } = require('../server/precompress');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awx-pre-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const raw = Buffer.from('export const hello = "world";\n'.repeat(4000));
  fs.writeFileSync(path.join(dir, 'x.mjs'), raw);
  const pre = createPrecompressor({ cacheDir: path.join(dir, 'c'), log: {}, cacheControl: 'public, max-age=60' });
  await pre.prepare([['/e/x.mjs', path.join(dir, 'x.mjs')], ['/e/missing.mjs', path.join(dir, 'missing.mjs')]]);
  assert.equal(pre.table.size, 1, 'a missing file is skipped');
  assert.equal(fs.readdirSync(path.join(dir, 'c')).length, 2, 'kept on disk so a restart does not redo it');
  const app = express();
  app.use(pre.middleware);
  app.use((_q, s) => s.status(418).end('fell through'));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  t.after(() => server.close());
  const get = (p, headers) => new Promise((resolve, reject) => { http.get({ port: server.address().port, host: '127.0.0.1', path: p, headers }, (res) => { const b = []; res.on('data', (d) => b.push(d)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(b) })); }).on('error', reject); });
  const br = await get('/e/x.mjs', { 'accept-encoding': 'gzip, br' });
  assert.equal(br.headers['content-encoding'], 'br');
  assert.ok(zlib.brotliDecompressSync(br.body).equals(raw), 'decompresses to the original');
  assert.ok(br.body.length < raw.length / 10);
  const gz = await get('/e/x.mjs', { 'accept-encoding': 'gzip' });
  assert.ok(zlib.gunzipSync(gz.body).equals(raw));
  assert.equal((await get('/e/x.mjs', { 'accept-encoding': 'br', 'if-none-match': br.headers.etag })).status, 304);
  assert.equal((await get('/e/x.mjs', {})).status, 418, 'clients that cannot decompress get the normal file');
  assert.equal((await get('/e/other.mjs', { 'accept-encoding': 'br' })).status, 418);
});
