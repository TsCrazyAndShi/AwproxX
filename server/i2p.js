'use strict';
/**
 * I2P: connections through an I2P router's SAM bridge (I2P_SAM; i2pd has it at 127.0.0.1:7656, Java I2P needs its SAM
 * application bridge turned on; I2P_SAM=npm runs the i2pd that server/i2p-process.js downloads and starts), for the
 * AWprox engine's /axi/ addresses (server/awx-engine.js). .i2p names go to the
 * router as names; every other site goes through the I2P outproxy (I2P_OUTPROXY) as an HTTP CONNECT tunnel. Nothing is
 * looked up here and there is no direct fallback: when I2P cannot be reached, connect() fails. Also asks "is I2P working?"
 * now and then, for the browser's Through I2P switch.
 * shortcut: @diva.exchange/i2p-sam builds a new I2P session (new tunnels, about 5-60 s) for every connection, so pages
 * through I2P load slowly; keep one shared SAM session and STREAM CONNECT on it if that gets in the way.
 */
const { I2pSamStream } = require('@diva.exchange/i2p-sam');
const { startNpmI2p } = require('./i2p-process');

const OFF = { connect: null, info: () => null, close: () => {} };
const CONNECT_MS = 120_000; // a new session builds its tunnels first
const ANSWER_MS = 60_000; // for the outproxy's answer to CONNECT
const CHECK_OK_MS = 5 * 60_000;
const CHECK_FAILED_MS = 60_000; // a router that just started needs a few minutes to join the network
const HOST = /^[a-z0-9.:-]+$/i; // all that may go into a SAM command or a CONNECT line: no spaces or line breaks

/** The library's stream, except that a socket error before its own handler is set becomes an event, not a crash. */
class GuardedStream extends I2pSamStream {
  hello(socket) {
    if (!socket.listenerCount('error')) socket.on('error', (err) => this.emit('error', err));
    return super.hello(socket);
  }
}

/** A raw socket to `destination` (an I2P name or key) through a new SAM session on `sam` ({ host, portTCP }). */
async function samSocket(sam, destination) {
  const s = new GuardedStream({ sam: { ...sam, timeout: CONNECT_MS / 1000 }, stream: { destination } });
  let fail;
  const broken = new Promise((_, reject) => { fail = reject; });
  broken.catch(() => {});
  s.on('error', (err) => fail(err)); // the library reports socket errors as events: unheard, one would crash the server
  s.once('close', () => fail(new Error('the I2P router closed the connection')));
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`I2P did not connect within ${CONNECT_MS / 1000} seconds`)), CONNECT_MS); });
  const steps = (async () => { await s.open(); await s.initSession('STREAM'); await s.connect(); })();
  steps.catch(() => {});
  try {
    await Promise.race([steps, broken, late]);
  } catch (err) {
    s.close();
    throw err;
  } finally {
    clearTimeout(timer);
  }
  const socket = s.socketStream;
  socket.removeAllListeners('data'); // from here on it carries the site's bytes, not SAM replies
  socket.once('close', () => s.close()); // the session lives as long as its control connection: end both together
  return socket;
}

/** Asks the outproxy on `socket` for a tunnel to host:port. Sites speak only after we do, so nothing follows its answer. */
function tunnel(socket, host, port) {
  const target = `${host.includes(':') ? `[${host}]` : host}:${port}`;
  return new Promise((resolve, reject) => {
    let head = '';
    const done = (err) => {
      socket.setTimeout(0);
      socket.off('data', onData).off('close', onClose).off('error', done);
      if (err) reject(err); else resolve();
    };
    const onClose = () => done(new Error('the I2P outproxy closed the connection'));
    const onData = (chunk) => {
      head += chunk.toString('latin1');
      if (!head.includes('\r\n\r\n')) { if (head.length > 16384) done(new Error('the I2P outproxy sent too long an answer')); return; }
      const status = /^HTTP\/1\.[01] (\d{3})/.exec(head)?.[1];
      done(status === '200' ? null : new Error(`the I2P outproxy refused ${target} (${status ? `HTTP ${status}` : 'no HTTP answer'})`));
    };
    socket.on('data', onData).once('close', onClose).once('error', done);
    socket.setTimeout(ANSWER_MS, () => done(new Error('the I2P outproxy did not answer')));
    socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);
  });
}

async function createI2pBackend(config, log) {
  if (!config.proxy.enabled || !(config.i2p.sam || config.i2p.npm)) return OFF;
  let npmI2p = null;
  if (config.i2p.npm) {
    try {
      npmI2p = await startNpmI2p(config.dataDir, log);
    } catch (err) {
      log.error?.(`[i2p] I2P from npm did not start, so I2P is off: ${err.message}`);
      return OFF;
    }
  }
  const bridge = npmI2p?.sam || config.i2p.sam; // npm I2P keeps its port up to date here when it restarts
  const sam = () => ({ host: bridge.host, portTCP: bridge.port });
  const { outproxy } = config.i2p;
  const state = { ok: null, checkedAt: 0, error: '' };
  log.info?.(`[i2p] AWprox engine through I2P at /axi/ (${npmI2p ? 'I2P from npm, ' : ''}SAM ${bridge.host}:${bridge.port}, outproxy ${outproxy})`);

  /** A TCP-like connection to host:port through I2P: .i2p by name (SAM 3.1 streams have no ports), others via the outproxy. */
  const connect = async (host, port) => {
    if (!HOST.test(host)) throw new Error(`${host} is not a name I2P can open`);
    if (/\.i2p$/i.test(host)) return samSocket(sam(), host.toLowerCase());
    const socket = await samSocket(sam(), outproxy);
    try { await tunnel(socket, host, port); } catch (err) { socket.destroy(); throw err; }
    return socket;
  };

  /** "Is I2P working?": the router answers, builds tunnels and reaches the outproxy. Never throws. */
  let timer = null;
  let closed = false;
  const check = async () => {
    let error = '';
    try { (await samSocket(sam(), outproxy)).destroy(); } catch (err) { error = err.message || String(err); }
    const ok = !error;
    if (!ok && state.ok !== false) log.warn?.(`[i2p] I2P is not working: ${error}`);
    if (ok && state.ok === false) log.info?.('[i2p] I2P is working again');
    Object.assign(state, { ok, checkedAt: Date.now(), error });
    if (closed) return;
    timer = setTimeout(check, ok ? CHECK_OK_MS : CHECK_FAILED_MS);
    timer.unref();
  };
  check();

  return {
    connect,
    info: () => ({ ...state }),
    close() { closed = true; clearTimeout(timer); npmI2p?.close(); },
  };
}

module.exports = { createI2pBackend };
