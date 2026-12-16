'use strict';
/**
 * Rammerhead: a third proxy engine that rewrites pages on the server (testcafe-hammerhead) instead of in a service worker.
 * It runs as a child process (server/rammerhead-child.mjs, which explains why) on a private local port. This module
 * starts and supervises it and passes it only Rammerhead's own addresses: /newsession, /hammerhead.js and similar fixed
 * paths, and /<32-character session id>/... for proxied pages.
 *
 * On the way through, the visitor's AWprox sign-in cookie and every forwarding header are removed (websites must never
 * see them), and the visitor's real address and the public origin are added for the child alone.
 */
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { fork } = require('node:child_process');
const { clientIp, compileTrust } = require('./client-ip');

const ROUTES = new Set(['/rammerhead.js', '/hammerhead.js', '/transport-worker.js', '/task.js', '/iframe-task.js', '/worker-hammerhead.js', '/messaging', '/sessionexists', '/deletesession', '/newsession', '/editsession', '/needpassword', '/syncLocalStorage', '/api/shuffleDict', '/mainport']);
const SESSION_PATH = /^\/[a-z0-9]{32}(?:[*!/]|$)/;
const RH_REFERRER = /^https?:\/\/([^/]+)\/[a-z0-9]{32}(?:[*!/]|$)/;
const OUR_COOKIES = new Set(['awx_sid', '__Host-awx_sid', 'awx_rh_ads', 'awx_rh_pause', 'awx_axg']);
const DROP_HEADERS = ['x-forwarded-for', 'x-forwarded-proto', 'x-forwarded-host', 'x-forwarded-port', 'x-real-ip', 'forwarded', 'cf-connecting-ip', 'cf-ipcountry', 'cf-ray', 'cf-visitor', 'cdn-loop', 'true-client-ip', 'x-awx-client-ip', 'x-awx-origin', 'x-awx-block-ads'];
const LEVELS = { debug: 'info', info: 'warn', warn: 'warn', error: 'error', silent: 'disabled' };

const pathOf = (url) => { const i = String(url || '').indexOf('?'); return i < 0 ? String(url || '') : String(url).slice(0, i); };
const installed = () => { try { require.resolve('@rubynetwork/rh/package.json'); return true; } catch { return false; } };

