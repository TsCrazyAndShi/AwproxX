'use strict';
/**
 * Tor: connections through Tor's SOCKS port (TOR_SOCKS, or the Tor from npm that server/tor-process.js starts when
 * TOR_SOCKS=npm), for the AWprox engine's /axt/ addresses (server/awx-engine.js). Tor resolves every name: nothing is
 * looked up here, so .onion sites work and no lookup leaks. There is never a direct fallback: when Tor cannot be reached,
 * connect() fails. .i2p names go to I2P (server/i2p.js), which alone knows them. Also asks "is Tor working?" now and then, for the
 * browser's Through Tor switch.
 */
const http = require('node:http');
const https = require('node:https');
const { SocksClient } = require('socks');
const { tunnelAgents } = require('./awx-engine');
const { startNpmTor } = require('./tor-process');
const { onlyIn } = require('./net-guard');

const OFF = { connect: null, info: () => null, close: () => {} };
const CHECK_EVERY_MS = 5 * 60_000;
const CHECK_TRIES = 3;
const RETRY_MS = 3000; // time for Tor to build a fresh circuit

/** `networks.i2p`: server/i2p.js, which is there by the time somebody connects. */
async function createTorBackend(config, log, networks = {}) {
  if (!config.proxy.enabled || !(config.tor.socks || config.tor.npm)) return OFF;
  let npmTor = null;
  if (config.tor.npm) {
    try {
      npmTor = await startNpmTor(config.dataDir, log);
    } catch (err) {
      log.error?.(`[tor] Tor from npm did not start, so Tor is off: ${err.message}`);
      return OFF;
    }
  }
  const socks = npmTor?.socks || config.tor.socks; // npm Tor keeps its port up to date here when it restarts
  const state = { ok: null, checkedAt: 0, error: '' };
  log.info?.(`[tor] AWprox engine through Tor at /axt/ (${npmTor ? 'Tor from npm, ' : ''}SOCKS ${socks.host}:${socks.port})`);

  /** A TCP connection to host:port through Tor; the name goes to Tor as a name (Tor looks it up). */
  const connect = async (host, port) => {
    if (onlyIn(host) === 'I2P') {
      if (!networks.i2p?.connect) throw new Error('only I2P knows .i2p names, and it is not set up on this server');
      return networks.i2p.connect(host, port);
    }
    return (await SocksClient.createConnection({ proxy: { host: socks.host, port: socks.port, type: 5 }, command: 'connect', destination: { host, port }, timeout: 30000 })).socket;
  };

  /** One request to a fixed Tor Project address (config.tor.checkUrl), through Tor: '' when Tor confirmed it, else why not. */
  const ask = () => new Promise((resolve) => {
    const url = new URL(config.tor.checkUrl);
    const req = (url.protocol === 'https:' ? https : http).get(url, { agent: tunnelAgents({ connect })[url.protocol], headers: { connection: 'close' }, timeout: 20000 }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('close', () => {
        let ok = false;
        try { ok = JSON.parse(body).IsTor === true; } catch { /* not JSON */ }
        resolve(res.statusCode !== 200 ? `the check address answered HTTP ${res.statusCode}` : ok ? '' : 'the check address did not confirm Tor');
      });
    });
    req.on('timeout', () => req.destroy(new Error('the request timed out')));
    req.on('error', (err) => resolve(err.message || 'the request failed'));
  });
  /** "Is Tor working?" Never throws. One request on a dying circuit fails now and then, so a failure is asked again first. */
  const check = async () => {
    let error = await ask();
    for (let i = 1; error && i < CHECK_TRIES; i++) {
      await new Promise((r) => setTimeout(r, RETRY_MS).unref());
      error = await ask();
    }
    const ok = !error;
    if (!ok && state.ok !== false) log.warn?.(`[tor] Tor is not working: ${error}`);
    if (ok && state.ok === false) log.info?.('[tor] Tor is working again');
    Object.assign(state, { ok, checkedAt: Date.now(), error });
  };
  (npmTor ? npmTor.bootstrapped : Promise.resolve()).then(check); // a just-started Tor needs a moment to reach the network
  const timer = setInterval(check, CHECK_EVERY_MS);
  timer.unref();

  return {
    connect,
    info: () => ({ ...state }),
    close() { clearInterval(timer); npmTor?.close(); },
  };
}

module.exports = { createTorBackend };
