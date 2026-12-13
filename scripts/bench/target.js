'use strict';
/* A local website for proxy benchmarks: a page with many small resources (latency bound), a big download
 * (throughput bound) and a beacon so the harness knows when the proxied page finished loading. */
const http = require('node:http');
const crypto = require('node:crypto');

const SCRIPTS = 20; const STYLES = 8; const IMAGES = 16;
const BIG_BYTES = 8 * 1024 * 1024;

function filler(bytes, seed) {
  // Compressible-looking but unique per resource, so caching and rewriting see real content.
  const line = `/* ${seed} */ function f${seed}(a,b){return a+b+${seed};} var data${seed}=[${Array.from({ length: 12 }, (_, i) => i * 7).join(',')}];\n`;
  return line.repeat(Math.max(1, Math.floor(bytes / line.length))); // whole lines only, so every script is valid JavaScript
}

function createTarget({ latencyMs = 0 } = {}) {
  const beacons = [];
  const bigBody = crypto.randomBytes(BIG_BYTES);
  const server = http.createServer((req, res) => (latencyMs && !req.url.startsWith('/done') ? setTimeout(() => handle(req, res), latencyMs) : handle(req, res)));
  function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    if (p === '/') {
      const tags = [
        ...Array.from({ length: STYLES }, (_, i) => `<link rel="stylesheet" href="/s${i}.css?v=${url.searchParams.get('v') || 0}">`),
        ...Array.from({ length: SCRIPTS }, (_, i) => `<script src="/j${i}.js?v=${url.searchParams.get('v') || 0}"></script>`),
        ...Array.from({ length: IMAGES }, (_, i) => `<img width="20" height="20" src="/i${i}.png?v=${url.searchParams.get('v') || 0}">`),
      ];
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(`<!doctype html><meta charset="utf-8"><title>bench</title>${tags.join('')}<p>benchmark page</p><script>window.addEventListener('load',function(){fetch('/done?v=${url.searchParams.get('v') || 0}')})</script>`);
    }
    if (/^[/]j[0-9]+[.]js$/.test(p)) { res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' }); return res.end(filler(12000, p.slice(2, -3))); }
    if (/^[/]s[0-9]+[.]css$/.test(p)) { res.writeHead(200, { 'content-type': 'text/css', 'cache-control': 'no-store' }); return res.end(`body{margin:0}${'.c' + p.slice(2, -4) + '{color:#123}'.repeat(400)}`); }
    if (/^[/]i[0-9]+[.]png$/.test(p)) { res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' }); return res.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')); }
    if (p === '/big.bin') { res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': BIG_BYTES, 'cache-control': 'no-store' }); return res.end(bigBody); }
    if (p === '/headers') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }); return res.end(JSON.stringify(req.headers)); }
    if (p === '/ping') { res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }); return res.end('pong'); }
    if (p === '/done') { beacons.push({ v: url.searchParams.get('v'), at: Date.now() }); res.writeHead(204); return res.end(); }
    res.writeHead(404); return res.end('not found');
  }
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    port: server.address().port,
    beacons,
    bigBytes: BIG_BYTES,
    resources: SCRIPTS + STYLES + IMAGES + 1,
    close: () => server.close(),
  })));
}

module.exports = { createTarget };
