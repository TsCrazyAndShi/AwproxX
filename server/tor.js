'use strict';
/**
 * Tor: a second Wisp address (config.tor.path, "/tor/") on the Wisp server that already runs, no new process.
 * Its connections reach every destination through Tor's SOCKS port (TOR_SOCKS, or the Tor from npm that
 * server/tor-process.js starts when TOR_SOCKS=npm) and Tor resolves every name: nothing is
 * looked up here, so .onion sites work and no lookup leaks. The same destination rules as direct browsing apply
 * (server/net-guard.js). Signed-in accounts only: server/app.js checks the cookie before the upgrade.
 * Never falls back to a direct connection: when Tor cannot be reached, the stream just closes.
 */
const net = require('node:net');
const { SocksClient } = require('socks');
const torRequest = require('tor-request');
const { createGuard } = require('./net-guard');
const { startNpmTor } = require('./tor-process');

const OFF = { handles: () => false, handleUpgrade: () => {}, info: () => null, close: () => {} };
const CHECK_EVERY_MS = 5 * 60_000;
const CHECK_TRIES = 3;
const RETRY_MS = 3000; // time for Tor to build a fresh circuit

/**
 * Wisp's own stream setup looks the name up first (which leaks it, and cannot find .onion). For connections whose socket
 * class carries a `refusal` check (a Tor socket), the stream is set up without any lookup. Patched once per process.
 */
function patchWisp(wisp, packet) {
  const proto = wisp.ServerConnection.prototype;
  if (proto.create_stream.torAware) return;
  const original = proto.create_stream;
  const { stream_types: TYPES, close_reasons: WHY } = packet;
  const { options } = wisp;
  proto.create_stream = function createStream(streamId, type, hostname, port) {
    const Sock = this.TCPSocket;
    if (!Sock?.refusal) return original.call(this, streamId, type, hostname, port);
    const stream = new wisp.ServerStream(this, streamId, type, new Sock(hostname, port));
    this.streams[streamId] = stream;
    const all = Object.values(this.streams);
    // The new stream is already counted: "at most N" streams, per connection and per host.
    const tooMany = (options.stream_limit_total !== -1 && all.length > options.stream_limit_total)
      || (options.stream_limit_per_host !== -1 && all.filter((s) => s.socket.hostname === hostname).length > options.stream_limit_per_host);
    const blocked = type !== TYPES.TCP || Boolean(Sock.refusal(hostname, port)); // Tor carries TCP only
    if (blocked || tooMany) {
      this.close_stream(streamId, blocked ? WHY.HostBlocked : WHY.ConnThrottled).catch(() => {});
      return;
    }
    stream.setup().catch(() => this.close_stream(streamId, WHY.NetworkError).catch(() => {}));
  };
  proto.create_stream.torAware = true;
}

/** Wisp's socket interface (as its NodeTCPSocket), reaching hostname:port through Tor's SOCKS port. */
function torSocketClass(socks, refusal) {
  return class TorSocket {
    static refusal = refusal;

    constructor(hostname, port) {
      this.hostname = hostname;
      this.port = port;
      this.raw = null; // the connection to Tor, from the start
      this.socket = null; // the same connection once Tor has reached the destination
      this.reader = null;
      this.closed = false;
    }

    async connect() {
      if (this.closed) throw new Error('closed');
      this.raw = net.connect({ host: socks.host, port: socks.port });
      this.raw.on('error', () => {}); // reported by the SOCKS handshake below
      const { socket } = await SocksClient.createConnection({
        proxy: { host: socks.host, port: socks.port, type: 5 },
        command: 'connect',
        destination: { host: this.hostname, port: this.port }, // a name goes to Tor as a name (remote lookup)
        timeout: 30000,
        existing_socket: this.raw, // ours, so closing the stream while Tor builds a circuit closes it at once
      });
      if (this.closed) { socket.destroy(); throw new Error('closed'); }
      socket.setNoDelay(true);
      this.socket = socket;
      this.reader = socket[Symbol.asyncIterator]();
    }

    /** The next chunk, or null at the end. The iterator reads only as fast as the browser takes data. */
    async recv() {
      if (!this.reader) return null;
      try {
        const { value, done } = await this.reader.next();
        return done ? null : value;
      } catch {
        return null;
      }
    }

    async send(data) {
      if (!this.socket || this.socket.destroyed) return;
      await new Promise((resolve) => this.socket.write(data, resolve));
    }

    async close() {
      this.closed = true;
      this.raw?.destroy();
    }

    pause() {} // recv() already waits for the browser (see above)

    resume() {}
  };
}

async function createTorBackend(config, log) {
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
  const { server: wisp, packet } = await import('@mercuryworkshop/wisp-js/server');
  patchWisp(wisp, packet);
  const pc = config.proxy;
  const { refusal } = createGuard({ allowDirectIp: pc.allowDirectIp, blockedPorts: pc.blockedPorts, blockedHostnames: pc.blockedHostnames });
  const TorSocket = torSocketClass(socks, refusal);
  const { path } = config.tor;
  const state = { path, ok: null, checkedAt: 0, error: '' };
  log.info?.(`[tor] Wisp through Tor at ${path} (${npmTor ? 'Tor from npm, ' : ''}SOCKS ${socks.host}:${socks.port})`);

  /** One request to a fixed Tor Project address (config.tor.checkUrl), through Tor: '' when Tor confirmed it, else why not. */
  const ask = () => new Promise((resolve) => {
    torRequest.setTorAddress(socks.host, socks.port); // the library keeps one address per process
    torRequest.request({ url: config.tor.checkUrl, timeout: 20000 }, (err, res, body) => {
      if (err) return resolve(err.message || 'the request failed');
      if (res.statusCode !== 200) return resolve(`the check address answered HTTP ${res.statusCode}`);
      let ok = false;
      try { ok = JSON.parse(body).IsTor === true; } catch { /* not JSON */ }
      resolve(ok ? '' : 'the check address did not confirm Tor');
    });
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
    handles: (req) => (req.url || '').startsWith('/tor'),
    handleUpgrade(req, socket, head) {
      if ((req.url || '').split('?')[0] !== path) {
        socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
        socket.destroy();
        return;
      }
      req.url = path; // Wisp switches to raw sockets for any address not ending in "/": a query must never get there
      wisp.routeRequest(req, socket, head, { TCPSocket: TorSocket, wisp_extensions: [] });
    },
    info: () => ({ ...state }),
    close() { clearInterval(timer); npmTor?.close(); },
  };
}

module.exports = { createTorBackend };
