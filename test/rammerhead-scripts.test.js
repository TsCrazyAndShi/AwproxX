'use strict';
/* Rammerhead's script rewriting on worker threads (server/rammerhead-scripts.mjs) must give exactly the text Rammerhead's
 * own single-threaded step gives: real library files, modules with static and dynamic imports, and the fallback. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const rhRoot = path.dirname(require.resolve('@rubynetwork/rh/package.json'));
const hh = createRequire(path.join(rhRoot, 'package.json'));
const { processScript } = hh('testcafe-hammerhead/lib/processing/script/index.js');
const scriptProcessor = hh('testcafe-hammerhead/lib/processing/resources/script.js');

const SESSION = 'http://127.0.0.1:9/0123456789abcdef0123456789abcdef';
const replacer = (base) => (url, type = '') => `${SESSION}${type ? `!${type}` : ''}/${new URL(url, base).href}`;
const ctx = { destRes: { headers: {} }, nativeAutomation: false, serverInfo: { hostname: '127.0.0.1', port: 9, protocol: 'http:' }, session: { id: '0123456789abcdef0123456789abcdef' }, windowId: '' };

test('threaded rewriting gives the same text as Rammerhead, and falls back when it must', async () => {
  const { installScriptPool } = await import('../server/rammerhead-scripts.mjs');
  const stored = new Map();
  const jsCache = { get: async (k) => stored.get(k), set: async (k, v) => { stored.set(k, v); } };
  const { threads } = installScriptPool({ rhRoot, jsCache, threads: 2, log: () => {} });
  assert.equal(threads, 2);

  const padding = Array.from({ length: 900 }, (_, i) => `var filler${i} = location.href + document.cookie + ${i};`).join('\n');
  const inputs = {
    'socket.io client (real library)': fs.readFileSync(require.resolve('socket.io-client/dist/socket.io.js'), 'utf8'),
    'proxy browser module (static imports)': fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'proxy', 'browser.js'), 'utf8'),
    'dynamic imports and import.meta': `import a from './a.js';\nimport { b } from '../b.mjs';\nexport const c = () => import('./c.js');\nconst d = import(window.x);\nconsole.log(import.meta.url, a, b);\n${padding}`,
    'eval, with and location': `with (obj) { eval('x'); }\nwindow.location = '/next';\ndocument.write('<script src="a.js"></script>');\n${padding}`,
  };
  for (const [name, code] of Object.entries(inputs)) {
    assert.ok(code.length >= 16 * 1024, `${name} is large enough to go to a thread`);
    const r = replacer('https://example.com/assets/app/main.js');
    const expected = processScript(code, true, false, r, undefined, false);
    const actual = await scriptProcessor.processResource(code, ctx, null, r);
    assert.equal(actual, expected, name);
  }

  // An address that would need escaping inside a string literal is never pasted in: the main thread rewrites instead.
  const odd = (url, type) => `${replacer('https://example.com/')(url, type)}'quote`;
  const code = `import x from './x.js';\n${padding}`;
  assert.equal(await scriptProcessor.processResource(code, ctx, null, odd), processScript(code, true, false, odd, undefined, false));

  // A second request for the same script comes from the cache of rewritten scripts.
  assert.ok(stored.size >= 4);
});
