'use strict';
/**
 * Public files of websites (scripts, styles, pictures, fonts) stay in this server's memory for as long as their site says: a class that
 * opens one page asks the site once, not thirty times. Only what everybody would get may be shared. So a file's name here holds the page
 * that asks and all that a site chooses its answers by, and a request that carries anything unusual is left alone. Nothing that came
 * through Tor or I2P is kept.
 */
const { Readable } = require('node:stream');

const ROOM = 96 * 1024 * 1024; // bytes of files that stay in memory
const BIGGEST = 4 * 1024 * 1024; // a bigger file is not kept
const LONGEST = 86400; // seconds
const PATIENCE = 3000; // ms a visitor waits for a file that another one is fetching
const CHOSEN_BY = ['accept', 'accept-encoding', 'accept-language', 'dnt', 'origin', 'sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform', 'sec-gpc', 'user-agent'];
const USUAL = new Set([...CHOSEN_BY, 'cache-control', 'cookie', 'host', 'if-modified-since', 'if-none-match', 'pragma', 'priority', 'referer']);
const RULES = ['cache-control', 'cdn-cache-control', 'cloudflare-cdn-cache-control', 'surrogate-control']; // the last three speak to caches between the site and the browser, as this one is

/**
 * Seconds an answer may be shared for, 0 when it may not. With cookies it may be made for this visitor: then the site has to say both that it
 * is for everybody and that it never changes. One that does not say how long it is could break off without anybody noticing.
 */
function lifeOf({ statusCode, headers }, cookies) {
  const rule = String(headers['cache-control'] || '').toLowerCase();
  const by = String(headers.vary || '').toLowerCase().split(',').map((v) => v.trim()).filter(Boolean);
  if (statusCode !== 200 || headers['set-cookie'] || headers['content-length'] > BIGGEST || !(headers['content-length'] || /\bchunked\s*$/i.test(headers['transfer-encoding'])) || RULES.some((k) => /private|no-store|no-cache/i.test(headers[k])) || (cookies && !(/\bpublic\b/.test(rule) && /\bimmutable\b/.test(rule))) || !by.every((v) => CHOSEN_BY.includes(v))) return 0;
  const [, life = (Date.parse(headers.expires) - (Date.parse(headers.date) || Date.now())) / 1000] = /s-maxage\s*=\s*"?(\d+)/.exec(rule) || /max-age\s*=\s*"?(\d+)/.exec(rule) || [];
  return Math.max(0, Math.min(life - (Number(headers.age) || 0), LONGEST)) || 0;
}

/** A kept file as if its site had just answered; `known`: the marks (ETags) of what the browser has. */
function answerOf({ headers, body, since }, known) {
  const same = headers.etag && String(known || '').split(/,\s*/).includes(headers.etag);
  const up = new Readable({ read() { if (!same) this.push(body); this.push(null); } });
  const told = Object.entries(headers).filter(([k]) => !same || !/^content-(?!location)/.test(k)); // "not changed" says nothing of a body
  return Object.assign(up, { statusCode: same ? 304 : 200, headers: { ...Object.fromEntries(told), age: String(Math.round((Date.now() - since) / 1000)) } });
}

function createShared(room = ROOM) {
  const kept = new Map(); // name -> { body, headers, since, until, size }, the longest unused first; without a body: known not to be for everybody
  const coming = new Map(); // name -> those who wait for the one that is fetching it
  let held = 0;
  let loose = 0; // bytes of files that are still on their way: they may take as much room again

  function put(name, it) {
    held += (it.size = 1000 + name.length + (it.body?.length || 0)) - (kept.get(name)?.size || 0);
    kept.delete(name);
    kept.set(name, it);
    for (const [k, old] of kept) { if (held <= room) break; kept.delete(k); held -= old.size; }
  }

  /** The name of a file here, '' when the request is not one that others could make too. */
  const nameOf = (headers, page, address) => (Object.keys(headers).every((k) => USUAL.has(k) || k.startsWith('sec-fetch-')) ? [address, page, headers.cookie ? 'cookies' : '', ...CHOSEN_BY.map((k) => headers[k])].join('\n') : '');

  /**
   * Calls hit(answer) when the file is here, or miss(keep) when it has to be fetched: keep(answer) then looks whether it may stay, and
   * keep() says that no answer came. Whoever asks for it in between waits for that.
   */
  function ask(name, headers, hit, miss, waited = false) {
    const anew = /no-cache/i.test(headers['cache-control']); // a reload with Ctrl+Shift
    const it = kept.get(name);
    const good = !anew && it && Date.now() < it.until;
    if (good && it.body) { put(name, it); hit(answerOf(it, headers['if-none-match'])); return; }
    const first = !good && !anew && !waited && headers['sec-fetch-dest'] !== 'empty'; // what a script asks for may be long in coming
    const others = first && coming.get(name);
    if (others) {
      const go = () => { clearTimeout(timer); others.delete(go); ask(name, headers, hit, miss, true); };
      const timer = setTimeout(go, PATIENCE);
      others.add(go);
      return;
    }
    let line = first && new Set();
    if (line) coming.set(name, line);
    const free = () => { if (!line) return; const all = [...line]; line = null; coming.delete(name); for (const go of all) go(); };
    miss((up) => {
      const life = up ? lifeOf(up, Boolean(headers.cookie)) : 0;
      if (up && !life && up.statusCode !== 304) put(name, { until: Date.now() + 600_000 });
      if (!life) { free(); return; }
      const age = Number(up.headers.age) || 0;
      const now = Date.now();
      const times = { headers: up.headers, since: now - age * 1000, until: now + life * 1000 };
      let parts = []; let size = 0;
      const drop = () => { if (parts) loose -= size; parts = null; };
      up.once('close', drop);
      const { push } = up;
      up.push = (chunk, ...rest) => { // every piece passes here once, whoever reads it
        if (chunk && parts) { size += chunk.length; loose += chunk.length; parts.push(chunk); if (size > BIGGEST || loose > room) { drop(); free(); } }
        const more = push.call(up, chunk, ...rest);
        if (chunk === null) { if (up.complete && parts) put(name, { ...times, body: Buffer.concat(parts) }); drop(); free(); }
        return more;
      };
    });
  }

  return { nameOf, ask };
}

module.exports = { createShared };
