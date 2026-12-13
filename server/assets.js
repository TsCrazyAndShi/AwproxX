'use strict';
/**
 * The app's own files, served fast.
 *
 * Versioned addresses: pages link scripts and styles under /v/<version>/js and /v/<version>/css, where the version is a
 * hash of those files. After an update every address changes at once, so a browser or Cloudflare can never mix files
 * from two releases, and relative imports inside the modules keep the prefix for the whole graph. Because the address
 * changes whenever the content does, the current release is cached for good in every mode. In development the version
 * is checked again (at most every two seconds, by file size and time) so an edited file is picked up without a restart.
 *
 * Pre-compression: every script, style, SVG and JSON file in public/ is Brotli- and gzip-compressed once in the
 * background and answered from memory (server/precompress.js), instead of being compressed again for each visitor.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const { createPrecompressor, TYPES } = require('./precompress');

const DIRS = ['js', 'css'];
const LINK = /\b(src|href)="\/(js|css)\//g;
const VERSIONED = /^\/v\/([0-9a-f]{12})(\/(?:js|css)\/.+)$/;
const IMMUTABLE = 'public, max-age=31536000, immutable';
const WORKER = /^\/sw(?:-cache|-block)?\.js$/;

function walk(root, rel, visit) {
  const entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1));
  for (const e of entries) {
    const child = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) walk(root, child, visit);
    else if (e.isFile()) visit(child);
  }
}

function hashFiles(root) {
  const hash = crypto.createHash('sha256');
  for (const dir of DIRS) if (fs.existsSync(path.join(root, dir))) walk(root, dir, (child) => hash.update(child).update('\0').update(fs.readFileSync(path.join(root, child))));
  return hash.digest('hex').slice(0, 12);
}

/** Cheap fingerprint of the scripts and styles (names, sizes and times only) used to notice an edit. */
function statSignature(root) {
  const parts = [];
  for (const dir of DIRS) if (fs.existsSync(path.join(root, dir))) walk(root, dir, (child) => { const s = fs.statSync(path.join(root, child)); parts.push(`${child}:${s.size}:${s.mtimeMs}`); });
  return parts.join('|');
}

function createAssets({ config, log = console }) {
  const on = Boolean(config.assetVersions);
  const live = on && !config.isProd; // development: files may be edited while the server runs
  let version = on ? hashFiles(config.publicDir) : '';
  let signature = live ? statSignature(config.publicDir) : '';
  let checkedAt = Date.now();
  const listeners = [];

  function current() {
    if (!live || Date.now() - checkedAt < 2000) return version;
    checkedAt = Date.now();
    try {
      const next = statSignature(config.publicDir);
      if (next !== signature) {
        signature = next;
        version = hashFiles(config.publicDir);
        listeners.forEach((fn) => fn(version));
      }
    } catch { /* a file vanished mid-check: try again next time */ }
    return version;
  }

  const serve = express.static(config.publicDir, {
    index: false,
    redirect: false,
    etag: true,
    setHeaders(res) {
      // A page opened before an update may still ask for its old release: it gets today's file, but nothing keeps it under the old address.
      res.setHeader('Cache-Control', res.locals.assetVersion === version ? IMMUTABLE : 'no-store');
    },
  });

  const pre = config.staticPrecompress ? createPrecompressor({
    cacheDir: path.join(config.dataDir, 'cache', 'static'),
    log,
    watch: !config.isProd,
    resolve(req) { const m = req.path.match(VERSIONED); return m ? (on ? m[2] : null) : req.path; },
    cacheControl(req) {
      const m = req.path.match(VERSIONED);
      if (m) return m[1] === current() ? IMMUTABLE : 'no-store';
      if (WORKER.test(req.path)) return 'no-cache';
      return config.isProd ? 'public, max-age=600, stale-while-revalidate=86400' : 'no-cache';
    },
  }) : null;

  /** Compresses every text file in public/ once, in the background. The page (index.html) is built per view instead. */
  function precompress() {
    if (!pre) return Promise.resolve();
    const list = [];
    walk(config.publicDir, '', (rel) => { if (TYPES[path.extname(rel)] && rel !== 'index.html') list.push([`/${rel}`, path.join(config.publicDir, rel)]); });
    return pre.prepare(list).then(() => pre.prune());
  }

  return {
    get version() { return on ? current() : ''; },
    onChange: (fn) => listeners.push(fn),
    precompressed: null,
    /** Points a page's script and style links at this release. */
    rewrite: (html) => (on ? String(html).replace(LINK, (_m, attr, dir) => `${attr}="/v/${current()}/${dir}/`) : String(html)),
    mount(app) {
      if (pre) {
        app.use(pre.middleware);
        this.precompressed = precompress().catch((err) => log.warn?.('[static] precompression stopped:', err.message));
      }
      if (!on) return;
      app.use('/v/:version', (req, res, next) => {
        if (!DIRS.includes(req.path.split('/')[1])) return next();
        current();
        res.locals.assetVersion = req.params.version;
        return serve(req, res, next);
      });
    },
  };
}

module.exports = { createAssets, hashFiles };
