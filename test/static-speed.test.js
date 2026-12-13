'use strict';
/* The app's own files: Brotli/gzip made once and answered from memory, strong ETags, and caching that matches how each
 * address can change (versioned scripts for good, the service worker always checked, game icons named by content). */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const { startTestServer } = require('./helpers');
const { createPrecompressor } = require('../server/precompress');

/** GET with an exact Accept-Encoding, returning the raw (still compressed) bytes. */
function raw(base, p, headers = {}) {
  return new Promise((resolve, reject) => {
    http.get(base + p, { headers }, (res) => {
      const parts = [];
      res.on('data', (c) => parts.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
    }).on('error', reject);
  });
}

test('static files are compressed once and cached by how their address can change', async (t) => {
  const srv = await startTestServer({ STATIC_PRECOMPRESS: 'true', ASSET_VERSIONS: 'true', NODE_ENV: 'production' });
  t.after(() => srv.stop());
  await srv.app.ctx.assets.precompressed;
  const { version } = srv.app.ctx.assets;
  const file = fs.readFileSync(path.join(srv.app.ctx.config.publicDir, 'js', 'core', 'dom.js'));

  await t.test('Brotli for browsers that take it, from memory, with a strong ETag', async () => {
    const r = await raw(srv.base, `/v/${version}/js/core/dom.js`, { 'accept-encoding': 'gzip, deflate, br' });
    assert.equal(r.status, 200);
    assert.equal(r.headers['content-encoding'], 'br');
    assert.match(r.headers.etag, /^"[0-9a-f]{24}-br"$/);
    assert.equal(r.headers['cache-control'], 'public, max-age=31536000, immutable');
    assert.ok(r.body.length < file.length / 2, `${r.body.length} of ${file.length} bytes`);
    assert.deepEqual(zlib.brotliDecompressSync(r.body), file);
    const again = await raw(srv.base, `/v/${version}/js/core/dom.js`, { 'accept-encoding': 'br', 'if-none-match': r.headers.etag });
    assert.equal(again.status, 304);
  });

  await t.test('gzip for older clients, and the plain file for clients that take neither', async () => {
    const gz = await raw(srv.base, '/js/core/dom.js', { 'accept-encoding': 'gzip' });
    assert.equal(gz.headers['content-encoding'], 'gzip');
    assert.deepEqual(zlib.gunzipSync(gz.body), file);
    const plain = await raw(srv.base, '/js/core/dom.js', { 'accept-encoding': 'identity' });
    assert.equal(plain.headers['content-encoding'], undefined);
    assert.deepEqual(plain.body, file);
  });

  await t.test('the service worker is always checked; an old release is never stored', async () => {
    const sw = await raw(srv.base, '/sw.js', { 'accept-encoding': 'br' });
    assert.equal(sw.headers['cache-control'], 'no-cache');
    const block = await raw(srv.base, '/sw-block.js', { 'accept-encoding': 'br' });
    assert.equal(block.headers['cache-control'], 'no-cache');
    const old = await raw(srv.base, '/v/0123456789ab/js/core/dom.js', { 'accept-encoding': 'br' });
    assert.equal(old.headers['cache-control'], 'no-store');
  });

  await t.test('game icons are kept for good because their names change with their content', async () => {
    const icon = fs.readdirSync(path.join(srv.app.ctx.config.publicDir, 'img', 'games')).find((n) => n.endsWith('.webp'));
    const r = await raw(srv.base, `/img/games/${icon}`, { 'accept-encoding': 'br' });
    assert.equal(r.status, 200);
    assert.equal(r.headers['cache-control'], 'public, max-age=31536000, immutable');
    assert.equal(r.headers['content-encoding'], undefined, 'images are not compressed twice');
  });
});

test('development servers drop a compressed copy as soon as its file changes', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awx-pre-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'a.js');
  fs.writeFileSync(file, 'const first = 1;\n'.repeat(400));
  const pre = createPrecompressor({ cacheDir: path.join(dir, 'cache'), log: {}, cacheControl: 'no-cache', watch: true });
  await pre.prepare([['/a.js', file]]);
  const call = () => new Promise((resolve) => {
    const res = { headers: {}, set(h) { Object.assign(this.headers, h); }, status() { return this; }, end(b) { resolve({ served: true, body: b }); }, removeHeader() {} };
    pre.middleware({ method: 'GET', path: '/a.js', headers: {}, acceptsEncodings: (e) => e === 'br' }, res, () => resolve({ served: false }));
  });
  assert.equal((await call()).served, true);
  fs.writeFileSync(file, 'const second = 2;\n'.repeat(400));
  fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
  assert.equal((await call()).served, false, 'the old copy is not used');
  for (let i = 0; i < 50 && !pre.table.get('/a.js'); i++) await new Promise((r) => setTimeout(r, 20));
  const fresh = await call();
  assert.equal(fresh.served, true);
  assert.match(zlib.brotliDecompressSync(fresh.body).toString(), /second/);
  assert.equal(await pre.prune(), 2, 'the first copies (br and gz) are removed');
});