function createRammerheadBackend(config, log) {
  const rc = config.rammerhead;
  const off = (reason) => ({ shouldRoute: () => false, handleRequest: () => false, handleUpgrade: () => false, info: () => ({ available: false, enabled: false, reason }), close() {}, ready: Promise.resolve(false) });
  if (!config.proxy.enabled) return off('The proxy is turned off on this server (PROXY_ENABLED=false).');
  if (!rc.enabled) return off('Rammerhead is turned off on this server (RAMMERHEAD_ENABLED=false).');
  if (!installed()) {
    log.warn?.('[rammerhead] the @rubynetwork/rh package is missing: run npm install to enable Rammerhead.');
    return off('Rammerhead is not installed on this server (run npm install).');
  }

  const trusted = compileTrust(config.trustProxy);
  const agent = new http.Agent({ keepAlive: true, maxSockets: 256 });
  let child = null;
  let port = 0;
  let closed = false;
  let restarts = 0;
  let lastError = '';
  let markReady;
  const ready = new Promise((resolve) => { markReady = resolve; });

  function start() {
    lastError = '';
    const env = {
      ...process.env,
      AWX_RAMMERHEAD: JSON.stringify({
        dataDir: config.dataDir,
        logLevel: LEVELS[config.logLevel] || 'warn',
        allowPrivate: config.proxy.allowPrivate,
        allowLoopback: config.proxy.allowLoopback,
        allowDirectIp: config.proxy.allowDirectIp,
        blockedPorts: config.proxy.blockedPorts,
        blockedHostnames: config.proxy.blockedHostnames,
        dnsOrder: config.proxy.dnsOrder,
        jsCacheMb: rc.jsCacheMb,
        restrictSessionToIP: rc.restrictToIp,
        threads: rc.threads,
        dnsTtlSeconds: config.proxy.dnsTtlSeconds,
      }),
    };
    child = fork(path.join(__dirname, 'rammerhead-child.mjs'), [], { env, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], serialization: 'json' });
    const me = child;
    // A failed message to a child that is already gone must never take the main server down.
    me.on('error', (err) => log.debug?.(`[rammerhead] link to the child process: ${err.code || err.message}`));
    me.stderr.on('data', (d) => { const t = String(d).trim(); if (t) { lastError = t.split('\n').pop().slice(0, 300); log.warn?.(`[rammerhead] ${t.slice(0, 1000)}`); } });
    me.on('message', (msg) => {
      if (msg?.type === 'ready') { port = msg.port; restarts = 0; log.info?.(`[rammerhead] ready (child process ${me.pid})`); markReady(true); }
      else if (msg?.type === 'log') {
        const text = String(msg.text || '');
        const level = msg.level === 'warn' || msg.level === 'error' || /^(error|warn):/.test(text) ? 'warn' : 'debug';
        log[level]?.(`[rammerhead] ${text}`);
      }
    });
    me.on('exit', (code, signal) => {
      if (me !== child) return;
      port = 0;
      child = null;
      if (closed) return;
      const wait = Math.min(60_000, 1000 * 2 ** restarts++);
      log.warn?.(`[rammerhead] stopped (${signal || `exit code ${code}`})${lastError ? `: ${lastError}` : ''}. Starting it again in ${Math.round(wait / 1000)} s.`);
      setTimeout(() => { if (!closed) start(); }, wait).unref();
    });
  }
  start();

  /** True for the addresses Rammerhead owns. */
  // Also requests a Rammerhead page made to this server's own paths because a link escaped rewriting (its referrer is a
  // Rammerhead page): Rammerhead sends them on to the real site instead of this server answering 404.
  const fromRammerheadPage = (req) => { const m = RH_REFERRER.exec(req.headers.referer || ''); return Boolean(m && m[1] === req.headers.host); };
  const shouldRoute = (req) => { const p = pathOf(req.url); return ROUTES.has(p) || SESSION_PATH.test(p) || fromRammerheadPage(req); };

  /**
   * The origin the browser used, which every rewritten link must keep so pages stay on this site. It comes from the
   * request itself (Host and the https hint a tunnel or CDN adds), not PUBLIC_URL, so a second domain or a tunnel works
   * as is. Trusting these is safe: they only shape the links in the answer to the same visitor.
   */
  function publicOrigin(req) {
    const xfp = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const https = req.socket.encrypted || /^https$/i.test(xfp) || /"scheme":"https"/.test(String(req.headers['cf-visitor'] || ''));
    return `${https ? 'https' : 'http'}://${req.headers['x-forwarded-host'] && trusted(req.socket.remoteAddress, 0) ? req.headers['x-forwarded-host'] : req.headers.host || 'localhost'}`;
  }

  function headersFor(req) {
    const headers = { ...req.headers };
    const ip = clientIp(req.socket.remoteAddress, req.headers['x-forwarded-for'], config.trustProxy);
    const origin = publicOrigin(req);
    for (const h of DROP_HEADERS) delete headers[h];
    // The visitor's Settings > Proxy > Block ads switch (public/js/proxy/runtime.js keeps this cookie). On unless it says 0.
    headers['x-awx-block-ads'] = /(?:^|;\s*)(?:awx_rh_ads=0|awx_rh_pause=1)(?:;|$)/.test(String(req.headers.cookie || '')) ? '0' : '1';
    if (headers.cookie) {
      const kept = String(headers.cookie).split(';').map((c) => c.trim()).filter((c) => c && !OUR_COOKIES.has(c.split('=')[0].trim()));
      if (kept.length) headers.cookie = kept.join('; ');
      else delete headers.cookie;
    }
    headers['x-awx-client-ip'] = ip;
    headers['x-awx-origin'] = origin;
    return headers;
  }

  const unavailable = (res, status, text) => { if (!res.headersSent) res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '3' }); res.end(text); };

  function forward(req, res) {
    if (!port) return unavailable(res, 503, 'Rammerhead is starting. Try again in a few seconds.');
    // A session may not be pointed at another proxy: that would let anyone send traffic anywhere through this server.
    // Read the way Rammerhead reads it (decoded), so a spelling such as http%50roxy is caught too.
    if (pathOf(req.url) === '/editsession' && new URL(req.url, 'http://x').searchParams.has('httpProxy')) return unavailable(res, 403, 'External proxies are not allowed on this server.');
    const up = http.request({ host: '127.0.0.1', port, method: req.method, path: req.url, headers: headersFor(req), agent }, (r) => {
      res.writeHead(r.statusCode, r.statusMessage, r.rawHeaders);
      r.pipe(res);
    });
    up.on('error', () => unavailable(res, 502, 'Rammerhead did not answer.'));
    res.on('close', () => { if (!res.writableFinished) up.destroy(); });
    req.pipe(up);
  }

  function handleRequest(req, res) {
    if (!shouldRoute(req)) return false;
    forward(req, res);
    return true;
  }

  function handleUpgrade(req, socket, head) {
    if (!shouldRoute(req)) return false;
    if (!port) { socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); return true; }
    const headers = headersFor(req);
    const up = net.connect(port, '127.0.0.1', () => {
      const lines = [`${req.method} ${req.url} HTTP/1.1`];
      for (const [k, v] of Object.entries(headers)) for (const value of [].concat(v)) lines.push(`${k}: ${value}`);
      up.write(`${lines.join('\r\n')}\r\n\r\n`);
      if (head?.length) up.write(head);
      socket.pipe(up).pipe(socket);
    });
    const end = () => { up.destroy(); socket.destroy(); };
    up.on('error', end);
    socket.on('error', end);
    up.on('close', () => socket.destroy());
    socket.on('close', () => up.destroy());
    return true;
  }

  /** Asks the child to save its sessions and exit; resolves once it has (or after 3 s, when it is stopped by force). */
  function close() {
    closed = true;
    agent.destroy();
    const c = child;
    if (!c || c.exitCode !== null) return Promise.resolve();
    return new Promise((resolve) => {
      const force = setTimeout(() => { try { c.kill(); } catch { /* already gone */ } resolve(); }, 3000);
      c.once('exit', () => { clearTimeout(force); resolve(); });
      // The link may already be closed (Ctrl+C reaches both processes); then the child is stopping or gone anyway.
      if (c.connected) c.send({ type: 'stop' }, (err) => { if (err) { try { c.kill(); } catch { /* already gone */ } } });
      else { try { c.kill(); } catch { /* already gone */ } }
    });
  }

  const info = () => (port ? { available: true, enabled: true } : { available: false, enabled: true, reason: lastError ? `Rammerhead stopped: ${lastError}` : 'Rammerhead is starting.' });
  return { shouldRoute, handleRequest, handleUpgrade, info, close, ready };
}

module.exports = { createRammerheadBackend, ROUTES };
