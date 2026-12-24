'use strict';
/**
 * Changes a website's script files for the AWprox engine (public/ax/script.js): unpacks one, points its reads of its own
 * address at the stand-ins and packs it again. Small files are done on the spot; the rest in up to two helper threads, so a
 * 13 MB script (Discord's takes about half a second) never keeps the server from answering others. The answers stay in memory:
 * the script a thousand visitors load is changed once.
 * Through Tor and I2P the browser may connect to engine addresses only, so there the modules a script imports and the files a
 * style names get theirs here too.
 */
const crypto = require('node:crypto');
const path = require('node:path');
const zlib = require('node:zlib');
const { Worker, isMainThread, parentPort } = require('node:worker_threads');
const { AwxScript } = require('../public/ax/script.js');
const { AwxHtml } = require('../public/ax/html.js');

const SMALL = 32 * 1024; // packed bytes: at most this much is done on the spot...
const SPOT = 256 * 1024; // ...unless it unpacks to more than this
const LARGEST = 64 * 1024 * 1024; // unpacked bytes; a bigger file goes on as it came
const THREADS = 2; // four were no faster with GitHub's scripts (tried 2026-12-23)
const KEPT = 64 * 1024 * 1024; // bytes of changed files that stay in memory
const BIG = 128 * 1024; // packed bytes from which a known file is worth cutting its download short (that costs the connection)
const most = (maxOutputLength) => ({ maxOutputLength });
const UNPACK = { '': (b) => b, gzip: (b, n) => zlib.gunzipSync(b, most(n)), 'x-gzip': (b, n) => zlib.gunzipSync(b, most(n)), deflate: (b, n) => zlib.inflateSync(b, most(n)), br: (b, n) => zlib.brotliDecompressSync(b, most(n)) };
const { BROTLI_PARAM_QUALITY: QUALITY } = zlib.constants;

// A script may also run where the page script never came (a blank frame the site made): the stand-ins then hand everything back.
const GUARD = 'self.$awxL||(self.$awxM="postMessage",self.$awxL=self.$awxT=self.$awxP=self.$awxS=self.$awxI=v=>v,["l","t","p"].forEach((k,i)=>{const n=["location","top","parent"][i];Object.defineProperty(Object.prototype,"$awx_"+k,{configurable:true,get(){return this[n]},set(v){if(v!==undefined)this[n]=v}})}));';

