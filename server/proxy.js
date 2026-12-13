'use strict';
/**
 * Built-in proxy backend: Wisp + Bare servers and the static assets that the
 * Scramjet / Ultraviolet front-ends need.
 *
 * - Wisp  (WebSocket, used by Epoxy and libcurl transports)  -> config.proxy.wispPath
 * - Bare  (HTTP, used by the Bare transport)                  -> config.proxy.barePath
 *
 * Both servers refuse loopback and private destinations unless the operator
 * explicitly opts in. That protects the host's internal network (SSRF).
 */
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const { createPrecompressor } = require('./precompress');
const { clientIp } = require('./client-ip');

// [url prefix, npm package, sub directory]
const VENDOR_MOUNTS = [
  ['/scramjet', '@mercuryworkshop/scramjet', 'dist'],
  ['/controller', '@mercuryworkshop/scramjet-controller', 'dist'],
  ['/uv', '@titaniumnetwork-dev/ultraviolet', 'dist'],
  ['/baremux', '@mercuryworkshop/bare-mux', 'dist'],
  ['/epoxy', '@mercuryworkshop/epoxy-transport', 'dist'],
  ['/libcurl', '@mercuryworkshop/libcurl-transport', 'dist'],
  ['/epoxy-legacy', 'epoxy-transport-legacy', 'dist'],
  ['/libcurl-legacy', 'libcurl-transport-legacy', 'dist'],
  ['/baremod', '@mercuryworkshop/bare-as-module3', 'dist'],
];

const VENDOR_CACHE = 'public, max-age=3600, stale-while-revalidate=86400';
// The big engine files every visitor downloads. These are compressed once in advance (see precompress.js).
const HOT_FILES = [
  ['/epoxy', 'index.mjs'], ['/libcurl', 'index.mjs'], ['/epoxy-legacy', 'index.mjs'], ['/libcurl-legacy', 'index.mjs'],
  ['/scramjet', 'scramjet.js'], ['/scramjet', 'scramjet.wasm'], ['/uv', 'uv.bundle.js'], ['/uv', 'uv.client.js'], ['/uv', 'uv.handler.js'],
  ['/controller', 'controller.api.js'], ['/controller', 'controller.inject.js'], ['/controller', 'controller.sw.js'],
  ['/baremod', 'index.mjs'], ['/baremux', 'index.mjs'], ['/baremux', 'worker.js'],
];

/**
 * Exact-text fixes for engine files, made once when the server starts and served in place of the package's file (also
 * pre-compressed). Each edit applies only where its text appears exactly once, so a newer engine version whose code
 * has changed gets the edits that still match and is otherwise served unchanged.
 */
