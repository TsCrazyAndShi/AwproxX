'use strict';
/**
 * AWprox X - main server entry.
 *
 *   npm install
 *   node cloud-server.js
 *
 * Serves the XDS Global landing page (/), the proxy (/awprox), the WebOS (/os), the game hub (/games),
 * the AWprox proxy engine (/ax/, and /axt/ through Tor), accounts, chat and calls, and the admin console (/admin).
 * Configure with .env (see .env.example).
 *
 * With --try everything starts on a free port of this computer, answers one question and stops again: the owner's IDE asks for that
 * before it restarts the server (server/ide.js).
 */
require('./server/env-file').load();
// Name lookups for the proxy run on libuv's thread pool, which has only 4 threads by default. A page with many hosts
// then waits for lookups one batch at a time. This must be set before anything uses the pool.
if (!process.env.UV_THREADPOOL_SIZE) process.env.UV_THREADPOOL_SIZE = '32';
const net = require('node:net');
const { spawn } = require('node:child_process');
const { createApp } = require('./server/app');
const { loadConfig } = require('./server/config');
const { startEnv } = require('./server/ide');

const TRY = process.argv.includes('--try');
/** Before a trial: a mistake in any setting stops it, and so does an address that cannot be had. The running server keeps its port (AWX_AT) until it stops, so that one is not asked for. */
async function lookFirst() {
  const { host, port } = loadConfig();
  await new Promise((resolve, reject) => { const s = net.createServer().once('error', reject).listen(String(port) === process.env.AWX_AT ? 0 : port, host, () => s.close(resolve)); });
  Object.assign(process.env, { PORT: '0', HOST: '127.0.0.1', TOR_SOCKS: '', I2P_SAM: '', LOG_LEVEL: 'error', STATIC_PRECOMPRESS: 'false' });
}

const AGAIN = 75; // how a server that runs under another one asks for a new one
/** A new server in the place of this one, with the files and settings as they are now. This process waits for it, so whoever started it (a terminal, systemd, Docker) still has it in hand. */
function follow() {
  const next = spawn(process.execPath, [...process.execArgv, __filename], { stdio: 'inherit', env: { ...startEnv(), AWX_UNDER: '1' } });
  process.removeAllListeners('SIGINT').on('SIGINT', () => {}); // a terminal tells both; this one goes last
  process.removeAllListeners('SIGTERM').on('SIGTERM', () => next.kill('SIGTERM'));
  next.on('exit', (code) => (code === AGAIN ? follow() : process.exit(code ?? 1)));
}

async function main() {
  if (TRY) await lookFirst();
  const app = await createApp();
  const { port } = await app.start();
  if (TRY) {
    const ok = await new Promise((resolve, reject) => { require(app.config.tls ? 'node:https' : 'node:http').get({ host: '127.0.0.1', port, path: '/api/health', rejectUnauthorized: false }, (res) => { res.resume(); resolve(res.statusCode === 200); }).on('error', reject); }); // its certificate is for another name
    await app.stop();
    if (!ok) throw new Error('It started but does not answer.');
    process.exit(0);
  }
  const { config, log } = app;
  log.info(`AWprox X listening on ${config.tls ? 'https' : 'http'}://localhost:${port}`);
  // By itself Node ends the whole server, for everybody, over one error nobody expected (a website's odd answer, say).
  for (const kind of ['uncaughtException', 'unhandledRejection']) process.on(kind, (err) => log.error(`[server] ${kind}:`, err));

  let closing = false;
  app.ctx.restart = async () => { if (closing) return; closing = true; log.info('Restarting...'); await app.stop(); if (process.env.AWX_UNDER) process.exit(AGAIN); follow(); };
  const shutdown = async (signal) => {
    if (closing) return;
    closing = true;
    log.info(`${signal} received, shutting down...`);
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    try {
      await app.stop();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Fatal startup error:', err.plain ? err.message : err); // plain: written for the person who starts the server
  process.exit(1);
});
