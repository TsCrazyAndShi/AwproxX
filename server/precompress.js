'use strict';
/**
 * Pre-compressed files. Compressing a 2 MB bundle (or the app's own scripts and styles) on every request costs the server
 * CPU and the visitor time. Files are compressed once with the strongest Brotli setting, kept on disk under their content
 * hash (so a restart does not redo the work) and in memory, and answered instantly with a strong ETag. Until a file is
 * ready, requests simply fall through to normal serving. With `watch`, a file that changed on disk is dropped at once and
 * compressed again in the background, so a running development server never answers with an old copy.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const zlib = require('node:zlib');

const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);
const TYPES = {
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.html': 'text/html; charset=utf-8', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
};

/**
 * @param {object} o
 * @param {string} o.cacheDir where compressed copies are kept between restarts
 * @param {string|((req, entry) => string)} o.cacheControl the Cache-Control header for an answer
 * @param {(req) => string|null} [o.resolve] maps a request to a table key (default: its path)
 * @param {boolean} [o.watch] check each file's size and time before answering (development)
 */
function createPrecompressor({ cacheDir, log, cacheControl, resolve = (req) => req.path, watch = false }) {
  const table = new Map();
  const files = new Map(); // key -> file, so a changed file can be compressed again

  async function compressed(buf, hash, ext, make) {
    const file = path.join(cacheDir, `${hash}.${ext}`);
    try { return await fsp.readFile(file); } catch { /* not made yet */ }
    const out = await make(buf);
    try {
      await fsp.mkdir(cacheDir, { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      await fsp.writeFile(tmp, out, { mode: 0o600 });
      await fsp.rename(tmp, file);
    } catch (err) { log.warn?.('[static] could not save a compressed file:', err.message); }
    return out;
  }

  async function add(key, file) {
    files.set(key, file);
    const [raw, stat] = await Promise.all([fsp.readFile(file), fsp.stat(file)]);
    const hash = crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24);
    const [br, gz] = await Promise.all([
      compressed(raw, hash, 'br', (b) => brotli(b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: b.length } })),
      compressed(raw, hash, 'gz', (b) => gzip(b, { level: 9 })),
    ]);
    // Compression that does not pay (tiny or already-compressed files) is not worth a second copy.
    if (br.length >= raw.length * 0.95) { table.delete(key); return; }
    table.set(key, { type: TYPES[path.extname(file)] || 'application/octet-stream', hash, br, gz, size: stat.size, mtimeMs: stat.mtimeMs, file });
  }

  /** Compress every listed [key, file] in the background, one at a time so a small server stays responsive. */
  async function prepare(entries) {
    for (const [key, file] of entries) {
      if (!fs.existsSync(file)) continue;
      try { await add(key, file); } catch (err) { log.warn?.(`[static] could not precompress ${key}:`, err.message); }
    }
  }

  /** Removes compressed copies of files that no longer exist or changed, so the cache folder does not grow forever. */
  async function prune() {
    let names = [];
    try { names = await fsp.readdir(cacheDir); } catch { return 0; }
    const keep = new Set([...table.values()].flatMap((hit) => [`${hit.hash}.br`, `${hit.hash}.gz`]));
    const old = names.filter((n) => /^[0-9a-f]{24}\.(br|gz)$/.test(n) && !keep.has(n));
    await Promise.all(old.map((n) => fsp.unlink(path.join(cacheDir, n)).catch(() => {})));
    return old.length;
  }

  function changed(hit) {
    try { const s = fs.statSync(hit.file); return s.size !== hit.size || s.mtimeMs !== hit.mtimeMs; } catch { return true; }
  }

  function middleware(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const key = resolve(req);
    const hit = key && table.get(key);
    if (!hit) return next();
    if (watch && changed(hit)) {
      table.delete(key);
      add(key, files.get(key)).catch(() => {}); // ready again for the next request
      return next();
    }
    // Browsers list gzip first, so ask about Brotli on its own: it is the smaller file.
    const enc = req.acceptsEncodings('br') ? 'br' : req.acceptsEncodings('gzip') ? 'gzip' : '';
    if (!enc) return next();
    const body = enc === 'br' ? hit.br : hit.gz;
    const etag = `"${hit.hash}-${enc}"`;
    const control = typeof cacheControl === 'function' ? cacheControl(req, hit) : cacheControl;
    res.set({ 'Content-Type': hit.type, 'Content-Encoding': enc, Vary: 'Accept-Encoding', ETag: etag, 'Cache-Control': control, 'Content-Length': String(body.length) });
    if (String(req.headers['if-none-match'] || '').split(',').map((x) => x.trim()).includes(etag)) { res.removeHeader('Content-Length'); return res.status(304).end(); }
    if (req.method === 'HEAD') return res.end();
    return res.end(body);
  }

  return { prepare, prune, middleware, table };
}

module.exports = { createPrecompressor, TYPES };
