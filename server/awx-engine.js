'use strict';
/**
 * AWprox's proxy engine. An address is /ax/<base64url of the site's origin>/<path>?<query>, so a page's relative links
 * resolve correctly with nothing rewritten. This server fetches the page, drops the headers that would stop it working
 * inside AWprox (CSP, X-Frame-Options and the like), keeps the site's cookies on AWprox under AWprox names
 * (public/ax/cookies.js; AWprox's own cookies are never sent on), and puts /ax/cookies.js and /ax/rt.js first in every HTML page. In the
 * browser, /ax/sw.js sends every other request a page makes through here, and rt.js keeps links, forms, history, frames,
 * workers and WebSockets inside the engine. Page scripts are not rewritten, which keeps pages fast: inside a frame rt.js
 * makes the page's address show the site's own path (client-side routers read location.pathname), but location.host is
 * still AWprox's.
 * /axt/ is the same engine through Tor (server/tor.js), for signed-in accounts only: Tor looks every name up, and nothing
 * on those addresses ever goes out directly. Its cookies live under /axt/, apart from the direct ones. /axi/ is the same
 * through I2P (server/i2p.js), on the same terms.
 * Destinations pass a guard (server/net-guard.js): no private, local or blocked addresses.
 */
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const tls = require('node:tls');
const zlib = require('node:zlib');
const { Transform, pipeline } = require('node:stream');
const { createGuard } = require('./net-guard.js');
const { clientIp } = require('./client-ip.js');
const { AwxCookies } = require('../public/ax/cookies.js'); // the same file every proxied page runs

const ADDRESS = /^\/(ax[ti]?)\/([A-Za-z0-9_-]+)(\/[^?]*)?(\?.*)?$/;
const SOCKET = /^\/(ax[ti]?)\/ws\/([A-Za-z0-9_-]+)(?:\/([A-Za-z0-9_-]+))?$/;
const MAX_BUSY = 256; // requests one visitor may have in flight; a heavy page makes 100-200 at once
const NETWORK = { axt: 'Tor', axi: 'I2P' }; // the addresses that only go out through one of them
const TAG = '<script src="/ax/cookies.js"></script><script src="/ax/rt.js"></script>';

const enc = (origin) => Buffer.from(origin).toString('base64url');
/** The http(s) origin a base64url segment names, or null. */
function originOf(segment) {
  try {
    const text = Buffer.from(segment, 'base64url').toString();
    const u = new URL(text);
    return /^https?:$/.test(u.protocol) && u.origin === text ? text : null;
  } catch { return null; }
}
/** The engine address (under `root`, "ax" or "axt") of a real http(s) URL; any other address is returned unchanged. */
function proxied(url, root) {
  const u = new URL(url);
  return /^https?:$/.test(u.protocol) ? `/${root}/${enc(u.origin)}${u.pathname}${u.search}${u.hash}` : u.href;
}
/** The real URL behind an engine address on this server (a full URL, as in a Referer header), or null. */
function realOf(href) {
  try {
    const m = ADDRESS.exec(new URL(href).pathname + new URL(href).search);
    const origin = m && originOf(m[2]);
    return origin ? new URL((m[3] || '/') + (m[4] || ''), origin) : null;
  } catch { return null; }
}

/** Keep-alive agents whose connections go through Tor or I2P (`network`): no lookup here, the name goes to that network. */
function tunnelAgents(network) {
  const via = (Agent, secure) => {
    const agent = new Agent({ keepAlive: true });
    agent.createConnection = (o, done) => {
      network.connect(o.host, Number(o.port)).then((socket) => done(null, secure
        ? tls.connect({ socket, host: o.host, servername: net.isIP(o.host) ? undefined : o.servername || o.host, ALPNProtocols: ['http/1.1'] })
        : socket), done);
    };
    return agent;
  };
  return { 'http:': via(http.Agent, false), 'https:': via(https.Agent, true) };
}