const ENGINE_FIXES = [
  {
    url: '/scramjet/scramjet.js',
    pkg: '@mercuryworkshop/scramjet',
    rel: path.join('dist', 'scramjet.js'),
    edits: [{
      // Scramjet 2.1 builds its 583 KB rewriter (new WebAssembly.Module) on every single rewrite, on the page's main
      // thread, and throws it away because its init function ignores it once initialised: about 0.3 s of a page's load.
      // This builds it once per page; behaviour is otherwise identical.
      find: '(0,n.QR)({module:new WebAssembly.Module(i)})',
      replace: '(self.__awxSjReady||((0,n.QR)({module:new WebAssembly.Module(i)}),self.__awxSjReady=1))',
    }],
  },
  {
    url: '/uv/uv.bundle.js',
    pkg: '@titaniumnetwork-dev/ultraviolet',
    rel: path.join('dist', 'uv.bundle.js'),
    edits: [{
      // Ultraviolet visits every node of every script's syntax tree with this walker (in the service worker, one script
      // at a time). The original reads each property up to three times, looks up the global Array for each one, calls
      // itself on every number and string, and makes a new function for every list it meets: more than half of all
      // script rewriting time. Same nodes, same order, same calls; only the wasted work is gone.
      find: 'function n(u,a,i){if(!(typeof u!="object"||!i)){i(u,a,i);for(let f in u)f!=="parent"&&(Array.isArray(u[f])?u[f].forEach(d=>{d&&n(d,u,i)}):u[f]&&n(u[f],u,i));typeof u.iterateEnd=="function"&&u.iterateEnd()}}',
      replace: 'function n(u,a,i){if(!(typeof u!="object"||!i)){i(u,a,i);for(let f in u){if(f==="parent")continue;let v=u[f];if(typeof v!="object"||v===null)continue;if(Array.isArray(v)){for(let k=0,l=v.length;k<l;k++){if(!(k in v))continue;let d=v[k];d&&typeof d=="object"&&n(d,u,i)}}else n(v,u,i)}typeof u.iterateEnd=="function"&&u.iterateEnd()}}',
    }, {
      // ...and hands every node to its listeners through a general event emitter that copies its arguments into a new
      // list each time. This calls the same listeners, in the same order, with the same arguments, directly (anything
      // unusual, such as no listeners at all or an "error" event, still goes through the emitter). About 10% more.
      find: 'this.iterate(a,(d,h=null)=>{h&&h.inTransformer&&(d.isTransformer=!0),d.parent=h,this.emit(d.type,d,i,n)})',
      replace: 'this.iterate(a,(d,h=null)=>{h&&h.inTransformer&&(d.isTransformer=!0),d.parent=h;let L=this._events,y=d.type;if(L===void 0||y==="error")return this.emit(y,d,i,n);L=L[y];if(L!==void 0)if(typeof L=="function")L.call(this,d,i,n);else for(let c=L.slice(),x=0;x<c.length;x++)c[x].call(this,d,i,n)})',
    }, {
      // Before every request leaves, Ultraviolet opens a new connection to its cookie database (and starts an unused
      // write transaction that holds up every other cookie read). Under a burst of 60 requests that is ~32 ms per
      // request in the worker; one shared connection makes it ~14 ms. The connection closes itself when the database
      // is being deleted (Clear site data), so the delete is never held up, and the next request opens a fresh one.
      find: 'async function Xa(e){let t=await e("__op",1,{upgrade(r){r.createObjectStore("cookies",{keyPath:"id"}).createIndex("path","path")}});return t.transaction(["cookies"],"readwrite").store.index("path"),t}',
      replace: 'function Xa(e){if(Xa.c)return Xa.c;let p=Xa.c=e("__op",1,{upgrade(r){r.createObjectStore("cookies",{keyPath:"id"}).createIndex("path","path")},blocking(){Xa.c===p&&(Xa.c=null),p.then(t=>t.close(),()=>{})},terminated(){Xa.c===p&&(Xa.c=null)}}).then(t=>(t.transaction(["cookies"],"readwrite").store.index("path"),t)).catch(r=>{throw Xa.c===p&&(Xa.c=null),r});return p}',
    }],
  },
];

/** Writes the fixed copies into `dir` and returns url -> fixed file for the files with at least one edit that applies. */
function applyEngineFixes(root, dir, log) {
  const fixed = new Map();
  for (const fix of ENGINE_FIXES) {
    try {
      let text = fs.readFileSync(path.join(root, 'node_modules', fix.pkg, fix.rel), 'utf8');
      let applied = 0;
      for (const edit of fix.edits) {
        if (text.split(edit.find).length !== 2) continue;
        text = text.replace(edit.find, () => edit.replace);
        applied++;
      }
      if (applied < fix.edits.length) log.info?.(`[proxy] ${fix.url} has changed upstream; ${fix.edits.length - applied} of its ${fix.edits.length} speed fix(es) not applied`);
      if (!applied) continue;
      fs.mkdirSync(dir, { recursive: true });
      const out = path.join(dir, path.basename(fix.rel));
      if (!fs.existsSync(out) || fs.readFileSync(out, 'utf8') !== text) fs.writeFileSync(out, text);
      fixed.set(fix.url, out);
    } catch (err) { log.warn?.(`[proxy] could not prepare ${fix.url}: ${err.message}`); }
  }
  return fixed;
}

