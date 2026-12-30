'use strict';
/**
 * AWprox's proxy engine. A page's address is /ax/~<base64url of the site's origin>/<path>?<query>, so its relative links
 * resolve correctly by themselves. This server fetches the page, drops the headers that would stop it working inside AWprox
 * and puts the engine's page script (/ax/rt.js) first. In the browser the engine's worker (public/ax/sw.js) sends every other
 * request through here, and rt.js keeps links, forms, frames, workers and WebSockets inside the engine.
 *   "~"   the page's scripts read the site's own address, not AWprox's (public/ax/script.js). Without it nothing in a script
 *         is changed: now.gg's games (PLAIN), and files AWprox itself asks for (icons, films).
 *   /axt/ is the same engine through Tor (server/tor.js), for signed-in accounts only: Tor looks every name up, and nothing on
 *         those addresses ever goes out directly. Its cookies live under /axt/, apart from the direct ones. /axi/ is the same
 *         through I2P (server/i2p.js), on the same terms.
 * Every page gets a rule (Content-Security-Policy) for what the worker never sees, such as frames. A page the worker does not
 * have (a sandboxed frame, or after Ctrl+Shift+R) may load nothing but engine addresses, and all of its addresses are changed.
 * With PROXY_SUBDOMAIN websites get an address of their own (web.example.com for AWprox at example.com), so a website never
 * runs where the AWprox account is signed in. That address answers for the engine only.
 * The site's cookies are kept in the visitor's browser under AWprox names (public/ax/cookies.js); AWprox's own are never sent on.
 * Destinations pass a guard (server/net-guard.js): no private, local or blocked addresses.
 */
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const os = require('node:os');
const tls = require('node:tls');
const zlib = require('node:zlib');
const { Transform, pipeline } = require('node:stream');
const { createGuard, onlyIn } = require('./net-guard.js');
const { clientIp } = require('./client-ip.js');
const { AwxCookies } = require('../public/ax/cookies.js'); // these two are also part of every page's own script
const { AwxHtml } = require('../public/ax/html.js');
const { AwxScript } = require('../public/ax/script.js');
const { createFiles } = require('./awx-files.js');
const { createScripts, linker, UNPACK } = require('./awx-scripts.js');
const { createShared } = require('./awx-shared.js');
const { createPqc } = require('./pqc.js');

