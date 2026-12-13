'use strict';
/**
 * Module preloading. The pages here are plain ES modules with no bundler, so a browser normally finds each module only
 * after downloading the one that imports it: a chain of round trips. This walks a page's static imports once and adds
 * <link rel="modulepreload"> tags, so the browser requests the whole graph at the same time.
 */
const fs = require('node:fs');
const path = require('node:path');

// `import x from '...'`, `import {..} from '...'`, `import '...'`, `export .. from '...'` (dynamic import() is left lazy on purpose)
const FROM = /(?:^|[;\n}])\s*(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]/g;
const BARE = /(?:^|[;\n}])\s*import\s*['"]([^'"]+)['"]/g;
const ENTRY = /<script[^>]*type="module"[^>]*src="([^"]+)"/g;

function resolveSpecifier(from, spec) {
  if (!/[.]m?js$/.test(spec)) return null;
  if (spec.startsWith('/')) return spec;
  if (spec.startsWith('./') || spec.startsWith('../')) return path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  return null; // a package name: not one of our files
}

function createPreloader(publicDir, { cache = true } = {}) {
  const imports = new Map(); // url -> { mtime, deps }

  function depsOf(url) {
    const file = path.join(publicDir, url);
    let stat;
    try { stat = fs.statSync(file); } catch { return []; }
    const hit = imports.get(url);
    if (hit && (cache || hit.mtime === stat.mtimeMs)) return hit.deps;
    const src = fs.readFileSync(file, 'utf8');
    const found = new Set();
    for (const re of [FROM, BARE]) {
      re.lastIndex = 0;
      for (let m = re.exec(src); m; m = re.exec(src)) { const dep = resolveSpecifier(url, m[1]); if (dep) found.add(dep); }
    }
    const deps = [...found];
    imports.set(url, { mtime: stat.mtimeMs, deps });
    return deps;
  }

  /** Every module the entry loads, entry first, each once. */
  function graph(entry) {
    const seen = new Set([entry]);
    const queue = [entry];
    for (let i = 0; i < queue.length && queue.length < 400; i++) {
      for (const dep of depsOf(queue[i])) if (!seen.has(dep)) { seen.add(dep); queue.push(dep); }
    }
    return queue;
  }

  /** Adds modulepreload tags for every module script in `html` (just before </head>). */
  function inject(html) {
    const text = html.toString('utf8');
    const entries = [];
    ENTRY.lastIndex = 0;
    for (let m = ENTRY.exec(text); m; m = ENTRY.exec(text)) if (m[1].startsWith('/')) entries.push(m[1]);
    if (!entries.length || !text.includes('</head>')) return html;
    const urls = [...new Set(entries.flatMap(graph))];
    const tags = urls.map((u) => `<link rel="modulepreload" href="${u}">`).join('');
    return text.replace('</head>', `${tags}</head>`);
  }

  return { inject, graph };
}

module.exports = { createPreloader };
