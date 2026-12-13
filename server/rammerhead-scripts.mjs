/**
 * Rammerhead rewrites every script a page loads before the browser may run it, and on its own it does that on one CPU
 * core: on GitHub two bundles take about half a second each, and the page's scripts queued behind each other for 1-2 s.
 * This replaces Rammerhead's script step (keeping its disk cache of rewritten scripts) with one that sends larger
 * scripts to a small pool of worker threads (server/rammerhead-script-worker.cjs), so they are rewritten in parallel on
 * the other cores while the main thread keeps answering requests. The result is the same text Rammerhead would produce;
 * if a worker fails for any reason the script is rewritten here instead, exactly as before.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

const WORKER_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'rammerhead-script-worker.cjs');
const SMALL = 4 * 1024; // below this, sending the script to a thread costs more than it saves
const UNSAFE = /['"`\\\r\n]/; // a placeholder may only be swapped for an address that needs no escaping in a string literal

class ScriptPool {
  constructor({ size, rhRoot, token, log }) {
    Object.assign(this, { size, rhRoot, token, log, workers: [], jobs: new Map(), seq: 0 });
  }

  spawn() {
    const w = new Worker(WORKER_FILE, { workerData: { rhRoot: this.rhRoot, token: this.token } });
    w.busy = 0;
    w.on('message', (msg) => {
      const job = this.jobs.get(msg.id);
      if (!job) return;
      this.jobs.delete(msg.id);
      if (--w.busy === 0) w.unref(); // an idle thread never keeps the process alive
      if (msg.error) job.reject(new Error(msg.error));
      else job.resolve(msg);
    });
    const gone = (why) => {
      this.workers = this.workers.filter((x) => x !== w);
      for (const [id, job] of this.jobs) if (job.worker === w) { this.jobs.delete(id); job.reject(new Error(why)); }
    };
    w.on('error', (err) => { this.log('warn', `script thread failed: ${err.message}`); gone(err.message); });
    w.on('exit', () => gone('script thread stopped'));
    w.unref();
    this.workers.push(w);
    return w;
  }

  /** The least busy thread; a new one is started while there are fewer than `size` and all are working. */
  pick() {
    let best = null;
    for (const w of this.workers) if (!best || w.busy < best.busy) best = w;
    if ((!best || best.busy > 0) && this.workers.length < this.size) best = this.spawn();
    return best;
  }

  run(payload) { return this.runOn(this.pick(), payload); }

  runOn(w, payload) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.jobs.set(id, { resolve, reject, worker: w });
      if (w.busy++ === 0) w.ref();
      w.postMessage({ id, ...payload });
    });
  }
}

/**
 * Installs the parallel script step. Call after Rammerhead's proxy is created (it installs its own step then).
 * @param {{rhRoot: string, jsCache: {get: Function, set: Function}, threads: number, log: Function}} o
 */