// Never sent to a website: hop-by-hop headers, the visitor's address (added by Cloudflare or another proxy in front) and
// AWprox's own cookies (only the site's own cookies go, as public/ax/cookies.js sorts them).
const DROP_OUT = new Set(['host', 'connection', 'keep-alive', 'proxy-connection', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'cookie', 'origin', 'referer', 'forwarded', 'via', 'x-real-ip', 'true-client-ip', 'cdn-loop', 'accept-encoding']);
const dropOut = (name) => DROP_OUT.has(name) || name.startsWith('x-forwarded-') || name.startsWith('cf-');
// Never passed back: headers that would stop a page working inside AWprox, or that would act on AWprox's own address.
const DROP_IN = new Set(['connection', 'keep-alive', 'transfer-encoding', 'content-security-policy', 'content-security-policy-report-only', 'x-frame-options', 'strict-transport-security', 'cross-origin-opener-policy', 'cross-origin-embedder-policy', 'cross-origin-resource-policy', 'clear-site-data', 'alt-svc', 'report-to', 'reporting-endpoints', 'nel', 'refresh', 'set-cookie', 'location']);
const DECODERS = { gzip: zlib.createGunzip, 'x-gzip': zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress };

/** Puts the engine script right after <head> (else after the doctype, else first) and turns off CSP <meta> tags. */
function injector() {
  let start = '';
  let carry = '';
  const off = (s) => s.replace(/http-equiv\s*=\s*(["']?)content-security-policy/gi, 'http-equiv=$1x-awx-off');
  const place = (s) => {
    const head = /<head(?:\s[^>]*)?>/i.exec(s);
    const at = head ? head.index + head[0].length : /^(?:\xEF\xBB\xBF)?\s*<!doctype[^>]*>/i.exec(s)?.[0].length || 0;
    return s.slice(0, at) + TAG + s.slice(at);
  };
  // Bytes are handled as latin1 so any page encoding passes through unchanged; the last 64 characters wait for the next
  // chunk, so a CSP <meta> split across two chunks is still found.
  const emit = (s) => { const all = off(carry + s); carry = all.slice(-64); return Buffer.from(all.slice(0, -64), 'latin1'); };
  return new Transform({
    transform(chunk, _encoding, done) {
      if (start === null) return done(null, emit(chunk.toString('latin1')));
      start += chunk.toString('latin1');
      if (!/<head(?:\s[^>]*)?>/i.test(start) && start.length < 16384) return done();
      const s = place(start);
      start = null;
      return done(null, emit(s));
    },
    flush(done) {
      if (start !== null) this.push(emit(place(start)));
      this.push(Buffer.from(off(carry), 'latin1'));
      done();
    },
  });
}

function fail(res, status, message) {
  if (res.headersSent) { res.destroy(); return; }
  const text = String(message).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(`<!doctype html><meta charset="utf-8"><title>AWprox</title><p style="font:15px system-ui;margin:2rem">${text}</p>`);
}

/**
 * `tor`, `i2p`: server/tor.js and server/i2p.js (connect() is null when off). `signedIn(req)`: whether the request comes
 * from a signed-in account (not a guest), which both require.
 */
function createAwxEngine({ config, log = console, tor = null, i2p = null, signedIn = async () => false }) {
  const pc = config.proxy;
  const enabled = Boolean(pc.enabled);
  const guard = createGuard({ allowPrivate: pc.allowPrivate, allowLoopback: pc.allowLoopback, allowDirectIp: pc.allowDirectIp, blockedPorts: pc.blockedPorts, blockedHostnames: pc.blockedHostnames, dnsTtlSeconds: pc.dnsTtlSeconds });
  const agents = {
    ax: { 'http:': new http.Agent({ keepAlive: true, lookup: guard.lookup }), 'https:': new https.Agent({ keepAlive: true, lookup: guard.lookup }) },
    axt: tor?.connect ? tunnelAgents(tor) : null,
    axi: i2p?.connect ? tunnelAgents(i2p) : null,
  };
  const backends = { axt: tor, axi: i2p };
  const busy = new Map();
  const sockets = new Map();
  const portOf = (u) => Number(u.port) || (/^(https|wss):$/.test(u.protocol) ? 443 : 80);
  const ipOf = (req) => clientIp(req.socket.remoteAddress, req.headers['x-forwarded-for'], config.trustProxy);

  /** Why a Tor or I2P address may not be used for this request ([status, text]), or null. */
  async function tunnelRefusal(req, root) {
    if (!agents[root]) return [503, `${NETWORK[root]} is not set up on this server.`];
    return (await signedIn(req).catch(() => false)) ? null : [403, `Sign in to use ${NETWORK[root]}.`];
  }

  /** At most PROXY_CONNECTIONS_PER_IP open WebSockets per visitor. */
  function limitConnections(req, socket) {
    const ip = ipOf(req);
    const n = sockets.get(ip) || 0;
    if (n >= pc.connectionsPerIp) return false;
    sockets.set(ip, n + 1);
    socket.once('close', () => { const left = (sockets.get(ip) || 1) - 1; if (left > 0) sockets.set(ip, left); else sockets.delete(ip); });
    return true;
  }

  const shouldRoute = (req) => enabled && (ADDRESS.test(req.url || '') || SOCKET.test(req.url || ''));

  function handleRequest(req, res) {
    const m = enabled && ADDRESS.exec(req.url || '');
    if (!m) return false;
    const [, root, segment, path, query = ''] = m;
    const origin = originOf(segment);
    if (!origin) { fail(res, 400, 'That is not a web address the AWprox engine can open.'); return true; }
    if (path === undefined) { res.writeHead(301, { location: `/${root}/${segment}/${query}` }); res.end(); return true; }
    const target = new URL(path + query, origin);
    const why = guard.refusal(target.hostname, portOf(target));
    if (why) { fail(res, 403, `Refused: ${why}.`); return true; }

    const ip = ipOf(req);
    if ((busy.get(ip) || 0) >= MAX_BUSY) { fail(res, 429, 'Too many pages are loading at once. Try again in a moment.'); return true; }
    busy.set(ip, (busy.get(ip) || 0) + 1);
    res.once('close', () => { const left = (busy.get(ip) || 1) - 1; if (left > 0) busy.set(ip, left); else busy.delete(ip); });

    if (root === 'ax') send();
    else tunnelRefusal(req, root).then((no) => (no ? fail(res, ...no) : send()));
    return true;

    function send() {
      const headers = {};
      for (const [k, v] of Object.entries(req.headers)) if (!dropOut(k)) headers[k] = v;
      headers.host = target.host;
      headers['accept-encoding'] = 'gzip, deflate, br';
      const jar = AwxCookies.visible(req.headers.cookie, target.hostname);
      if (jar) headers.cookie = jar;
      const from = req.headers.referer && realOf(req.headers.referer); // the real page that asked
      if (from) headers.referer = from.href;
      if (req.headers.origin) headers.origin = from ? from.origin : origin;

      // One options object, not (url, options): tor-request's agent-base patches https.request and mistakes the second
      // argument of that form for a callback, which threw inside the request handler.
      let out;
      try {
        out = (target.protocol === 'https:' ? https : http).request({ protocol: target.protocol, hostname: target.hostname.replace(/^\[|\]$/g, ''), port: target.port || undefined, path: target.pathname + target.search, method: req.method, headers, agent: agents[root][target.protocol] });
      } catch (err) {
        fail(res, 502, `${target.host} could not be reached (${err.code || err.message}).`);
        return;
      }
      out.setTimeout(30000, () => out.destroy(Object.assign(new Error('the website did not answer in 30 seconds'), { code: 'ETIMEDOUT' })));
      out.on('error', (err) => {
        if (err.code === 'EAWXBLOCKED') fail(res, 403, `Refused: ${err.message}.`);
        else if (err.code === 'ETIMEDOUT') fail(res, 504, `${target.host}: ${err.message}.`);
        else fail(res, 502, `${target.host} could not be reached${NETWORK[root] ? ` through ${NETWORK[root]}` : ''} (${err.code || err.message}).`);
      });
      out.on('response', (up) => {
        out.setTimeout(0); // headers are here; a slow stream (video, long polling) is not an error
        try { answer(up); } catch (err) { up.destroy(); fail(res, 502, `${target.host} sent an answer AWprox could not pass on (${err.code || err.message}).`); }
      });
      res.once('close', () => { if (!res.writableFinished) out.destroy(); }); // the visitor went away: stop fetching
      req.pipe(out);
    }

    // A throw here would otherwise end the whole server, so the response handler above catches it.
    function answer(up) {
      const back = {};
      for (const [k, v] of Object.entries(up.headers)) if (!DROP_IN.has(k)) back[k] = v;
      if (up.headers.location) { try { back.location = proxied(new URL(up.headers.location, target), root); } catch { /* a broken Location is left out */ } }
      const base = `/${root}/${segment}/`;
      let all = String(req.headers.cookie || ''); // grows with each kept cookie, for the shared size budget of domain cookies
      const cookies = AwxCookies.stale(all, base);
      for (const line of up.headers['set-cookie'] || []) {
        const c = AwxCookies.keep(line, { base, hostname: target.hostname, all });
        if (c) { cookies.push(c); all += `; ${c.slice(0, c.indexOf(';'))}`; }
      }
      if (cookies.length) back['set-cookie'] = cookies;
      const coding = String(up.headers['content-encoding'] || '').trim().toLowerCase();
      const html = /^\s*text\/html/i.test(up.headers['content-type'] || '') && req.method !== 'HEAD' && ![204, 304].includes(up.statusCode) && (!coding || DECODERS[coding]);
      if (!html) {
        res.writeHead(up.statusCode, back);
        pipeline(up, res, () => {});
        return;
      }
      delete back['content-length'];
      delete back['content-encoding'];
      res.writeHead(up.statusCode, back);
      pipeline(...[up, coding && DECODERS[coding](), injector(), res].filter(Boolean), () => {});
    }
  }

  /** WebSockets: /ax/ws/<base64url of the ws(s) URL>/<base64url of the page's origin> (or /axt/ws/, /axi/ws/ through Tor or I2P), relayed byte for byte. */
  function handleUpgrade(req, socket, head) {
    const m = enabled && SOCKET.exec(req.url || '');
    if (!m) return false;
    const [, root, wanted, pageOrigin] = m;
    const deny = (status) => { socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); return true; };
    let target;
    try { target = new URL(Buffer.from(wanted, 'base64url').toString()); } catch { return deny('400 Bad Request'); }
    if (!/^wss?:$/.test(target.protocol)) return deny('400 Bad Request');
    const host = target.hostname.replace(/^\[|\]$/g, '');
    const port = portOf(target);
    if (guard.refusal(host, port)) return deny('403 Forbidden');
    const lines = [`GET ${target.pathname}${target.search} HTTP/1.1`, `Host: ${target.host}`, 'Connection: Upgrade', 'Upgrade: websocket', `Origin: ${(pageOrigin && originOf(pageOrigin)) || target.origin.replace(/^ws/, 'http')}`];
    for (const name of ['sec-websocket-key', 'sec-websocket-version', 'sec-websocket-protocol', 'sec-websocket-extensions', 'user-agent', 'accept-language']) if (req.headers[name]) lines.push(`${name}: ${req.headers[name]}`);
    const secure = target.protocol === 'wss:';
    const servername = net.isIP(host) ? undefined : host;

    /** Sends the upgrade on once `up` is connected (`connected`: it already is), then relays both ways. */
    const relay = (up, connected = false) => {
      const close = () => { up.destroy(); socket.destroy(); };
      const start = () => {
        up.write(`${lines.join('\r\n')}\r\n\r\n`);
        if (head?.length) up.write(head);
        up.pipe(socket);
        socket.pipe(up);
      };
      if (connected) start(); else up.once(secure ? 'secureConnect' : 'connect', start);
      up.on('error', (err) => { log.debug?.('[awx] websocket', err.message); close(); });
      socket.on('error', close);
      up.on('close', close);
      socket.on('close', close);
    };
    if (root === 'ax') {
      if (!limitConnections(req, socket)) return deny('429 Too Many Requests');
      const options = { host, port, lookup: guard.lookup };
      relay(secure ? tls.connect({ ...options, servername }) : net.connect(options));
      return true;
    }
    tunnelRefusal(req, root).then(async (no) => {
      if (no) return deny(`${no[0]} ${no[0] === 403 ? 'Forbidden' : 'Service Unavailable'}`);
      if (!limitConnections(req, socket)) return deny('429 Too Many Requests');
      socket.on('error', () => {});
      let raw;
      try { raw = await backends[root].connect(host, port); } catch (err) { log.debug?.(`[awx] websocket through ${NETWORK[root]}`, err.message); return socket.destroy(); }
      if (socket.destroyed) return raw.destroy();
      return secure ? relay(tls.connect({ socket: raw, servername })) : relay(raw, true);
    });
    return true;
  }

  return { shouldRoute, handleRequest, handleUpgrade, info: () => ({ enabled }) };
}

module.exports = { createAwxEngine };