/** The engine address of what a file at `base` names, under `prefix` ("/axt/~"); what is no web address of its own (./near.js, react, data:) stays. */
function linker(base, prefix) {
  const at = (u) => `${prefix}${Buffer.from(u.origin).toString('base64url')}${u.pathname}${u.search}${u.hash}`;
  const to = (all) => (value) => {
    if (all ? /^\s*(?:$|#|[a-z][a-z0-9+.-]*:(?!\/\/))/i.test(value) : !/^(?:https?:)?\/\/|^\//i.test(value)) return value;
    try { const u = new URL(value, base); return /^https?:$/.test(u.protocol) ? at(u) : value; } catch { return value; }
  };
  return { module: { to: to(false), here: at(new URL(base)) }, file: to(true) };
}

/**
 * `job`: { kind ("script", "worker" or "style"), body, coding, pack ("br", "gzip" or ""), start (code to put first, for workers),
 * base, prefix (through Tor and I2P: the file's real address, and how engine addresses start) }.
 * Returns { body, coding }, null when the file can go on as it came, undefined when it unpacks to more than `limit`.
 */
function change({ kind, body, coding, pack, start = '', base = '', prefix = '' }, limit = LARGEST) {
  let text;
  try {
    text = UNPACK[coding](Buffer.from(body.buffer, body.byteOffset, body.byteLength), limit).toString('latin1'); // names looked for are plain ASCII
  } catch (err) { return err.code === 'ERR_BUFFER_TOO_LARGE' && limit < LARGEST ? undefined : null; } // else not what its headers said: the browser gets it as it came
  try {
    const link = base ? linker(base, prefix) : null;
    const changed = kind === 'style' ? AwxHtml.css(text, (v) => link.file(Buffer.from(v, 'latin1').toString())) : AwxScript.rewrite(text, link?.module);
    if (changed === text && !start) return null;
    const out = Buffer.from(kind === 'style' ? changed : AwxScript.prepend(changed, start || GUARD), 'latin1');
    const packed = pack === 'br' ? zlib.brotliCompressSync(out, { params: { [QUALITY]: out.length < 1e6 ? 5 : 3 } }) : pack === 'gzip' ? zlib.gzipSync(out, { level: 5 }) : out;
    return { body: Buffer.from(Uint8Array.prototype.slice.call(packed).buffer), coding: pack }; // a copy: the packer's own has room for more, which would stay in memory with it
  } catch { return null; }
}

if (!isMainThread) parentPort.on('message', (job) => parentPort.postMessage(change(job)));

function createScripts(room = KEPT) {
  const threads = []; // { worker, work }: what each is doing
  const queue = []; // { who, job, resolve }
  const kept = new Map(); // what a file is -> { size, came, answer, result }, the longest unused first
  const named = new Map(); // how a site names a file (address and version) -> its key in `kept`
  let held = 0;

  function open() {
    const t = { worker: new Worker(path.resolve(__filename)), work: null };
    const done = (result) => { const { work } = t; t.work = null; work?.resolve(result); feed(); };
    t.worker.on('message', done);
    t.worker.on('error', () => { threads.splice(threads.indexOf(t), 1); done(undefined); }); // out of memory on a huge file: it goes on as it came
    threads.push(t);
    return t;
  }

  function feed() {
    while (queue.length) {
      const t = threads.find((x) => !x.work) || (threads.length < THREADS && open());
      if (!t) return;
      const busy = (x) => threads.filter((y) => y.work?.who === x.who).length;
      const next = queue.reduce((a, b) => (busy(b) < busy(a) ? b : a)); // whoever has the least going: nobody's page holds up everybody's
      queue.splice(queue.indexOf(next), 1);
      t.work = next;
      t.worker.postMessage(next.job);
    }
  }

  async function run({ who, ...job }) {
    const now = job.body.length < SMALL ? change(job, SPOT) : undefined;
    if (now !== undefined) return now;
    const r = await new Promise((resolve) => { queue.push({ who, job, resolve }); feed(); });
    return r && { ...r, body: Buffer.from(r.body.buffer, r.body.byteOffset, r.body.byteLength) };
  }

  return {
    /**
     * Resolves to { body, coding }, or null when the file can go on as it came. `who` asks; `name` is for known(). Without `keep`
     * nothing is remembered: through Tor or I2P a site must not feel what was loaded here before.
     */
    async change({ name, keep = true, ...job }) {
      if (!keep) return (await run(job)) || null;
      const key = `${job.kind} ${crypto.createHash('sha256').update(job.start || '').update(job.body).digest('base64')} ${job.coding} ${job.pack}`;
      let it = kept.get(key);
      if (it) kept.delete(key); // used again: back to the end of the line
      else {
        it = { size: 0, came: job.body.length, answer: run(job).catch(() => undefined) };
        it.answer.then((r) => {
          if (r === undefined) { kept.delete(key); return; } // its thread broke: the next one asks again
          it.result = r;
          held += it.size = 300 + (r ? r.body.length : 0);
          for (const [k, old] of kept) { if (held <= room) break; if (old.size) { kept.delete(k); held -= old.size; } }
        });
      }
      kept.set(key, it);
      if (name) { named.delete(name); named.set(name, key); if (named.size > 5000) named.delete(named.keys().next().value); }
      return (await it.answer) || null;
    },
    /** What change() said of a big file by this name. Undefined: not known (any more). */
    known(name) {
      const key = named.get(name); const it = kept.get(key);
      if (!it?.size || it.came < BIG) return undefined;
      kept.delete(key); kept.set(key, it);
      return it.result;
    },
    close() { for (const t of threads.splice(0)) t.worker.terminate(); }, // an open thread would keep the server from stopping
  };
}

module.exports = { createScripts, linker, UNPACK };
