'use strict';
/**
 * AWprox X HTTP + WebSocket application.
 *
 * Responsibilities:
 *  - security headers, CORS, parsers, compression
 *  - page routes: every app is public/index.html filled in with its view (server/views.js), deep links included
 *  - the AWprox proxy engine (and its Tor addresses) on the raw HTTP server
 *  - feature modules (db, auth, chat, admin) registered through ctx
 */
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const { Server: SocketServer } = require('socket.io');

const { loadConfig } = require('./config');
const { createLogger } = require('./util/log');
const { HttpError } = require('./util/validate');
const { createAwxEngine } = require('./awx-engine');
const { createPass } = require('./awx-pass');
const { createTorBackend } = require('./tor');
const { createI2pBackend } = require('./i2p');
const { createPqc } = require('./pqc');
const { createPreloader } = require('./preload');
const { createAssets } = require('./assets');
const { compileTrust, createAddressCheck } = require('./client-ip');
const { isStaff } = require('./roles');
const { VIEWS, renderView, maintenanceView } = require('./views');

/** `web(req)`: the address websites open at, when they have their own (server/awx-engine.js). */
function buildCsp(web = () => '') {
  return {
    useDefaults: false,
    directives: {
      'default-src': ["'self'"],
      'script-src': ["'self'", "'wasm-unsafe-eval'"],
      'script-src-attr': ["'none'"],
      'style-src': ["'self'", "'unsafe-inline'"],
      // Cover art and favicons come from HTTPS CDNs; user avatars are data/blob URLs.
      'img-src': ["'self'", 'data:', 'blob:', 'https:'],
      'media-src': ["'self'", 'blob:', 'mediastream:', 'data:'],
      'font-src': ["'self'", 'data:'],
      'connect-src': ["'self'", 'ws:', 'wss:', 'https:', 'http:', 'blob:', 'data:'],
      'worker-src': ["'self'", 'blob:'],
      // Websites open at engine addresses only: a page that tries to leave the engine is stopped here.
      'frame-src': ["'self'", 'blob:', (req) => web(req) || "'self'"],
      'object-src': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'self'"],
      'frame-ancestors': ["'self'"],
    },
  };
}

