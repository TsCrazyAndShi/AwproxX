/**
 * Rammerhead, running in its own process (started by server/rammerhead.js; ESM because the package is).
 *
 * Rammerhead is binary-person/rammerhead (MIT), used through Ruby Network's maintained build, @rubynetwork/rh. It rewrites
 * pages on the server with testcafe-hammerhead. It is kept out of the main server because it changes Node globally: it
 * installs an uncaughtException handler that hides every crash and briefly patches http.Server while it starts.
 *
 * Here, every outgoing TCP connection passes one check first (server/net-guard.js): private, loopback and reserved
 * addresses, blocked ports and blocked host names are refused, like the Wisp and Bare servers do, so the proxy cannot be
 * used to reach the server's own network.
 */
import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import netGuard from './net-guard.js';
import { installScriptPool } from './rammerhead-scripts.mjs';
import { installPageSpeedups } from './rammerhead-pages.mjs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const opts = JSON.parse(process.env.AWX_RAMMERHEAD || '{}');
const send = (msg) => { try { if (process.connected) process.send(msg); } catch { /* parent gone */ } };
const log = (level, text) => send({ type: 'log', level, text: String(text).slice(0, 2000) });

// ---- 1. destination guard (server/net-guard.js), before anything can connect -------------------------------------------
dns.setDefaultResultOrder(opts.dnsOrder || 'ipv4first');
netGuard.createGuard(opts).install();

// ---- 2. Rammerhead ---------------------------------------------------------------------------------------------------
const require = createRequire(import.meta.url);
const root = path.dirname(require.resolve('@rubynetwork/rh/package.json'));
const load = async (rel) => (await import(pathToFileURL(path.join(root, 'src', rel)).href)).default;
const sessionsDir = path.join(opts.dataDir, 'rammerhead', 'sessions');
const jsCacheDir = path.join(opts.dataDir, 'cache', 'rammerhead-js');
for (const dir of [sessionsDir, jsCacheDir, path.join(root, 'cache-js')]) fs.mkdirSync(dir, { recursive: true }); // its config needs cache-js to exist

// Rammerhead's own crash guard swallows every uncaught error. Keep its tolerance for dropped connections only;
// anything else ends this process so the main server starts a clean one.
await import(pathToFileURL(path.join(root, 'src', 'util', 'addMoreErrorGuards.js')).href);
for (const l of process.listeners('uncaughtException')) process.off('uncaughtException', l);
const dropped = (err) => /^(ECONN|EPIPE|ETIMEDOUT|EAWXBLOCKED|ERR_INVALID_|ERR_STREAM_|ERR_HTTP2_|HPE_)/.test(String(err?.code || '')) || /socket hang up|ECONNRESET|EPIPE/.test(String(err?.message || ''));
process.on('uncaughtException', (err) => {
  if (dropped(err)) { log('debug', `ignored a dropped connection: ${err.code || err.message}`); return; }
  log('error', `stopped after an unexpected error: ${err?.stack || err}`);
  process.exit(1);
});
process.on('unhandledRejection', (err) => { if (!dropped(err)) log('warn', `unhandled promise rejection: ${err?.stack || err}`); });

const config = await load('config.js');
const RammerheadProxy = await load('classes/RammerheadProxy.js');
const RammerheadLogging = await load('classes/RammerheadLogging.js');
const RammerheadSessionFileCache = await load('classes/RammerheadSessionFileCache.js');
const RammerheadJSFileCache = await load('classes/RammerheadJSFileCache.js');
const setupPipeline = await load('server/setupPipeline.js');
const setupRoutes = await load('server/setupRoutes.js');

// The main server sends the visitor's real address and the public origin; nothing from the browser is trusted for these.
const getIP = (req) => req.headers['x-awx-client-ip'] || req.socket.remoteAddress;
const getServerInfo = (req) => {
  let origin;
  try { origin = new URL(req.headers['x-awx-origin']); } catch { origin = new URL(`http://${req.headers.host || '127.0.0.1'}`); }
  const port = Number(origin.port) || (origin.protocol === 'https:' ? 443 : 80);
  return { hostname: origin.hostname, port, crossDomainPort: port, protocol: origin.protocol };
};
Object.assign(config, {
  password: null,
  restrictSessionToIP: opts.restrictSessionToIP !== false,
  getIP,
  getIPProxy: getIP,
  getServerInfo,
  publicDir: null,
  // Never pass these on to websites: the visitor's address, the server's own hints, or CDN details.
  stripClientHeaders: ['x-awx-client-ip', 'x-awx-origin', 'x-awx-block-ads', 'x-forwarded-for', 'x-forwarded-proto', 'x-forwarded-host', 'x-real-ip', 'forwarded', 'cf-connecting-ip', 'cf-ipcountry', 'cf-ray', 'cf-visitor', 'cdn-loop', 'true-client-ip'],
  rewriteServerHeaders: { 'x-frame-options': null },
});

const jsCache = new RammerheadJSFileCache(jsCacheDir, (opts.jsCacheMb || 256) * 1048576, 20000, false);
const logger = new RammerheadLogging({ logLevel: opts.logLevel || 'warn', logger: (line) => log('info', line), generatePrefix: (level) => `${level}: ` });
const proxyServer = new RammerheadProxy({
  logger,
  loggerGetIP: getIP,
  bindingAddress: '127.0.0.1',
  port: 0,
  crossDomainPort: null,
  dontListen: true,
  ssl: null,
  getServerInfo,
  // Rammerhead's localStorage sync fails in this build (its page script calls a method the storage wrapper does not have:
  // an error on every page). Sites keep their storage in the browser instead, which is also lighter on the server.
  disableLocalStorageSync: true,
  jsCache,
  disableHttp2: false,
});
// Scripts are rewritten on several cores instead of one (server/rammerhead-scripts.mjs).
const scripts = installScriptPool({ rhRoot: root, jsCache, threads: opts.threads ?? 0, log });
log('debug', `rewriting scripts on ${scripts.threads} extra thread(s)`);
const sessionStore = new RammerheadSessionFileCache({ logger, ...config.fileCacheSessionConfig, saveDirectory: sessionsDir });
sessionStore.attachToProxy(proxyServer);
setupPipeline(proxyServer, sessionStore);
// Added after: Rammerhead puts each new step at the FRONT of its pipeline, so ours runs before its step strips our hints.
await installPageSpeedups({ proxyServer, sessionStore, rhRoot: root });
setupRoutes(proxyServer, sessionStore, logger);

const server = proxyServer.server1;
server.keepAliveTimeout = 65_000;
server.once('request', () => scripts.warm()); // someone is using Rammerhead: get the script threads ready
server.listen(0, '127.0.0.1', () => send({ type: 'ready', port: server.address().port }));

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  try { proxyServer.close(); } catch (err) { log('warn', `could not save sessions: ${err.message}`); } // saves sessions to disk
  setTimeout(() => process.exit(0), 200).unref();
}
process.on('message', (msg) => { if (msg?.type === 'stop') stop(); });
process.on('disconnect', stop); // the main server went away
process.on('SIGTERM', stop);
process.on('SIGINT', () => {}); // Ctrl+C in a terminal reaches this process too: the main server stops it in order instead