function compileHostnamePatterns(list) {
  const out = [];
  for (const entry of list) {
    try {
      out.push(new RegExp(entry, 'i'));
    } catch {
      // Treat invalid regex as a literal substring so a typo never silently disables a block.
      out.push(new RegExp(entry.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
    }
  }
  return out;
}

/**
 * Creates the proxy backend. Resolves to an object with:
 *   mountStatic(app)          register vendor asset routes on an Express app
 *   handleRequest(req, res)   Bare HTTP routing, returns true when handled
 *   handleUpgrade(req, s, h)  Wisp / Bare websocket routing, returns true when handled
 *   info()                    JSON-safe description for /api/proxy/info
 *   close()                   cleanup
 */
async function createProxyBackend(config, log = console) {
  const pc = config.proxy;
  const backend = {
    enabled: pc.enabled,
    wisp: null,
    bare: null,
    errors: [],
  };

  if (!pc.enabled) {
    return {
      mountStatic() {},
      handleRequest: () => false,
      handleUpgrade: () => false,
      info: () => ({ enabled: false, reason: 'PROXY_ENABLED=false' }),
      close() {},
    };
  }

  const hostnamePatterns = compileHostnamePatterns(pc.blockedHostnames);
  const blockedPorts = new Set(pc.blockedPorts);
  const perIp = new Map();

  // ---- Wisp ---------------------------------------------------------------
  try {
    const { server: wisp, logging } = await import('@mercuryworkshop/wisp-js/server');
    logging.set_level(config.logLevel === 'debug' ? logging.WARN : logging.ERROR);
    const o = wisp.options;
    o.allow_private_ips = pc.allowPrivate;
    o.allow_loopback_ips = pc.allowLoopback;
    o.allow_direct_ip = pc.allowDirectIp;
    if (hostnamePatterns.length) o.hostname_blacklist = hostnamePatterns;
    if (blockedPorts.size) o.port_blacklist = [...blockedPorts];
    o.stream_limit_per_host = pc.streamsPerHost;
    o.stream_limit_total = pc.streamsTotal;
    o.parse_real_ip = Boolean(config.trustProxy);
    o.dns_result_order = pc.dnsOrder;
    o.dns_ttl = pc.dnsTtlSeconds; // repeat visits to a host skip the lookup
    if (pc.dnsServers.length) {
      o.dns_method = 'resolve';
      o.dns_servers = pc.dnsServers;
    }
    backend.wisp = wisp;
  } catch (err) {
    backend.errors.push(`wisp: ${err.message}`);
    log.error?.('[proxy] Wisp server failed to load:', err.message);
  }

  // ---- Bare ---------------------------------------------------------------
  try {
    const { createBareServer } = await import('@tomphttp/bare-server-node');
    backend.bare = createBareServer(pc.barePath, {
      logErrors: false,
      blockLocal: !(pc.allowPrivate || pc.allowLoopback),
      filterRemote(remote) {
        const port = Number(remote.port || (remote.protocol === 'https:' || remote.protocol === 'wss:' ? 443 : 80));
        if (blockedPorts.has(port)) throw new Error('Destination port is blocked');
        if (hostnamePatterns.some((re) => re.test(remote.hostname))) throw new Error('Destination host is blocked');
      },
    });
  } catch (err) {
    backend.errors.push(`bare: ${err.message}`);
    log.error?.('[proxy] Bare server failed to load:', err.message);
  }

  function mountStatic(app) {
    const missing = [];
    const fixed = pc.engineFixes ? applyEngineFixes(config.root, path.join(config.dataDir, 'cache', 'engine-fixes'), log) : new Map();
    if (pc.precompress) {
      const pre = createPrecompressor({ cacheDir: path.join(config.dataDir, 'cache', 'engines'), log, cacheControl: VENDOR_CACHE });
      app.use(pre.middleware);
      const file = (prefix, rel) => { const m = VENDOR_MOUNTS.find(([u]) => u === prefix); return fixed.get(`${prefix}/${rel}`) || path.join(config.root, 'node_modules', m[1], m[2], rel); };
      backend.precompressed = pre.prepare(HOT_FILES.map(([prefix, rel]) => [`${prefix}/${rel}`, file(prefix, rel)])).then(() => pre.prune());
    }
    for (const [url, out] of fixed) {
      app.get(url, (_req, res) => res.sendFile(out, { headers: { 'Cache-Control': VENDOR_CACHE, 'Content-Type': 'text/javascript; charset=utf-8' } }));
    }
    for (const [url, pkg, sub] of VENDOR_MOUNTS) {
      const dir = path.join(config.root, 'node_modules', pkg, sub);
      if (!fs.existsSync(dir)) {
        missing.push(pkg);
        continue;
      }
      app.use(
        url,
        express.static(dir, {
          index: false,
          fallthrough: true,
          setHeaders(res, file) {
            // Engine bundles are not content hashed. An hour of caching plus a day of "serve now, refresh in the background"
            // keeps repeat starts instant without leaving anyone on an old file for long.
            res.setHeader('Cache-Control', VENDOR_CACHE);
            if (file.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm');
          },
        }),
      );
    }
    // Read by the service worker: a new engine version starts a fresh asset cache instead of reusing old rewritten files.
    const versionOf = (pkg) => { try { return JSON.parse(fs.readFileSync(path.join(config.root, 'node_modules', pkg, 'package.json'), 'utf8')).version; } catch { return '0'; } };
    const assetVersion = ['1', versionOf('@titaniumnetwork-dev/ultraviolet'), versionOf('@mercuryworkshop/scramjet'), versionOf('@mercuryworkshop/scramjet-controller')].join('-');
    app.get('/sw-config.js', (_req, res) => { res.set({ 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' }).send(`self.__awxAssetVersion=${JSON.stringify(assetVersion)};`); });

    if (missing.length) {
      backend.errors.push(`missing packages: ${missing.join(', ')} (run npm install)`);
      log.warn?.('[proxy] Missing vendor packages:', missing.join(', '));
    }

    // If the service worker is not controlling the page yet, proxied URLs fall through to here.
    // Return a tiny page that waits for the worker and retries instead of a bare 404.
    const retryPage = `<!doctype html><meta charset="utf-8"><title>AWprox</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<body style="margin:0;background:#07070a;color:#f2f2f5;font:15px system-ui;display:grid;place-items:center;height:100vh">
<div style="text-align:center;max-width:26rem;padding:1.5rem"><h1 style="font-size:1.1rem">Starting the proxy worker...</h1>
<p style="opacity:.7">This page retries automatically. If it does not load, open <a style="color:#ff5b73" href="/awprox">AWprox</a> and try again.</p></div>
<script>(function(){var n=+sessionStorage.getItem('awx.retry')||0;if(n<4){sessionStorage.setItem('awx.retry',n+1);
(navigator.serviceWorker?navigator.serviceWorker.ready:Promise.resolve()).then(function(){setTimeout(function(){location.reload()},700)});}
else{sessionStorage.removeItem('awx.retry')}})();</script></body>`;
    const fallback = (_req, res) => {
      res.status(503).set({ 'Retry-After': '2', 'Cache-Control': 'no-store', 'Content-Type': 'text/html; charset=utf-8' }).send(retryPage);
    };
    app.use('/service/', fallback);
    app.use('/~/sj/', fallback);
  }

  function handleRequest(req, res) {
    if (backend.bare && backend.bare.shouldRoute(req)) {
      backend.bare.routeRequest(req, res);
      return true;
    }
    return false;
  }

  function limitConnections(req, socket) {
    const ip = clientIp(req.socket.remoteAddress, req.headers['x-forwarded-for'], config.trustProxy);
    const n = perIp.get(ip) || 0;
    if (n >= pc.connectionsPerIp) return false;
    perIp.set(ip, n + 1);
    socket.once('close', () => {
      const left = (perIp.get(ip) || 1) - 1;
      if (left <= 0) perIp.delete(ip);
      else perIp.set(ip, left);
    });
    return true;
  }

  function handleUpgrade(req, socket, head) {
    const url = req.url || '';
    if (backend.wisp && url.startsWith(pc.wispPath)) {
      if (!limitConnections(req, socket)) {
        socket.write('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        socket.destroy();
        return true;
      }
      backend.wisp.routeRequest(req, socket, head);
      return true;
    }
    if (backend.bare && backend.bare.shouldRoute(req)) {
      backend.bare.routeUpgrade(req, socket, head);
      return true;
    }
    return false;
  }

  function info() {
    return {
      enabled: true,
      wisp: backend.wisp ? { path: pc.wispPath } : null,
      bare: backend.bare ? { path: pc.barePath } : null,
      errors: backend.errors,
      policy: {
        allowPrivate: pc.allowPrivate,
        allowLoopback: pc.allowLoopback,
        blockedPorts: [...blockedPorts],
        connectionsPerIp: pc.connectionsPerIp,
      },
      engines: ['scramjet', 'ultraviolet'],
      transports: ['epoxy', 'libcurl', 'bare'],
    };
  }

  function close() {
    try {
      backend.bare?.close();
    } catch {
      /* ignore */
    }
  }

  return { mountStatic, handleRequest, handleUpgrade, limitConnections, info, close, whenPrecompressed: () => backend.precompressed || Promise.resolve() };
}

module.exports = { createProxyBackend, VENDOR_MOUNTS, ENGINE_FIXES };