function corsOptionsFor(config) {
  return {
    origin(origin, cb) {
      if (!origin || config.allowedOrigins.has(origin)) return cb(null, true);
      return cb(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    maxAge: 600,
  };
}

/**
 * Builds (but does not start) the whole application.
 * `overrides` lets tests inject config values without touching process.env.
 */
async function createApp(overrides = {}) {
  const config = overrides.config || loadConfig(overrides.env || process.env);
  const log = overrides.log || createLogger(config.logLevel, { json: config.isProd });

  const app = express();
  app.disable('x-powered-by');
  app.set('etag', 'strong');
  // Express gets the same compiled rule as live sockets and the web proxy, so all three agree on who a visitor is.
  app.set('trust proxy', compileTrust(config.trustProxy));
  const addresses = createAddressCheck({ setting: config.trustProxy, log });

  const pqc = createPqc(config.pqc.mode, { log });
  const networks = {}; // each knows names the other does not, and Tor is a way out of I2P
  const [tor, i2p] = await Promise.all([createTorBackend(config, log, networks), createI2pBackend(config, log, networks)]);
  Object.assign(networks, { tor, i2p });
  const signedInUser = async (req) => {
    const { cookie } = req.headers;
    return ((await ctx.auth?.fromCookieHeader(cookie).catch(() => null)) || (await pass()?.resolve(cookie).catch(() => null)))?.user;
  };
  let made = null;
  const pass = () => (made ||= ctx.auth && createPass({ sessions: ctx.auth.sessions, secret: config.auth.sessionSecret, secure: Boolean(config.tls || config.isProd) }));
  // Tor and I2P are for signed-in accounts only, checked by the engine on every such request (not only by hiding the switch).
  const awx = createAwxEngine({ config, log, tor, i2p, pqc, signedIn: async (req) => { const u = await signedInUser(req); return Boolean(u && !u.is_guest); }, enter: (ticket) => pass()?.redeem(ticket) || '' });

  // The raw server dispatches AWprox engine requests before Express touches (and consumes) the body.
  const route = (req, res) => { if (!awx.handleRequest(req, res)) app(req, res); };
  const requestListener = (req, res) => {
    if (ctx.site?.effective('maintenance') && awx.shouldRoute(req)) {
      staffRequest(req).then((ok) => { if (!ok) { res.writeHead(503, { 'Content-Type': 'text/plain' }); res.end('Down for maintenance'); } else route(req, res); });
      return;
    }
    route(req, res);
  };
  const staffRequest = async (req) => isStaff((await signedInUser(req))?.role);
  const server = config.tls
    ? https.createServer({ cert: fs.readFileSync(config.tls.cert), key: fs.readFileSync(config.tls.key), ...pqc.options }, requestListener)
    : http.createServer(requestListener);
  // Longer than Cloudflare's tunnel program keeps an idle connection (90 seconds): else it sends a request into one that is just closing.
  server.keepAliveTimeout = 100_000;
  server.headersTimeout = 105_000;

  const corsOptions = corsOptionsFor(config);
  const io = new SocketServer(server, {
    cors: corsOptions,
    maxHttpBufferSize: 1e6,
    allowRequest: (req, done) => done(null, awx.place(req).kind !== 'web'), // websites' own address has the engine and nothing else
    // Compression on small realtime frames costs more CPU/latency than it saves.
    perMessageDeflate: false,
    serveClient: false,
    pingInterval: 10_000,
    pingTimeout: 15_000,
    // We route our own upgrades (the engine's WebSockets) and destroy unknown ones below.
    destroyUpgrade: false,
  });

  const assets = createAssets({ config, log });
  const ctx = { config, log, app, server, io, tor, i2p, pqc, guard: awx.guard, place: awx.place, corsOptions, overrides, assets, addresses, ready: [], onClose: [] };

  // ---- global middleware ------------------------------------------------------
  app.use((req, _res, next) => { addresses.inspect(req.socket.remoteAddress, req.headers); next(); });
  app.use(
    helmet({
      contentSecurityPolicy: buildCsp((req) => awx.place(req).web),
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' }, // a website's sign-in window has to reach the page that opened it
      crossOriginResourcePolicy: { policy: 'same-origin' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    }),
  );
  app.use(compression({ threshold: 1024 }));
  app.use('/api', cors(corsOptions));
  const smallJson = express.json({ limit: '64kb' });
  // Account sync carries bigger documents and sets its own limit (server/sync.js), and a chat upload is the file itself
  // (a .json file too), an AI message may carry a screen picture (server/ai.js), and the owner's IDE saves whole files; everything else
  // stays small.
  app.use('/api', (req, res, next) => (req.path.startsWith('/sync') || req.path === '/chat/uploads' || req.path === '/ai/chat' || req.path.startsWith('/ide/') ? next() : smallJson(req, res, next)));

  assets.mount(app);
  // index.html is the template the page routes fill in; on its own it is an empty page. However its name is spelled
  // (/%69ndex.html, /./index.html, INDEX.HTML, or Windows' index.html. and index.html::$DATA), it leads to "/".
  app.use((req, res, next) => {
    let p;
    try { p = path.posix.normalize(decodeURIComponent(req.path).replace(/\\/g, '/')); } catch { return next(); }
    return /(?:^|\/)index\.html[. ]*(?:::\$data)?\/?$/i.test(p) ? res.redirect(301, '/') : next();
  });
  app.use(express.static(config.publicDir, staticOptions(config)));
  // Browser bundle of the Socket.IO client (chat and calls).
  // The owner's IDE (public/js/os/apps/ide.js): its editor and its terminal.
  for (const [at, dir] of [['ace', 'ace-builds/src-min-noconflict'], ['xterm', '@xterm/xterm'], ['xterm-fit', '@xterm/addon-fit/lib']]) app.use(`/vendor/${at}`, express.static(path.join(config.root, 'node_modules', dir), { index: false, maxAge: config.isProd ? '1h' : 0 }));
  app.use('/vendor/socket.io', express.static(path.join(config.root, 'node_modules', 'socket.io-client', 'dist'), { index: false, maxAge: config.isProd ? '1h' : 0 }));

  // ---- feature modules ---------------------------------------------------------
  const modules = overrides.modules || ['./modules'];
  for (const mod of modules) {
    const loaded = typeof mod === 'string' ? require(mod) : mod;
    if (typeof loaded.register === 'function') await loaded.register(ctx);
  }

  app.get('/api/health', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ ok: true, time: Date.now() });
  });
  // For the websites' own address (server/awx-pass.js): accounts and staff, never guests.
  app.get('/api/proxy/ticket', (req, res) => {
    if (!req.auth || req.user.is_guest) throw new HttpError(401, 'unauthorized', 'Sign in to continue.');
    res.set('Cache-Control', 'no-store').json({ ticket: pass().ticket(req.auth.tokenId) });
  });
  app.get('/api/proxy/info', (req, res) => {
    res.set('Cache-Control', 'no-store').json({ enabled: config.proxy.enabled, awprox: awx.info(req), tor: tor.info(), i2p: i2p.info(), pqc: pqc.info() });
  });

  // ---- page routes ---------------------------------------------------------------
  const pageCache = new Map();
  const preloader = createPreloader(config.publicDir, { cache: config.isProd });
  const template = () => fs.readFileSync(path.join(config.publicDir, 'index.html'), 'utf8');
  // Every page is public/index.html filled in with the view for its address (server/views.js).
  const sendView = (view) => async (req, res) => {
    // Only XDS Global ("/") can be visited. The apps load only inside it: opened in place by the entry phrase and the
    // OS (asked for with X-AWX-View), or as a window inside the OS (a frame on this site's own pages).
    res.vary('X-AWX-View, Sec-Fetch-Dest, Sec-Fetch-Site, Referer');
    const asked = Boolean(req.get('x-awx-view'));
    if (view.id !== 'xds' && !asked && !framedHere(req)) {
      return res.status(404).set('Cache-Control', 'no-store').type('html').send(assets.rewrite(notFoundPage()));
    }
    // Maintenance mode: staff keep working; the landing page and the staff console stay up for everyone.
    if (ctx.site?.effective('maintenance') && !view.alwaysOpen && !(await staffRequest(req))) {
      return res.status(503).set({ 'Retry-After': '300', 'Cache-Control': 'no-store' }).type('html').send(assets.rewrite(renderView(template(), maintenanceView(ctx.site.all().maintenanceText))));
    }
    // An app page is for this one browser only, and an app opened in place is never kept at all: no cache on the way
    // (Cloudflare ignores Vary) may hand one to a typed address, or the landing page to an in-place request.
    res.set({ 'Cache-Control': asked ? 'private, no-store' : view.id === 'xds' ? 'no-cache' : 'private, no-cache', 'Content-Type': 'text/html; charset=utf-8' });
    // Built once per release. In development a built page is reused for a moment, so a burst of visits does not
    // re-read the file and walk the whole module graph every time, while an edit still shows up straight away.
    const version = assets.version;
    const hit = pageCache.get(view.id);
    let html = hit && hit.version === version && (config.isProd || Date.now() - hit.at < 1500) ? hit.html : null;
    if (!html) {
      html = assets.rewrite(preloader.inject(renderView(template(), view))); // fetch every module at once, all from this release
      pageCache.set(view.id, { html, version, at: Date.now() });
    }
    const { web } = awx.place(req);
    res.send(web ? html.replace('<html ', `<html data-web="${web}" `) : html); // where websites open (public/js/proxy/runtime.js)
  };
  // A view opened in place (public/js/core/views.js) is asked for at "/" with this header. A plain visit to an address
  // cannot send it, which is how AWprox OS runs only inside the XDS Global page and has no address of its own.
  const inPlace = new Map(VIEWS.map((v) => [v.id, sendView(v)]));
  app.get('/', (req, res, next) => {
    const id = req.get('x-awx-view');
    if (!id) return next();
    const send = inPlace.get(id);
    return send ? send(req, res) : res.status(404).set('Cache-Control', 'no-store').type('text').send('No such view');
  });
  // Every address is exact (a trailing slash is fine): anything after it, such as /home/abc, is "page does not exist".
  // The OS used to live at /os. It now opens only from the landing page's entry phrase, so /os leads there.
  app.get(/^\/os\/?$/, (_req, res) => res.set('Cache-Control', 'no-store').redirect(302, '/'));
  for (const view of VIEWS) if (view.match) app.get(view.match, sendView(view));

  // The "remote browser" setting (a cloud browser of the visitor's own) shows inside this page, which may hold any https frame. It may use
  // what a website in a tab may (FRAME_ALLOW in public/js/proxy/runtime.js).
  app.get('/remote', (req, res, next) => {
    const url = String(req.query.url || '');
    if (!framedHere(req) || !/^https:\/\//i.test(url)) return next();
    return res.set({ 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; frame-src https:; style-src 'unsafe-inline'; frame-ancestors 'self'" }).type('html')
      .send(`<!doctype html><title>Remote browser</title><style>html,body,iframe{margin:0;border:0;width:100%;height:100%;display:block}</style><iframe src="${escapeHtml(url)}" allow="fullscreen; autoplay; clipboard-read; clipboard-write; encrypted-media; picture-in-picture; geolocation; microphone; camera; gamepad"></iframe>`);
  });

  // Unknown /api paths must be JSON, not an HTML page.
  app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found' }));

  app.use((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(404).type('text').send('Not found');
    res.status(404).set('Cache-Control', 'no-cache').type('html').send(assets.rewrite(notFoundPage())); // styles from this release
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (err instanceof HttpError) {
      if (err.extra?.retryAfter) res.set('Retry-After', String(err.extra.retryAfter));
      return res.status(err.status).json({ error: err.code, message: err.message, ...(err.extra || {}) });
    }
    if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'payload_too_large', message: 'That upload is too large.' });
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_json', message: 'The request body was not valid JSON.' });
    log.error('[http]', req.method, req.url, err);
    if (res.headersSent) return undefined;
    return res.status(500).json({ error: 'internal_error' });
  });

  // ---- websocket upgrades ---------------------------------------------------------
  server.on('upgrade', async (req, socket, head) => {
    socket.on('error', () => {}); // a visitor who hangs up meanwhile: unheard, that would end the server
    if (ctx.site?.effective('maintenance') && awx.shouldRoute(req) && !(await staffRequest(req))) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      socket.destroy();
      return;
    }
    if (awx.handleUpgrade(req, socket, head)) return;
    if ((req.url || '').startsWith('/socket.io/')) return; // engine.io owns this one
    socket.destroy();
  });

  async function start() {
    await Promise.all(ctx.ready.map((fn) => fn()));
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(config.port, config.host, resolve);
    });
    const addr = server.address();
    return { port: typeof addr === 'object' && addr ? addr.port : config.port };
  }

  async function stop() {
    // 1. Disconnect realtime clients first, while the database is still open for their disconnect handlers. What else is under way has
    //    a second to finish: a film or a website's WebSocket can go on for hours, and nobody could come in until then.
    const cut = setTimeout(() => { awx.close(); server.closeAllConnections(); }, 1000);
    await new Promise((resolve) => io.close(() => resolve()));
    clearTimeout(cut);
    await new Promise((resolve) => setTimeout(resolve, 60));
    // 2. Then stop modules and storage (reverse of start-up order).
    for (const fn of ctx.onClose.reverse()) {
      try {
        await fn();
      } catch (err) {
        log.warn('[shutdown]', err.message);
      }
    }
    awx.close();
    tor.close();
    i2p.close();
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(() => resolve()));
  }

  return { app, server, io, ctx, config, log, start, stop };
}

