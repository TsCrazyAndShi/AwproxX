'use strict';
/**
 * The AWprox engine's own files, put together from public/ax/ and kept ready (packed too) in memory:
 *   /ax/rt.js      the page script, first in every page. One function with everything in it, so a page can run the same code
 *                  inside the blank frames it makes (public/ax/rt.js). Its address carries its version and is cached for good.
 *   /ax/worker.js  the part of it that workers need (public/ax/site.js), which the server also puts first in worker scripts.
 *   /ax/sw.js      the engine's service worker with the ad blocker in it, also at /axt/sw.js and /axi/sw.js for those scopes.
 *   /ax/host       a page that belongs to the websites' own address and works for AWprox there (public/ax/host.js).
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

function createFiles({ publicDir, live = false }) {
  const read = (f) => fs.readFileSync(path.join(publicDir, f), 'utf8').replace(/\r\n/g, '\n');
  // Each part exports through `module` where there is one, so nothing of it shows up among a website's globals.
  const wrap = (name, args, parts, end = '') => `(function ${name}(${args}){var module={exports:{}};\n${parts.map(read).join('\n')}\n${end}})(`;

  function build() {
    const worker = `${wrap('awxWorker', 'site', ['ax/site.js'], 'module.exports.AwxSite.worker(site);')}self.__awxSite);`;
    const rt = `${wrap('awx', 'given', ['ax/cookies.js', 'ax/html.js', 'ax/script.js', 'ax/site.js', 'ax/rt.js'])});`;
    const version = crypto.createHash('sha256').update(rt + worker).digest('hex').slice(0, 12);
    const page = rt.replaceAll('__AWX_VERSION__', version);
    const js = (text) => { const b = Buffer.from(text); return { type: 'text/javascript; charset=utf-8', raw: b, br: zlib.brotliCompressSync(b), gzip: zlib.gzipSync(b) }; };
    const sw = js(`${read('sw-block.js')}\n${read('ax/sw.js')}`);
    const host = Buffer.from(`<!doctype html><meta charset="utf-8"><title>AWprox</title><script>${read('ax/host.js')}</script>`);
    return {
      version,
      worker,
      files: { '/ax/rt.js': js(page), '/ax/worker.js': js(worker), '/ax/sw.js': sw, '/axt/sw.js': sw, '/axi/sw.js': sw, '/ax/host': { type: 'text/html; charset=utf-8', raw: host, br: zlib.brotliCompressSync(host), gzip: zlib.gzipSync(host) } },
    };
  }

  // While developing, a changed file is picked up without a restart.
  const PARTS = ['sw-block.js', 'ax/cookies.js', 'ax/html.js', 'ax/script.js', 'ax/site.js', 'ax/rt.js', 'ax/sw.js', 'ax/host.js'];
  const stamp = () => PARTS.map((f) => fs.statSync(path.join(publicDir, f)).mtimeMs).join();
  let made = null; let madeOf = '';
  function now() {
    const s = live || !made ? stamp() : madeOf;
    if (s !== madeOf) { made = build(); madeOf = s; }
    return made;
  }
  return {
    get version() { return now().version; },
    get worker() { return now().worker; },
    /** Answers a request for one of the files; false when it is for something else. `lock`: headers for /ax/host. */
    send(req, res, lock) {
      const [name, query] = String(req.url).split('?');
      const file = name in FILES && now().files[name];
      // AWprox shows /ax/host in a hidden frame. The others are no pages: one that opens them only wants the window.
      if (!file || !(name === '/ax/host' ? /^(?:iframe)?$/ : /^(?!document|i?frame|embed|object)/).test(req.headers['sec-fetch-dest'] || '')) return false;
      const accepts = String(req.headers['accept-encoding'] || '');
      const coding = /\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : '';
      const forGood = query && query.split('&')[0] === now().version;
      res.writeHead(200, {
        'content-type': file.type,
        'cache-control': forGood ? 'public, max-age=31536000, immutable' : 'no-cache',
        vary: 'Accept-Encoding',
        'x-content-type-options': 'nosniff',
        ...(coding && { 'content-encoding': coding }),
        ...(name === '/ax/host' && { ...lock, 'referrer-policy': 'no-referrer', 'cross-origin-opener-policy': 'same-origin' }),
      });
      res.end(req.method === 'HEAD' ? undefined : coding ? file[coding] : file.raw);
      return true;
    },
  };
}

const FILES = { '/ax/rt.js': 1, '/ax/worker.js': 1, '/ax/sw.js': 1, '/axt/sw.js': 1, '/axi/sw.js': 1, '/ax/host': 1 };

module.exports = { createFiles };