export function installScriptPool({ rhRoot, jsCache, threads, log }) {
  const hh = createRequire(path.join(rhRoot, 'package.json'));
  const scriptProcessor = hh('testcafe-hammerhead/lib/processing/resources/script.js');
  const { processScript } = hh('testcafe-hammerhead/lib/processing/script/index.js');
  const urlUtil = hh('testcafe-hammerhead/lib/utils/url.js');
  const headersMod = hh('testcafe-hammerhead/lib/request-pipeline/builtin-header-names.js');
  const HEADERS = headersMod.default || headersMod;
  const token = `awx${crypto.randomBytes(6).toString('hex')}u`;
  const pool = threads > 0 ? new ScriptPool({ size: threads, rhRoot, token, log }) : null;
  const marks = new RegExp(`${token}(\\d+|base)_?`, 'g');
  const md5 = (s) => crypto.createHash('md5').update(s).digest('hex'); // the key Rammerhead's own cache uses

  /** Rewrites in a thread and fills in the real addresses, or returns undefined when that is not safe. */
  async function inThread(script, urlReplacer, swAllowed, nativeAutomation) {
    let baseUrl;
    try { baseUrl = urlReplacer('./'); } catch { return undefined; }
    const { out, calls } = await pool.run({ script, base: urlUtil.parseProxyUrl(baseUrl), swAllowed, nativeAutomation });
    const urls = calls.map((args) => urlReplacer(...args));
    if ([baseUrl, ...urls].some((u) => typeof u !== 'string' || UNSAFE.test(u))) return undefined;
    return out.replace(marks, (_m, n) => (n === 'base' ? baseUrl : urls[Number(n)]));
  }

  const cache = fastCache(jsCache, 64 * 1048576);
  scriptProcessor.__proto__.processResource = async function processResource(script, ctx, _charset, urlReplacer) {
    if (!script) return script;
    const key = md5(script);
    const cached = await cache.get(key);
    if (cached) return urlUtil.updateScriptImportUrls(cached, ctx.serverInfo, ctx.session.id, ctx.windowId);
    const swAllowed = ctx.destRes.headers[HEADERS.serviceWorkerAllowed];
    let out;
    if (pool && script.length >= SMALL) out = await inThread(script, urlReplacer, swAllowed, ctx.nativeAutomation).catch(() => undefined);
    if (out === undefined) out = processScript(script, true, false, urlReplacer, swAllowed, ctx.nativeAutomation);
    if (out) cache.set(key, out); // saved in the background: the answer does not wait for the disk
    return out;
  };

  /**
   * Starts every thread and warms it up on a real minified script, so the first page does not pay for loading the
   * rewriter in each thread. Called on Rammerhead's first request (someone picked it), not at boot, so a server where
   * nobody uses Rammerhead never spends the memory.
   */
  let warmed = false;
  function warm() {
    if (!pool || warmed) return;
    warmed = true;
    let sample = '';
    try { sample = fs.readFileSync(path.join(rhRoot, 'src', 'client', 'worker-hammerhead.min.js'), 'utf8'); } catch { return; }
    while (pool.workers.length < threads) {
      const w = pool.spawn();
      for (let k = 0; k < 2; k++) pool.runOn(w, { script: sample, base: null, swAllowed: undefined, nativeAutomation: false }).catch(() => {});
    }
  }
  return { threads: pool ? threads : 0, token, warm };
}

/**
 * Rammerhead's cache of rewritten scripts reads and writes files with blocking calls on the main thread (megabytes at a
 * time). This keeps recent scripts in memory, reads the rest without blocking, and writes in the background; the files
 * and their size limit stay Rammerhead's own.
 */
function fastCache(disk, maxBytes) {
  const mem = new Map();
  const writing = new Map();
  let bytes = 0;
  const remember = (key, value) => {
    if (value.length > maxBytes / 8) return;
    if (mem.has(key)) { bytes -= mem.get(key).length; mem.delete(key); }
    mem.set(key, value);
    bytes += value.length;
    for (const [k, v] of mem) { if (bytes <= maxBytes) break; mem.delete(k); bytes -= v.length; }
  };
  const onDisk = typeof disk.diskJsCachePath === 'string' && disk.lruMarker; // Rammerhead's file cache; anything else is used as is
  const file = (key) => path.join(disk.diskJsCachePath, key);
  const read = async (key) => {
    if (!onDisk) return disk.get(key);
    return disk.lruMarker.get(key) ? fsp.readFile(file(key), 'utf8') : undefined;
  };
  const write = async (key, value) => {
    if (!onDisk) return disk.set(key, value);
    await fsp.writeFile(file(key), value, 'utf8');
    return disk.lruMarker.set(key, value.length);
  };
  return {
    async get(key) {
      const hit = mem.get(key);
      if (hit !== undefined) { mem.delete(key); mem.set(key, hit); return hit; } // most recently used last
      if (writing.has(key)) return writing.get(key);
      try { const value = await read(key); if (value) remember(key, value); return value || undefined; } catch { return undefined; }
    },
    set(key, value) {
      remember(key, value);
      writing.set(key, value);
      Promise.resolve().then(() => write(key, value)).catch(() => {}).finally(() => writing.delete(key));
    },
  };
}