function staticOptions(config) {
  return {
    index: false,
    redirect: false,
    etag: true,
    maxAge: config.isProd ? '10m' : 0,
    setHeaders(res, file) {
      if (/^sw(-block)?[.]js$/.test(path.basename(file))) res.setHeader('Cache-Control', 'no-cache');
      // Game icons are named after their content (scripts/build-catalog.js), so a name never points at a different picture.
      else if (/^\d+c?-[0-9a-f]{10}[.](?:webp|png|jpg)$/.test(path.basename(file)) && path.basename(path.dirname(file)) === 'games') res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      else if (config.isProd && /[.](?:js|mjs|css|svg|woff2?|webp|png)$/.test(file)) res.setHeader('Cache-Control', 'public, max-age=600, stale-while-revalidate=86400');
      if (file.endsWith('.webmanifest')) res.setHeader('Content-Type', 'application/manifest+json');
    },
  };
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * True when the browser is loading this page into a frame on one of this site's own pages (an AWprox OS window, or the
 * about:blank tab cloak). Browsers say so in Sec-Fetch-Dest / Sec-Fetch-Site, which a page cannot fake. Browsers too old
 * to send those (Safari before 16.4) are recognised by a Referer from this site; a typed address has none.
 */
function framedHere(req) {
  const dest = req.get('sec-fetch-dest');
  if (dest) return dest === 'iframe' && req.get('sec-fetch-site') === 'same-origin';
  try { return new URL(req.get('referer')).host === req.get('host'); } catch { return false; }
}

