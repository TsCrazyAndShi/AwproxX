'use strict';
/**
 * A worker thread that rewrites scripts for Rammerhead (see server/rammerhead-scripts.mjs). It runs the same function
 * Rammerhead runs, testcafe-hammerhead's processScript, on another CPU core.
 *
 * The rewriter asks a callback for the proxy address of every `import` specifier and embeds the answer. That callback
 * belongs to the request on the main thread, so here it returns a placeholder (`<token><n>_`) and records its
 * arguments; the main thread puts the real addresses in afterwards. The rewriter also asks once for './' and parses
 * the answer to learn the script's base address: the main thread sends that parsed result along, so the outcome is
 * exactly what the main thread would have produced.
 */
const { parentPort, workerData } = require('node:worker_threads');
const { createRequire } = require('node:module');
const path = require('node:path');

const hh = createRequire(path.join(workerData.rhRoot, 'package.json'));
const { processScript } = hh('testcafe-hammerhead/lib/processing/script/index.js');
const urlUtil = hh('testcafe-hammerhead/lib/utils/url.js');

const BASE = `${workerData.token}base`;
let baseParsed = null;
const parseProxyUrl = urlUtil.parseProxyUrl;
urlUtil.parseProxyUrl = (url, ...rest) => (url === BASE ? baseParsed : parseProxyUrl(url, ...rest));

parentPort.on('message', ({ id, script, base, swAllowed, nativeAutomation }) => {
  const calls = [];
  baseParsed = base;
  try {
    const resolver = (url, ...rest) => {
      if (url === './') return BASE;
      calls.push([url, ...rest]);
      return `${workerData.token}${calls.length - 1}_`;
    };
    const out = processScript(script, true, false, resolver, swAllowed, nativeAutomation);
    parentPort.postMessage({ id, out, calls });
  } catch (err) {
    parentPort.postMessage({ id, error: String(err?.message || err) });
  }
});
