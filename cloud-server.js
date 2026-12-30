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
 */
require('./server/env-file').load();
// Name lookups for the proxy run on libuv's thread pool, which has only 4 threads by default. A page with many hosts
// then waits for lookups one batch at a time. This must be set before anything uses the pool.
if (!process.env.UV_THREADPOOL_SIZE) process.env.UV_THREADPOOL_SIZE = '32';
const { createApp } = require('./server/app');

async function main() {
  const app = await createApp();
  const { port } = await app.start();
  const { config, log } = app;
  log.info(`AWprox X listening on ${config.tls ? 'https' : 'http'}://localhost:${port}`);
  // By itself Node ends the whole server, for everybody, over one error nobody expected (a website's odd answer, say).
  for (const kind of ['uncaughtException', 'unhandledRejection']) process.on(kind, (err) => log.error(`[server] ${kind}:`, err));

  let closing = false;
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