/** "Page does not exist". The mistyped address is never echoed back into the page. */
function notFoundPage() {
  return xdsPage({
    title: 'Page not found',
    eyebrow: 'Error 404',
    heading: 'That page does not exist',
    lead: 'The link may be old or mistyped. Every activity on XDS Global starts from the home page.',
    actions: [['Back to the home page', '/'], ['Browse grade bands', '/#/grades'], ['Browse subjects', '/#/subjects']],
  });
}

/**
 * A plain page dressed as XDS Global (the site at "/"): its styles, header, footer and logo, and links only into XDS
 * Global, so nothing about AWprox shows. No scripts besides XDS's own text-size and contrast choices. `lead` is HTML:
 * callers escape anything that did not come from this file.
 */
function xdsPage({ title, eyebrow, heading, lead, actions }) {
  const brand = (size) => `<a class="brand" href="/"><img class="xds-logo" src="/xds-logo.svg" width="${size}" height="${size}" alt=""><span>XDS <b>Global</b></span></a>`;
  const buttons = actions.map(([label, href], i) => `<a class="btn btn-lg${i ? '' : ' btn-primary'}" href="${href}">${label}</a>`).join('');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#2f5bff">
<meta name="robots" content="noindex">
<title>${title} | XDS Global</title>
<link rel="icon" href="/xds-logo.svg" type="image/svg+xml">
<script src="/js/xds/preboot.js" data-page-preboot></script>
<link rel="stylesheet" href="/css/xds-base.css">
<link rel="stylesheet" href="/css/xds-pages.css">
</head>
<body>
<a class="skip-link" href="#main">Skip to content</a>
<header class="site-header">
${brand(36)}
<nav class="site-nav" aria-label="Main"><a href="/#/grades">Grades</a><a href="/#/subjects">Subjects</a><a href="/#/teachers">Teachers &amp; families</a><a href="/#/about">About</a></nav>
<div class="site-tools"><a class="btn btn-sm btn-primary" href="/">Start here</a></div>
</header>
<main id="main" class="site-main" tabindex="-1">
<div class="page">
<header class="page-head"><p class="eyebrow">${eyebrow}</p><h1>${heading}</h1><p class="lead">${lead}</p></header>
<div class="row-wrap">${buttons}</div>
</div>
</main>
<footer class="site-footer">
<div class="foot-grid">
<div>${brand(30)}<p class="muted">Free practice activities for Pre-K through Grade 12.</p></div>
<div><strong>Learn</strong><a href="/#/grades">Grade bands</a><a href="/#/subjects">Subjects</a></div>
<div><strong>About</strong><a href="/#/teachers">Teachers &amp; families</a><a href="/#/about">About XDS Global</a><a href="/#/privacy">Privacy</a><a href="/#/accessibility">Accessibility</a></div>
</div>
<p class="fine center">&copy; ${new Date().getFullYear()} XDS Global. Your name and progress stay on your own device.</p>
</footer>
</body>
</html>`;
}

module.exports = { createApp, buildCsp, VIEWS };