const ADDRESS = /^\/(ax[ti]?)\/(~?)([A-Za-z0-9_-]+)(\/[^?]*)?(\?.*)?$/;
const OWN = /^\/ax[ti]?\/(?:rt\.js|worker\.js|sw\.js|host|enter)(?:\?|$)/; // the engine's own addresses
const PLAIN = /(?:^|\.)now\.gg$/; // with its scripts changed now.gg shows more ads and stops loading some games (tried 2026-12-22)
const MAX_BUSY = 2048; // requests one internet address may have in flight: a whole school can share one, and a heavy page makes 100-200 at once
const LANES = 16; // see createLanes
const SOON = 500; // ms
const KNOCK = 4000; // ms a site has for a connection to come about before a second one is tried: the first knock can get lost, and the system takes 20 seconds to notice
const BODY_KEPT = 64 * 1024; // bytes of a form that are kept until the site answers, in case it has to be sent again
const FILE_MAX = 32 * 1024 * 1024; // a bigger script goes on as it is
const waitMax = () => Math.max(64 * 1024 * 1024, os.totalmem() / 8); // bytes one internet address, so maybe a whole school, may have waiting here for the rest of their files
const DAY = 86400;
// A page that names no type of its own: a browser would look inside, and may well find one.
const UNSAID = /^\s*(?:$|;|\*\/\*|(?:application|unknown)\/unknown)/i;
const XML = /^\s*(?:text|application|image)\/(?:[\w.-]+\+)?xml\b/i;
const TRICKY = /<!ENTITY(?!\s{1,20}[\w.:-]{1,99}\s{1,20}(?:"[^"<&%]{0,500}"|'[^'<&%]{0,500}')\s{0,20}>)/i; // XML that can make up markup nobody sees before the browser does: only plain words may have a short name
const BARE = "sandbox; default-src 'none'"; // for what is no page of a website: another one could frame it and use its window
// What a page may not ask the browser for, which would then connect by itself, past the worker: its own sign-in service (FedCM), passkeys,
// payments, requests for later. The site's own list is left out: one mistake in it and none of this would count.
const POLICY = ['identity-credentials-get', 'digital-credentials-get', 'digital-credentials-create', 'publickey-credentials-get', 'publickey-credentials-create', 'payment', 'deferred-fetch', 'deferred-fetch-minimal'].map((f) => `${f}=()`).join(', ');
const NETWORK = { axt: 'Tor', axi: 'I2P' }; // the addresses that only go out through one of them
const OPENS = /^(?:document|iframe|frame|embed|object)$/; // what a request is for when its answer is a page
const { BROTLI_PARAM_QUALITY: QUALITY, BROTLI_OPERATION_FLUSH, Z_SYNC_FLUSH } = zlib.constants;

const enc = (origin) => Buffer.from(origin).toString('base64url');
/** The http(s) origin a base64url segment names, or null. */
function originOf(segment) {
  try {
    const text = Buffer.from(segment, 'base64url').toString();
    const u = new URL(text);
    return /^https?:$/.test(u.protocol) && u.origin === text ? text : null;
  } catch { return null; }
}
/** The engine address (under `root`, "ax" or "axt", with "~" as `mark` or without) of a real http(s) URL; any other address is returned unchanged. */
function proxied(url, root, mark) {
  const u = new URL(url);
  return /^https?:$/.test(u.protocol) ? `/${root}/${mark}${enc(u.origin)}${u.pathname}${u.search}${u.hash}` : u.href;
}
/**
 * The real URL behind an engine address on this server (a full URL, as in a Referer header), or null. Here and everywhere: site and
 * path are put together, not resolved, because resolving a path that starts with "//" leads to another site, with this one's cookies.
 */
function realOf(href) {
  try {
    const u = new URL(href);
    const m = ADDRESS.exec(u.pathname + u.search);
    const origin = m && originOf(m[3]);
    return origin ? new URL(origin + (m[4] || '/') + (m[5] || '')) : null;
  } catch { return null; }
}
/** Whether two hosts belong together (www.example.com and cdn.example.com), near enough for a Sec-Fetch-Site header. */
const together = (a, b) => { const s = (h) => h.split('.').slice(/\.(?:co|com|org|net|gov|ac|edu)\.[a-z]{2}$/.test(h) ? -3 : -2).join('.'); return s(a) === s(b); };

/** Keep-alive agents whose connections go through Tor or I2P (`network`): no lookup here, the name goes to that network. `secureWith`: more for TLS (server/pqc.js). */
function tunnelAgents(network, secureWith = {}) {
  const via = (Agent, secure) => {
    const agent = new Agent({ keepAlive: true });
    agent.createConnection = (o, done) => {
      network.connect(o.host, Number(o.port)).then((socket) => done(null, secure
        ? tls.connect({ socket, host: o.host, servername: net.isIP(o.host) ? undefined : o.servername || o.host, ALPNProtocols: ['http/1.1'], ...secureWith })
        : socket), done);
    };
    return agent;
  };
  return { 'http:': via(http.Agent, false), 'https:': via(https.Agent, true) };
}

/**
 * A page asks one site for a hundred files at once, and a new connection for each, with its own encryption, takes longer than a few that are
 * used again and again (2026-12-24: GitHub's 90 files were there after 0.87 instead of 1.13 seconds). So a request
 * waits its turn while LANES others are on their way to the same site; more may go when many wait. Nobody waits longer than SOON, and a
 * request that takes longer than that no longer counts: films, chats and slow sites hold nobody up.
 * Returns turn(site, go): go(done) runs when it is this request's turn; done() says that its connection is free again.
 */
function createLanes() {
  const sites = new Map(); // site -> { busy, waiting }
  return (name, go) => {
    const site = sites.get(name) || { busy: 0, waiting: new Set() };
    const next = () => {
      for (const first of site.waiting) { if (site.busy >= LANES + site.waiting.size / 8) break; first(); }
      if (!site.busy) sites.delete(name);
    };
    const start = () => {
      clearTimeout(timer);
      site.waiting.delete(start);
      let counts = true;
      const done = () => { if (!counts) return; counts = false; clearTimeout(timer); site.busy -= 1; next(); };
      timer = setTimeout(done, SOON);
      site.busy += 1;
      go(done);
    };
    let timer = setTimeout(start, SOON);
    sites.set(name, site);
    site.waiting.add(start);
    next();
  };
}

// Never sent to a website: hop-by-hop headers, the visitor's address (added by Cloudflare or another proxy in front) and
// AWprox's own cookies (only the site's own cookies go, as public/ax/cookies.js sorts them).
const DROP_OUT = new Set(['host', 'connection', 'keep-alive', 'proxy-connection', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'cookie', 'origin', 'referer', 'forwarded', 'via', 'x-real-ip', 'true-client-ip', 'cdn-loop', 'accept-encoding', 'service-worker', 'service-worker-navigation-preload']);
const dropOut = (name) => DROP_OUT.has(name) || name.startsWith('x-forwarded-') || name.startsWith('x-awx-') || name.startsWith('cf-');
// Never passed back: headers that would stop a page working inside AWprox, or that would act on AWprox's own address.
const DROP_IN = new Set(['connection', 'keep-alive', 'transfer-encoding', 'content-security-policy', 'content-security-policy-report-only', 'x-frame-options', 'strict-transport-security', 'cross-origin-opener-policy', 'cross-origin-embedder-policy', 'cross-origin-resource-policy', 'clear-site-data', 'alt-svc', 'report-to', 'reporting-endpoints', 'nel', 'refresh', 'set-cookie', 'location', 'speculation-rules', 'service-worker-allowed', 'origin-agent-cluster', 'critical-ch', 'x-dns-prefetch-control', 'permissions-policy', 'connection-allowlist', 'connection-allowlist-report-only', 'cdn-cache-control', 'cloudflare-cdn-cache-control', 'surrogate-control']);
const dropIn = (name) => DROP_IN.has(name) || /^x-(?:accel-|sendfile)/.test(name); // orders for a web server in front, such as nginx: a website could have it answer with another page of AWprox
const DECODERS = { gzip: zlib.createGunzip, 'x-gzip': zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress };

/** Why a website could not be reached, for people. */
const WHY = {
  ENOTFOUND: 'there is no website at this address', EAI_AGAIN: 'its name could not be looked up', ECONNREFUSED: 'it refused the connection', ECONNRESET: 'it closed the connection', EPIPE: 'it closed the connection',
  CERT_HAS_EXPIRED: 'its security certificate has expired', ERR_TLS_CERT_ALTNAME_INVALID: 'its security certificate is for another address', DEPTH_ZERO_SELF_SIGNED_CERT: 'nobody vouches for its security certificate',
};
const reason = (err) => `(${WHY[err.code] ? `${WHY[err.code]}, ` : ''}${err.code || err.message})`;

/** What a WWW-Authenticate header asks for: { realm } of HTTP Basic (null: it does not ask for that), and whether for another kind the browser knows. */
function asksFor(header) {
  let scheme = ''; let realm = null; let others = false;
  for (const [, word, value] of header.matchAll(/([^\s,="]+)\s*(?:=\s*("(?:[^"\\]|\\.)*"|[^\s,"]*))?/g)) {
    if (value === undefined) { scheme = word.toLowerCase(); if (scheme === 'basic') realm ??= ''; else others ||= /^(?:digest|ntlm|negotiate)$/.test(scheme); } else if (scheme === 'basic' && /^realm$/i.test(word)) realm ||= value.replace(/["\\]/g, '');
  }
  return { realm, others };
}

const LINK = /^\s*<([^<>\s]*)>((?:\s*;\s*[\w*-]+(?:\s*=\s*(?:"[^"\\]*"|[^\s;,"\\]+))?)*)\s*$/;
/** Of a Link header only the files to load early (at `to(address)`): every other kind could make the browser connect to a website by itself. */
const early = (link, to) => link.split(/,(?=\s*<)/).map((l) => LINK.exec(l)).filter((m) => m && m[2].match(/;\s*rel\b/gi)?.length === 1 && /;\s*rel\s*=\s*"?\s*(?:module)?preload\s*(?:"|;|$)/i.test(m[2])).flatMap((m) => { try { return [`<${to(m[1])}>${m[2]}`]; } catch { return []; /* no address */ } }).join(', ');

/** The site's Set-Cookie lines as AWprox keeps them (public/ax/cookies.js). `held`: the visitor's Cookie header; it grows with each, for the shared budget of domain cookies. */
function keepCookies(lines, held, where) {
  return (lines || []).flatMap((line) => { const c = AwxCookies.keep(line, { ...where, all: held }); if (!c) return []; held += `; ${c.slice(0, c.indexOf(';'))}`; return [c]; });
}

/** Bytes to text for addresses in a page: its own encoding, UTF-8 when it does not say. */
function decoder(type) {
  const label = /charset\s*=\s*"?([\w-]+)/i.exec(type || '')?.[1] || 'utf-8';
  let d; try { d = new TextDecoder(label); } catch { d = new TextDecoder(); }
  return (s) => (/[^\0-\x7f]/.test(s) ? d.decode(Buffer.from(s, 'latin1')) : s);
}

/**
 * In some encodings (UTF-16, ISO-2022-JP) markup does not look like markup byte by byte. Pages in one of those are read here and go on as
 * UTF-8, with the mark at their start that says so. In all others the sign that switches to such an alphabet is taken out.
 */
function readable(type) {
  let read = null; let start = Buffer.alloc(0);
  return (chunk, last) => {
    if (start) {
      start = Buffer.concat([start, chunk]);
      if (start.length < 1024 && !last) return ''; // a page says its encoding within its first 1024 bytes
      const [x, y] = start; const said = `${type} ${start.toString('latin1', 0, 1024)}`;
      const wide = x === 0xff && y === 0xfe ? 'utf-16le' : x === 0xfe && y === 0xff ? 'utf-16be' : /charset\s*=\s*["']?\s*(iso-2022-jp|csiso2022jp)/i.test(said) ? 'iso-2022-jp' : /charset\s*=\s*["']?\s*(utf-16(?:le|be)?|ucs-2|unicode)/i.exec(type)?.[1];
      if (wide) read = new TextDecoder(wide);
      chunk = start; start = null;
      if (read) return `\xef\xbb\xbf${Buffer.from(read.decode(chunk, { stream: !last })).toString('latin1')}`;
    }
    return read ? Buffer.from(read.decode(chunk, { stream: !last })).toString('latin1') : chunk.toString('latin1').replaceAll('\x1b', '');
  };
}

/** Changes a page as it streams through (public/ax/html.js). Bytes are handled as latin1, so any encoding passes unchanged. */
function pageStream({ type, ...options }) {
  const page = AwxHtml.rewriter(options); const read = readable(type);
  const none = Buffer.alloc(0);
  return new Transform({
    // A throw in here would end the whole server; this way it only ends the page.
    transform(chunk, _encoding, done) { let out; try { out = Buffer.from(page.push(read(chunk, false)), 'latin1'); } catch (err) { done(err); return; } done(null, out); },
    flush(done) { let out; try { out = Buffer.from(page.push(read(none, true)) + page.end(), 'latin1'); } catch (err) { done(err); return; } done(null, out); },
  });
}

/** The best packing the browser reads. */
const packing = (req) => { const a = String(req.headers['accept-encoding'] || ''); return /\bbr\b/.test(a) ? 'br' : /\bgzip\b/.test(a) ? 'gzip' : ''; };
/** Packs a page piece by piece: what the site has sent so far reaches the browser at once. */
const PACK = { br: () => zlib.createBrotliCompress({ flush: BROTLI_OPERATION_FLUSH, params: { [QUALITY]: 4 } }), gzip: () => zlib.createGzip({ level: 5, flush: Z_SYNC_FLUSH }) };

/**
 * `tor`, `i2p`: server/tor.js and server/i2p.js (connect() is null when off). `signedIn(req)`: whether the request comes
 * from a signed-in account (not a guest), which both require. `pqc`: how TLS connections to websites agree on keys (server/pqc.js).
 */
function createAwxEngine({ config, log = console, tor = null, i2p = null, signedIn = async () => false, enter = () => '', pqc = createPqc('hybrid') }) {
  const pc = config.proxy;
  const enabled = Boolean(pc.enabled);
  const guard = createGuard({ allowPrivate: pc.allowPrivate, allowLoopback: pc.allowLoopback, allowDirectIp: pc.allowDirectIp, blockedPorts: pc.blockedPorts, blockedHostnames: pc.blockedHostnames, dnsTtlSeconds: pc.dnsTtlSeconds });
  const agents = {
    ax: { 'http:': new http.Agent({ keepAlive: true, lookup: guard.lookup }), 'https:': new https.Agent({ keepAlive: true, lookup: guard.lookup, ...pqc.options }) },
    axt: tor?.connect ? tunnelAgents(tor, pqc.options) : null,
    axi: i2p?.connect ? tunnelAgents(i2p, pqc.options) : null,
  };
  const turn = createLanes();
  const shared = createShared();
  const busy = new Map();
  const sockets = new Map(); // visitor -> their open WebSockets
  const waiting = new Map(); // visitor -> bytes of files not all here yet
  const portOf = (u) => Number(u.port) || (/^(https|wss):$/.test(u.protocol) ? 443 : 80);
  const ipOf = (req) => clientIp(req.socket.remoteAddress, req.headers['x-forwarded-for'], config.trustProxy);
  const files = createFiles({ publicDir: config.publicDir, live: !config.isProd });
  const scripts = createScripts();

  /**
   * Which of AWprox's addresses a request came to: { kind: "one" (websites share AWprox's address), "app" (AWprox's, when websites
   * have their own) or "web" (the websites' own), app, web }. An IP address or a bare name has no subdomains, except localhost: browsers
   * lead every name below it to this computer (RFC 6761).
   */
  function place(req) {
    const host = String(req.headers.host || '').toLowerCase();
    if (!pc.subdomain || !/^(?:(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*|localhost)(?::\d+)?$/.test(host)) return { kind: 'one', app: host, web: '' };
    if (host.startsWith(`${pc.subdomain}.`)) return { kind: 'web', app: host.slice(pc.subdomain.length + 1), web: host };
    return { kind: 'app', app: host, web: `${pc.subdomain}.${host.replace(/^www\./, '')}` };
  }

  /** What a page may load. `full`: it has no worker, so nothing but engine addresses. `ours`: AWprox's own helper page, which no website may show. */
  function pageRule({ app, kind }, full, root, ours = false) {
    const rule = [
      "frame-src 'self'" + (root !== 'ax' ? '' : full ? ' blob: data:' : ' blob:'), root === 'ax' ? "object-src 'self' blob:" : "object-src 'none'", "form-action 'self'", "base-uri 'self'",
      full ? "connect-src 'self' blob: data:" : "connect-src 'self' http: https: blob: data:", // WebSockets must go through the engine
      `frame-ancestors ${kind === 'web' ? `${ours ? '' : "'self' "}${app} www.${app}` : "'self'"}`,
    ];
    if (full) rule.unshift("default-src 'self' 'unsafe-inline' 'unsafe-eval' blob: data:");
    return rule.join('; ');
  }
  /**
   * The browser's own lock (Chrome 152 and later): a document or worker connects to this address only, whatever it tries, hints and
   * calls included. Through Tor and I2P calls stay blocked, because they would show the visitor's address.
   */
  const lock = (root) => `(response-origin); redirects=allow${root === 'ax' ? '; webrtc=allow' : ''}`;
  const tagFor = (flags) => `<script src="/ax/rt.js?${files.version}"${flags ? ` data-awx="${flags}"` : ''}></script>`;

  function fail(req, res, status, message) {
    if (res.headersSent) { res.destroy(); return; }
    const text = String(message).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
    const root = /^\/(ax[ti]?)\//.exec(req.url || '')?.[1] || 'ax';
    res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': pageRule(place(req), true, 'ax'), ...(root !== 'ax' && { 'connection-allowlist': lock(root) }) });
    res.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">${tagFor('error')}<title>AWprox</title>
<style>body{display:grid;place-content:center;justify-items:center;gap:1rem;min-height:85vh;margin:0;padding:1rem;font:1rem/1.5 system-ui;text-align:center;background:#0b121a;color:#eef7f5}h1,p{margin:0;max-width:34rem}h1{font-size:1.4rem}p{color:#aabfc2;overflow-wrap:anywhere}button{padding:.6rem 1.2rem;border:0;border-radius:10px;background:#63e5cf;color:#05211d;font:600 1rem system-ui;cursor:pointer}</style>
<h1>This page did not open</h1><p>${text}</p><button onclick="location.reload()">Try again</button>`);
  }

  /** Why a Tor or I2P address may not be used for this request ([status, text]), or null. */
  async function tunnelRefusal(req, root) {
    if (!agents[root]) return [503, `${NETWORK[root]} is not set up on this server.`];
    return (await signedIn(req).catch(() => false)) ? null : [403, `Sign in to use ${NETWORK[root]}.`];
  }

  /** Why an address stays closed: the server's rules for addresses and, straight, names of Tor and I2P and, with PQC_MODE=pq, no encryption at all. */
  function refusal(target, root) {
    const why = guard.refusal(target.hostname, portOf(target));
    if (why || root !== 'ax') return why;
    const network = onlyIn(target.hostname);
    if (network) return `only ${network} knows ${target.hostname}. Choose "Through ${network}" in the connection panel first`;
    return target.protocol === 'http:' && pqc.active === 'pq' ? `${target.host} has no encryption (http://), and this server allows nothing without post-quantum encryption (PQC_MODE=pq)` : '';
  }
  /** How to ask for something on a connection of its own, never a kept one. */
  const alone = (root, protocol) => (root === 'ax' ? { agent: false, lookup: guard.lookup, ...(protocol === 'https:' && pqc.options) } : { createConnection: agents[root][protocol].createConnection });

  /** At most PROXY_CONNECTIONS_PER_IP open WebSockets per internet address. */
  function limitConnections(req, socket) {
    const ip = ipOf(req);
    const mine = sockets.get(ip) || new Set();
    if (mine.size >= pc.connectionsPerIp) return false;
    sockets.set(ip, mine.add(socket));
    socket.once('close', () => { mine.delete(socket); if (!mine.size) sockets.delete(ip); });
    return true;
  }

  /** Whether a request is for a website (maintenance mode stops those; the engine's own files are nobody's page). */
  const shouldRoute = (req) => enabled && !OWN.test(req.url || '') && ADDRESS.test(req.url || '');

  function handleRequest(req, res) {
    const here = place(req);
    const m = enabled && !OWN.test(req.url || '') && ADDRESS.exec(req.url || '');
    if (!m) {
      if (enabled && files.send(req, res, { 'content-security-policy': pageRule(here, true, 'ax', true), 'connection-allowlist': lock('axt') })) return true;
      if (enabled && here.kind === 'web' && req.url === '/ax/enter' && req.method === 'POST') { // a ticket for the cookie (server/awx-pass.js)
        let ticket = '';
        req.on('data', (c) => { ticket += c; if (ticket.length > 1000) req.destroy(); });
        req.on('end', () => { const cookie = enter(ticket); res.writeHead(cookie ? 204 : 403, { 'cache-control': 'no-store', ...(cookie && { 'set-cookie': cookie }) }); res.end(); });
        return true;
      }
      if (here.kind !== 'web') return false;
      res.writeHead(404, { 'content-type': 'text/plain', 'cache-control': 'no-store', 'content-security-policy': BARE }); // websites' own address: nothing of AWprox itself
      res.end('Not found');
      return true;
    }
    const [, root, mark, segment, path, query = ''] = m;
    const dest = req.headers['x-awx-dest'] || req.headers['sec-fetch-dest'] || '';
    const origin = originOf(segment);
    if (!origin) { fail(req, res, 400, 'That is not a web address the AWprox engine can open.'); return true; }
    // AWprox's own address only serves files it shows itself (icons, films), never a page or a script of a website.
    if (here.kind === 'app' && (mark || !/^(?:image|audio|video|track|empty|)$/.test(dest))) { fail(req, res, 403, `Websites open at ${here.web}.`); return true; }
    const reads = req.method === 'GET' || req.method === 'HEAD';
    const move = (to) => { // a form keeps its text (307), and the page of a tab is still that
      res.writeHead(reads ? 302 : 307, { location: to, 'cache-control': 'no-store', ...(AwxCookies.opening(req.headers.cookie, req.url) && { 'set-cookie': AwxCookies.open(to, `/${root}/`) }) });
      res.end();
      return true;
    };
    if (req.headers['service-worker']) { fail(req, res, 403, 'Websites cannot add service workers inside the AWprox engine.'); return true; } // one of theirs would answer for its pages instead of ours
    if (path === undefined) return move(`/${root}/${mark}${segment}/${query}`);
    const target = new URL(origin + path + query);
    if (mark && PLAIN.test(target.hostname) && (!dest || OPENS.test(dest))) return move(proxied(target, root, ''));
    const why = refusal(target, root);
    if (why) { fail(req, res, 403, `Refused: ${why}.`); return true; }

    if (res.destroyed) return true; // the visitor left while somebody looked up who they are
    const ip = ipOf(req);
    if ((busy.get(ip) || 0) >= MAX_BUSY) { fail(req, res, 429, 'Too many pages are loading at once. Try again in a moment.'); return true; }
    busy.set(ip, (busy.get(ip) || 0) + 1);
    let keep = () => {}; // told of the site's answer, for the next visitor (server/awx-shared.js)
    let asked = null; // the request to the site
    res.once('close', () => {
      const left = (busy.get(ip) || 1) - 1;
      if (left > 0) busy.set(ip, left); else busy.delete(ip);
      keep();
      if (!res.writableFinished) asked?.destroy(); // the visitor went away: stop fetching
    });

    const opens = dest ? OPENS.test(dest) : null; // null: an old browser that does not say
    // The worker asked for this page, or the browser did while the worker was waking up: it will route what the page loads.
    const full = root !== 'ax' || (!req.headers['x-awx-worker'] && !req.headers['service-worker-navigation-preload']);
    const anonymous = Boolean(req.headers['x-awx-cookies']); // a script asked for it without cookies
    // One address has several answers here (a page with the worker or without, a script changed or as it is), and the browser must not
    // take one for another: each kind has its own mark at the end of its ETag, with this engine's version.
    const variant = opens !== false ? (full ? 'f' : 'p') : mark && dest === 'script' ? 's' : mark && /^(?:shared)?worker$/.test(dest) ? 'w' : root !== 'ax' && dest === 'style' ? 'c' : '';
    const ours = variant && `~awx${files.version}${variant}"`;
    const base = `/${root}/${mark}${segment}/`;
    let tab = false; // this is the page of a tab, not one inside a page
    const limit = opens === false ? 120000 : 30000; // some sites hold a page's own requests open until there is news
    let tries = 0;
    let sent = []; // the form so far, null when it is too big to keep
    const { headers, page } = outgoing();
    const fetchIt = () => turn(origin, (done) => { if (res.destroyed) done(); else send(done); });
    const name = root === 'ax' && opens === false && req.method === 'GET' ? shared.nameOf(headers, page, target.href) : '';
    if (name) {
      shared.ask(name, headers, (up) => { if (!res.destroyed) take(up); }, (told) => { keep = told; fetchIt(); });
    } else if (root === 'ax') fetchIt();
    else tunnelRefusal(req, root).then((no) => (no ? fail(req, res, ...no) : send()));
    return true;

    /** Sends the request once more, on a new connection, when that is still possible: a request goes out twice at most. */
    function again() {
      if (tries > 1 || res.headersSent || res.destroyed) return false;
      send();
      return true;
    }

    /** What the site is told: { headers, page: the origin of the page that asks }. */
    function outgoing() {
      const headers = {};
      for (const [k, v] of Object.entries(req.headers)) if (!dropOut(k)) headers[k] = v;
      headers.host = target.host;
      headers['accept-encoding'] = 'gzip, deflate, br';
      // The copy the browser has is asked for under the site's own mark. One of another kind, or by an older engine, has to come anew.
      if (headers['if-none-match']) {
        const marks = headers['if-none-match'].split(/,\s*/).filter((m) => (variant ? m.endsWith(ours) : !/~awx\w*"$/.test(m))).map((m) => (variant ? `${m.slice(0, -ours.length)}"` : m));
        if (marks.length) headers['if-none-match'] = marks.join(', '); else { delete headers['if-none-match']; delete headers['if-modified-since']; }
      }
      const jar = anonymous ? '' : AwxCookies.visible(req.headers.cookie, target.hostname);
      if (jar) headers.cookie = jar;
      const seenFrom = req.headers.referer && realOf(req.headers.referer);
      if (seenFrom) headers.referer = opens && seenFrom.origin !== origin ? `${seenFrom.origin}/` : seenFrom.href;
      let from = seenFrom || null; // the real page that asked: the worker knows it also when the page sends no Referer
      if (req.headers['x-awx-from']) try { from = new URL(req.headers['x-awx-from']); } catch { /* not an address */ }
      const mode = req.headers['x-awx-mode'] || req.headers['sec-fetch-mode'];
      if (req.headers.origin || (mode === 'cors' && from && from.origin !== origin)) headers.origin = from ? from.origin : origin;
      if (req.headers['sec-fetch-dest']) {
        // The page in a tab is a page of its own to the site, though it is a frame in AWprox: Instagram leaves its sign-in form out of frames.
        tab = Boolean(opens && (!from || AwxCookies.opening(req.headers.cookie, req.url)));
        headers['sec-fetch-dest'] = tab ? 'document' : dest;
        if (opens || mode) headers['sec-fetch-mode'] = opens ? 'navigate' : mode;
        headers['sec-fetch-site'] = !from ? (opens ? 'none' : 'same-origin') : from.origin === origin ? 'same-origin' : together(from.hostname, target.hostname) ? 'same-site' : 'cross-site';
      }
      return { headers, page: from ? from.origin : '' };
    }

    /** `done()` is called when the connection is free again. */
    function send(done = () => {}) {
      tries += 1;
      const at = Date.now();
      let out;
      try {
        out = (target.protocol === 'https:' ? https : http).request({ protocol: target.protocol, hostname: target.hostname.replace(/^\[|\]$/g, ''), port: portOf(target), path: target.pathname + target.search, method: req.method, headers, timeout: limit, ...(tries > 1 ? alone(root, target.protocol) : { agent: agents[root][target.protocol] }) });
      } catch (err) {
        done();
        fail(req, res, 502, `${target.host} could not be reached ${reason(err)}.`);
        return;
      }
      out.once('close', () => setImmediate(done)); // the agent has the connection back by then
      const wait = tries === 1 ? KNOCK : limit;
      let there = false; // the connection
      out.once('socket', (s) => {
        there = !s.connecting;
        s.setTimeout(there ? limit : wait);
        if (!there) s.once('connect', () => { there = true; s.setTimeout(limit); });
      });
      out.on('timeout', () => out.destroy(Object.assign(new Error('no answer'), { code: 'ETIMEDOUT' })));
      out.on('error', (err) => {
        if (out.res) return; // the answer had begun (whoever reads it sees it break off), or is all here and the site sent more than it had announced
        // The connection broke before any answer. A form only goes out again when a kept connection broke at once: the site was just closing
        // it. Otherwise it may have arrived.
        if (/^(?:ECONNRESET|EPIPE)$/.test(err.code) && (reads || (out.reusedSocket && sent && Date.now() - at < 1000)) && again()) return;
        if (err.code === 'ETIMEDOUT' && !there && sent && again()) return; // nothing of the request went out yet
        if (err.code === 'EAWXBLOCKED') fail(req, res, 403, `Refused: ${err.message}.`);
        else if (err.code === 'ETIMEDOUT') fail(req, res, 504, `${target.host} did not answer.`);
        else if (pqc.turnedDown(err)) fail(req, res, 502, `${target.host} has no post-quantum encryption, and this server allows nothing else (PQC_MODE=pq). Its owner can allow both with PQC_MODE=hybrid.`);
        else fail(req, res, 502, `${target.host} could not be reached${NETWORK[root] ? ` through ${NETWORK[root]}` : ''} ${reason(err)}.`);
      });
      out.on('response', (up) => {
        out.setTimeout(0); // headers are here; a slow stream (video, long polling) is not an error
        keep(up);
        take(up);
      });
      asked = out;
      if (reads) { out.end(); return; }
      if (tries > 1) for (const c of sent) out.write(c);
      else req.on('data', (c) => { if (sent && sent.reduce((n, x) => n + x.length, c.length) <= BODY_KEPT) sent.push(c); else sent = null; });
      req.pipe(out);
    }

    function take(up) {
      try { answer(up); } catch (err) { up.destroy(); fail(req, res, 502, `${target.host} sent an answer AWprox could not pass on (${err.code || err.message}).`); }
    }

    /** Passes the site's answer on. `seen`: { body, type } of one that named no type, once its start was looked at. */
    function answer(up, seen = null) {
      const back = {};
      for (const [k, v] of Object.entries(up.headers)) if (!dropIn(k)) back[k] = v;
      const strict = root !== 'ax'; // through Tor or I2P: every address is an engine address, and the browser is told to allow no other
      const link = strict ? (at) => linker(at, `/${root}/${mark}`).module : () => null;
      if (back.link) { back.link = early(back.link, (v) => (full ? proxied(new URL(v, target), root, mark) : v)); if (!back.link) delete back.link; }
      if (up.headers.location) { try { back.location = proxied(new URL(up.headers.location, target), root, mark); } catch { /* a broken Location is left out */ } }
      const held = String(req.headers.cookie || '');
      const cookies = AwxCookies.stale(held, base);
      if (back.location && opens && AwxCookies.opening(held, req.url)) cookies.push(AwxCookies.open(back.location, `/${root}/`)); // still the tab's own page after the redirect
      if (!anonymous) cookies.push(...keepCookies(up.headers['set-cookie'], held, { base, hostname: target.hostname }));
      if (cookies.length) back['set-cookie'] = cookies;
      // The browser keeps passwords (HTTP Basic) by the realm's name and sends them by itself, and all websites share one address: each has
      // realms of its own here. Nothing else of what the site wrote goes on, and the other kinds do not work through a proxy.
      if (back['www-authenticate']) {
        const { realm, others } = asksFor(back['www-authenticate']);
        if (realm !== null) back['www-authenticate'] = `Basic realm="${target.host}${realm && `: ${realm}`}"`;
        else if (others) delete back['www-authenticate'];
      }

      const source = seen?.body || up;
      let type = seen ? seen.type : up.headers['content-type'] || '';
      const coding = seen ? '' : String(up.headers['content-encoding'] || '').trim().toLowerCase().replace(/^identity$/, '');
      // Chrome shows no PDF in a frame that may not lead the whole tab away, as AWprox's tabs are, and through Tor and I2P none is shown at
      // all (its links would go out directly): the browser saves it.
      if (/^\s*application\/(?:x-)?pdf\b/i.test(type) && (dest === 'document' ? strict : tab)) back['content-disposition'] = String(back['content-disposition'] || '').replace(/^[^;]*/, 'attachment');
      const save = /^\s*attachment/i.test(back['content-disposition'] || ''); // the browser shows no page then, so the file stays as it is
      const empty = req.method === 'HEAD' || [204, 304].includes(up.statusCode);
      const readable = !empty && up.statusCode !== 206 && (!coding || Boolean(DECODERS[coding]));
      const unsaid = opens && !save && !seen && UNSAID.test(type);
      if (unsaid && !readable) type = 'text/html'; // it may be one
      else if (unsaid) { // as a browser does then: a "<" at the start makes it a page
        const plain = coding ? pipeline(up, DECODERS[coding](), () => {}) : up;
        plain.once('readable', () => {
          const start = plain.read() || Buffer.alloc(0);
          if (start.length) plain.unshift(start);
          try { answer(up, { body: plain, type: /^(?:\xef\xbb\xbf)?\s*(?:<|$)/.test(start.toString('latin1')) ? 'text/html' : '' }); } catch { up.destroy(); res.destroy(); }
        });
        plain.on('error', () => res.destroy());
        return;
      }
      if (seen && up.headers['content-encoding']) { delete back['content-encoding']; delete back['content-length']; }
      const html = !save && /^\s*(?:text\/html|application\/xhtml)/i.test(type);
      if (html && /^\s*application\/xhtml/i.test(type)) type = `text/html; charset=${/charset\s*=\s*"?([\w-]+)/i.exec(type)?.[1] || 'utf-8'}`; // as XML it could make up markup of its own
      const page = opens ?? html;
      const xml = page && !html && !save && XML.test(type);
      const file = (Boolean(mark) && /(?:java|ecma)script/i.test(type)) || /^[swc]$/.test(variant) || (strict && /^\s*text\/css/i.test(type)); // may be changed, depending on what it is for
      const pack = packing(req);
      const vary = (names) => { back.vary = [...new Set([...String(back.vary || '').split(/\s*,\s*/).filter(Boolean), ...names])].join(', '); };
      const edited = () => { // the body is not the site's any more
        delete back['content-length'];
        delete back['content-encoding'];
        delete back['accept-ranges'];
        delete back['last-modified']; // it would say a copy changed by an older engine is still good
        vary(['Accept-Encoding']);
        if (back['cache-control']) back['cache-control'] = back['cache-control'].replace(/\bmax-age\s*=\s*"?(\d+)"?/gi, (_all, n) => `max-age=${Math.min(n, DAY)}`).replace(/,\s*immutable\b|\bimmutable\s*,\s*/gi, '');
      };
      if (variant && back.etag) back.etag = back.etag.replace(/"$/, ours);

      // One address has several answers here, and no cache may mix them up: the browser's goes by Vary, Cloudflare's does not.
      if (page || file || strict) back['cdn-cache-control'] = 'no-store';
      if (file) vary(['Sec-Fetch-Dest', 'X-Awx-Dest']);
      if (page) {
        vary(['X-Awx-Worker', 'Service-Worker-Navigation-Preload']);
        // A drawing or a feed is shown, but nothing in it runs. Through Tor and I2P no file that is not a page may lend its window to the page
        // around it: the engine's script is not in there, and calls would show the visitor's address.
        const alone = xml || (strict && !html);
        back['content-security-policy'] = alone ? "sandbox; default-src 'self' data: blob: 'unsafe-inline'" : pageRule(here, full, root);
        back['permissions-policy'] = POLICY;
        back['x-dns-prefetch-control'] = 'off';
        if (type) back['x-content-type-options'] = 'nosniff'; // else the browser looks what it is: no page, that is known by now
        if (type) back['content-type'] = type;
        if (up.statusCode >= 400 && back['content-length'] === '0') { // some bot checks: a browser would say it too
          up.resume(); // the connection is good for the next request
          if (cookies.length) res.setHeader('set-cookie', cookies);
          fail(req, res, up.statusCode, `${target.host} refused to show this page (HTTP ${up.statusCode}).`);
          return;
        }
        if (here.kind === 'web') back['origin-agent-cluster'] = '?1'; // a heavy website does not slow AWprox's own pages down
      }
      if (/^(?:shared)?worker$/.test(dest)) back['content-security-policy'] = `connect-src 'self'${strict ? '' : ' http: https:'} blob: data:`; // WebSockets go through the engine in workers too
      if (strict && (page || /^(?:shared)?worker$/.test(dest))) back['connection-allowlist'] = lock(root);
      if (here.kind === 'app') back['content-security-policy'] = BARE; // AWprox's own address shows pictures of websites, whatever they turn out to be
      const broken = (why) => { up.destroy(); fail(req, res, 502, `${target.host} sent a page AWprox cannot ${why}.`); };

      /** Waits for the whole body. More than fits, or than one visitor may have waiting here, goes on to them as it comes. */
      const whole = (then) => {
        const parts = []; let size = 0; let over = false;
        const hold = (n) => { const sum = (waiting.get(ip) || 0) + n; if (sum > 0) waiting.set(ip, sum); else waiting.delete(ip); return sum; };
        const free = () => { if (!over) hold(-size); over = true; };
        res.once('close', free);
        const take = (c) => {
          parts.push(c); size += c.length;
          if (hold(c.length) <= waitMax() && size <= FILE_MAX) return;
          source.off('data', take); source.off('end', finish);
          if (size <= FILE_MAX) { back['cache-control'] = 'no-store'; delete back.etag; } // next time there may be room for it
          res.writeHead(up.statusCode, back); res.write(Buffer.concat(parts)); free();
          pipeline(source, res, () => {});
        };
        const finish = async () => { try { await then(Buffer.concat(parts)); } catch { res.destroy(); } finally { free(); } };
        source.on('data', take);
        source.once('end', finish);
        source.once('error', () => { free(); if (!reads || !again()) res.destroy(); }); // broke off: nothing of it has gone out yet
      };
      const send = (got, body) => {
        if (res.destroyed || res.headersSent) return;
        if (got) { edited(); if (got.coding) back['content-encoding'] = got.coding; back['content-length'] = got.body.length; }
        res.writeHead(up.statusCode, back);
        res.end(got ? got.body : body);
      };

      // HTML that a script fetched is data (often JSON under the wrong name), not a page.
      if (page && (html || xml) && here.kind !== 'app' && !empty) {
        if (!readable) { broken('read'); return; }
        const to = (v, b) => proxied(new URL(v, b), root, mark);
        if (xml) {
          whole(async (body) => {
            const text = UNPACK[coding](body, FILE_MAX); const parts = [];
            const stream = pageStream({ to, base: target.href, full: true, xml: true, type, text: decoder(type) }).on('error', () => res.destroy()).on('data', (c) => parts.push(c));
            stream.once('end', () => { const out = Buffer.concat(parts); if (TRICKY.test(out.toString('latin1'))) broken('show safely'); else send({ body: out, coding: '' }); });
            for (let i = 0; i < text.length && !res.destroyed; i += 65536) { stream.write(text.subarray(i, i + 65536)); await new Promise(setImmediate); } // others get their turn in between
            stream.end();
          });
          return;
        }
        edited();
        const stream = pageStream({ to, base: target.href, tag: tagFor(full && (reads ? 'full' : 'form')), full, type, text: decoder(type), script: mark ? (s, b) => AwxScript.rewrite(s, link(b)) : null, modules: strict });
        if (pack) back['content-encoding'] = pack;
        res.writeHead(up.statusCode, back);
        pipeline(...[source, coding && DECODERS[coding](), stream, pack && PACK[pack](), res].filter(Boolean), () => {});
        return;
      }
      const style = strict && (dest === 'style' || (!page && /^\s*text\/css/i.test(type)));
      if (style || (mark && /^(?:script|worker|sharedworker)$/.test(dest) && !/json|html|css|wasm|image/i.test(type))) {
        if (up.statusCode === 200 && readable && coding in UNPACK) {
          const kind = style ? 'style' : dest === 'script' ? 'script' : 'worker';
          // What a site makes for one visitor is never handed to another. Two of those can have the same date and length, so these name a file only for visitors without cookies.
          const everybodys = !strict && !up.headers['set-cookie'] && !/\b(?:private|no-store)\b/i.test(back['cache-control']) && !/cookie|\*/i.test(up.headers.vary);
          const version = everybodys && (up.headers.etag || (!headers.cookie && up.headers['last-modified'] && back['content-length'] && `${up.headers['last-modified']} ${back['content-length']}`));
          const job = { kind, coding, pack, start: kind === 'worker' ? `${files.worker}\n` : '', who: ip, keep: !strict, name: version && `${kind} ${pack} ${target.href} ${version}`, ...(strict && { base: target.href, prefix: `/${root}/${mark}` }) };
          const known = version ? scripts.known(job.name) : undefined;
          if (known) { up.destroy(); send(known); return; } // the same file as before, says the site: no need to wait for all of it
          whole(async (body) => send(await scripts.change({ ...job, body }), body));
          return;
        }
      }
      res.writeHead(up.statusCode, back);
      pipeline(source, res, () => {});
    }
  }

  /**
   * WebSockets: the engine address of the site's http(s) URL, asked for as an upgrade, with the page's origin at the end of the query (a
   * WebSocket names no page). Of the site's answer only the handshake goes on, and its cookies under AWprox's names: as it is, it could
   * set cookies for AWprox itself, or for another site.
   */
  function handleUpgrade(req, socket, head) {
    const m = enabled && !OWN.test(req.url || '') && ADDRESS.exec(req.url || '');
    if (!m) return false;
    const deny = (status) => { socket.end(`HTTP/1.1 ${status} ${http.STATUS_CODES[status] || 'No'}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); return true; };
    if (place(req).kind === 'app') return deny(403); // websites have their own address
    const [, root, mark, segment, path = '/', search = ''] = m;
    const origin = originOf(segment);
    if (!origin) return deny(400);
    const [query, page] = search.split(/[?&]awx-from=([\w-]*)$/);
    const target = new URL(origin + path + query);
    if (refusal(target, root)) return deny(403);
    const start = () => {
      if (!limitConnections(req, socket)) return deny(429);
      const headers = { Host: target.host, Connection: 'Upgrade', Upgrade: 'websocket', Origin: (page && originOf(page)) || origin }; // written as browsers do: Discord refuses "host"
      for (const name of ['Sec-WebSocket-Key', 'Sec-WebSocket-Version', 'Sec-WebSocket-Protocol', 'Sec-WebSocket-Extensions', 'User-Agent', 'Accept-Language']) { const v = req.headers[name.toLowerCase()]; if (v) headers[name] = v; }
      const jar = AwxCookies.visible(req.headers.cookie, target.hostname);
      if (jar) headers.Cookie = jar;
      const out = (target.protocol === 'https:' ? https : http).request({ protocol: target.protocol, hostname: target.hostname.replace(/^\[|\]$/g, ''), port: portOf(target), path: target.pathname + target.search, headers, ...alone(root, target.protocol) }); // as in any browser: a kept connection may be closing just now
      out.setTimeout(30000, () => out.destroy(new Error('no answer in 30 seconds')));
      out.on('error', (err) => { log.debug?.('[awx] websocket', err.message); if (!socket.destroyed) deny(502); });
      out.on('response', (up) => { deny(up.statusCode); up.destroy(); });
      out.on('upgrade', (up, site, first) => {
        const lines = ['HTTP/1.1 101 Switching Protocols'];
        for (const [k, v] of Object.entries(up.headers)) if (/^(?:connection|upgrade|sec-websocket-[\w-]+)$/.test(k)) lines.push(`${k}: ${v}`);
        for (const c of keepCookies(up.headers['set-cookie'], String(req.headers.cookie || ''), { base: `/${root}/${mark}${segment}/`, hostname: target.hostname })) lines.push(`set-cookie: ${c}`);
        socket.write(`${lines.join('\r\n')}\r\n\r\n`);
        if (first.length) socket.write(first);
        if (head?.length) site.write(head);
        site.setTimeout(0);
        const close = () => { site.destroy(); socket.destroy(); };
        for (const s of [site, socket]) s.on('error', close).on('close', close);
        site.pipe(socket).pipe(site);
      });
      socket.once('close', () => out.destroy()); // the visitor went away before the site answered
      out.end();
      return true;
    };
    if (root === 'ax') return start();
    tunnelRefusal(req, root).then((no) => (no ? deny(no[0]) : start())).catch(() => socket.destroy());
    return true;
  }

  return { shouldRoute, handleRequest, handleUpgrade, place, guard, info: (req) => ({ enabled, web: place(req).web }), close: () => { scripts.close(); for (const mine of sockets.values()) for (const s of mine) s.destroy(); } };
}

module.exports = { createAwxEngine, createLanes, tunnelAgents };
