'use strict';
/**
 * I2P: connections through an I2P router's SAM bridge (I2P_SAM; i2pd has it at 127.0.0.1:7656, Java I2P needs its SAM
 * application bridge turned on; I2P_SAM=npm runs the i2pd that server/i2p-process.js downloads and starts), for the
 * AWprox engine's /axi/ addresses (server/awx-engine.js). .i2p names go to the router as names. Every other website leaves
 * I2P by the first way out that answers (I2P_OUTPROXY): an out-proxy, as an HTTP CONNECT tunnel, or Tor, which also gets the
 * .onion names. Nothing is looked up here and there is no direct fallback: when no way is left, connect() fails.
 *
 * All connections share one I2P session: its tunnels take from seconds to minutes to build, a connection through them a
 * second or two. Also asks "is I2P working?" now and then, for the browser's Through I2P switch.
 * SAM: https://i2p.net/docs/api/samv3
 */
const crypto = require('node:crypto');
const { I2pSamStream } = require('@diva.exchange/i2p-sam');
const { startNpmI2p } = require('./i2p-process');
const { onlyIn } = require('./net-guard');

const OFF = { connect: null, info: () => null, close: () => {} };
const SESSION_MS = 5 * 60_000; // what a router that has just started may need for a session's tunnels
const WAIT_MS = 120_000; // how long a page waits for them
const CONNECT_MS = 70_000; // the router itself gives up after about a minute
const ANSWER_MS = 60_000; // for the out-proxy's answer to CONNECT
const SILENT_MS = 5 * 60_000; // a way out that did not answer comes last for so long
const CHECK_OK_MS = 5 * 60_000;
const CHECK_FAILED_MS = 60_000; // a router that just started needs a few minutes to join the network
const HOST = /^[a-z0-9.:-]+$/i; // all that may go into a SAM command or a CONNECT line: no spaces or line breaks
// Encryption, as I2P's own web proxy has it: post-quantum and today's, or for a router from before 2.10 only today's. Without a
// word SAM takes keys and encryption of 2003, which out-proxies and newer sites do not speak: only old .i2p sites open.
const TYPES = ['6,4', '4'];
/** The usual ways out by address, because a router that has just been installed knows no names yet. The address is the hash of the
 *  key in I2P's own list: github.com/i2p/i2p.i2p, installer/resources/hosts.txt */
const ADDRESS = {
  'exit.stormycloud.i2p': '5d4s7pcvfdpftfk7npc7hllyujhufsdprtrf4o53i44rgsa2xbwa.b32.i2p',
  'purokishi.i2p': 'ia55kcrvskaitnxegirubvderl4vhva6bwkiducbkma4scy2rhca.b32.i2p',
};

/** The library's stream, except that a socket error before its own handler is set becomes an event, not a crash. */
class GuardedStream extends I2pSamStream {
  hello(socket) {
    if (!socket.listenerCount('error')) socket.on('error', (err) => this.emit('error', err));
    return super.hello(socket);
  }
}

const within = (promise, ms, text) => { let timer; return Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(new Error(text)), ms); })]).finally(() => clearTimeout(timer)); };
/** Runs `steps` on a SAM connection and closes it when they fail. The library reports socket errors as events: unheard, one would end the server. */
const using = (s, ms, text, steps) => within(Promise.race([new Promise((_, no) => { s.on('error', no); s.once('close', () => no(new Error('the I2P router closed the connection'))); }), steps()]), ms, text).catch((err) => { s.close(); throw err; });

/** Asks the out-proxy on `socket` for a tunnel to host:port. Sites speak only after we do, so nothing follows its answer. */
function tunnel(socket, host, port) {
  const target = `${host.includes(':') ? `[${host}]` : host}:${port}`;
  return new Promise((resolve, reject) => {
    let head = '';
    const done = (err) => {
      socket.setTimeout(0);
      socket.off('data', onData).off('close', onClose).off('error', done);
      if (err) reject(err); else resolve();
    };
    const onClose = () => done(new Error('the I2P out-proxy closed the connection'));
    const onData = (chunk) => {
      head += chunk.toString('latin1');
      if (!head.includes('\r\n\r\n')) { if (head.length > 16384) done(new Error('the I2P out-proxy sent too long an answer')); return; }
      const status = /^HTTP\/1\.[01] (\d{3})/.exec(head)?.[1];
      done(status === '200' ? null : new Error(`the I2P out-proxy refused ${target} (${status ? `HTTP ${status}` : 'no HTTP answer'})`));
    };
    socket.on('data', onData).once('close', onClose).once('error', done);
    socket.setTimeout(ANSWER_MS, () => done(new Error('the I2P out-proxy did not answer')));
    socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n\r\n`);
  });
}

/** `networks.tor`: server/tor.js, which is there by the time somebody connects. */
async function createI2pBackend(config, log, networks = {}) {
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
  const { ways } = config.i2p;
  const state = { ok: null, checkedAt: 0, error: '' };
  let way = ''; // the out-proxy that answered last
  log.info?.(`[i2p] AWprox engine through I2P at /axi/ (${npmI2p ? 'I2P from npm, ' : ''}SAM ${bridge.host}:${bridge.port}, out by ${ways.join(', ') || 'no way'})`);

  // Version 3.1 on purpose, as Bitcoin Core does it: with a newer one Java I2P asks PING on a quiet session and, because the library does not answer, ends it after 6 minutes.
  const sam = (id, destination, options = '') => new GuardedStream({ sam: { host: bridge.host, portTCP: bridge.port, versionMin: '3.1', versionMax: '3.1', publicKey: '-', privateKey: 'TRANSIENT' }, session: { id, options }, stream: { destination } });

  let closed = false;
  let session = null; // { ready: a promise of its id, end() }
  function shared() {
    if (closed) throw new Error('AWprox is stopping');
    if (session) return session;
    let made = null;
    const mine = { ready: null, end() { if (session === mine) session = null; made?.close(); } };
    const build = async () => {
      let why;
      for (const types of TYPES) {
        const id = `awprox-${crypto.randomBytes(8).toString('hex')}`;
        const s = sam(id, '-', `SIGNATURE_TYPE=7 i2cp.leaseSetEncType=${types} inbound.quantity=4 outbound.quantity=4`);
        made = s;
        try {
          await using(s, SESSION_MS, 'I2P did not build its tunnels within 5 minutes', async () => {
            await s.open();
            s.socketStream.removeAllListeners('close').destroy(); // the session is on its other connection, and lives as long as that one
            await s.initSession('STREAM');
          });
          s.socketControl.once('close', () => mine.end());
          return id;
        } catch (err) { why = err; if (!/SESSION failed/.test(err.message)) break; } // the router answered and did not want it so
      }
      throw why;
    };
    session = mine;
    mine.ready = build();
    mine.ready.catch(() => mine.end());
    return mine;
  }

  const going = new Set(); // connections being built, which close() must not leave behind
  /** A raw socket to an I2P name or address. */
  async function stream(destination) {
    for (let tries = 1; ; tries++) {
      const on = shared();
      const s = sam(await within(on.ready, WAIT_MS, 'I2P is still building its tunnels. Try again in a minute'), destination);
      going.add(s);
      try {
        await using(s, CONNECT_MS, `${destination} did not answer`, async () => { await s.open(); await s.connect(); });
      } catch (err) {
        if (tries > 1 || !/INVALID_ID/.test(err.message)) throw err;
        on.end(); // the router was started again and no longer knows the session
        continue;
      } finally { going.delete(s); }
      const socket = s.socketStream;
      socket.removeAllListeners('data'); // from here on it carries the site's bytes, not SAM replies
      s.socketControl.destroy();
      return socket;
    }
  }

  const silent = new Map(); // way out -> when it did not answer
  const quiet = (w) => Number(Date.now() - (silent.get(w) ?? -SILENT_MS) < SILENT_MS);
  const reach = (w) => stream(ADDRESS[w] || w).then((socket) => { silent.delete(w); return socket; }, (err) => { silent.set(w, Date.now()); throw err; });

  /** An ordinary website, by the first way out that leads there. */
  async function leave(host, port) {
    let why = 'none is set up (I2P_OUTPROXY)';
    for (const w of [...ways].sort((a, b) => quiet(a) - quiet(b))) {
      try {
        if (w === 'tor') { if (networks.tor?.connect) return await networks.tor.connect(host, port); continue; }
        const socket = await reach(w);
        try { await tunnel(socket, host, port); } catch (err) { socket.destroy(); throw err; }
        return socket;
      } catch (err) { why = err.message; }
    }
    throw new Error(`no way out of I2P leads to ${host} right now: ${why}`);
  }

  /** A TCP-like connection to host:port (SAM 3.1 streams have no ports: an .i2p name is one service). */
  const connect = async (host, port) => {
    if (!HOST.test(host)) throw new Error(`${host} is not a name I2P can open`);
    const network = onlyIn(host);
    if (network === 'I2P') return stream(host.toLowerCase().replace(/\.$/, ''));
    if (network === 'Tor' && !networks.tor?.connect) throw new Error('only Tor knows .onion names, and it is not set up on this server');
    return network ? networks.tor.connect(host, port) : leave(host, port);
  };

  /** "Is I2P working?": the router answers and builds tunnels, and which out-proxy answers. Never throws. */
  let timer = null;
  const check = async () => {
    let error = '';
    let found = '';
    try { await shared().ready; } catch (err) { error = err.message || String(err); }
    for (const w of error ? [] : ways.filter((x) => x !== 'tor')) {
      try { (await reach(w)).destroy(); found = w; break; } catch { /* the next one */ }
    }
    const ok = !error;
    if (closed) return;
    if (!ok && state.ok !== false) log.warn?.(`[i2p] I2P is not working: ${error}`);
    if (ok && state.ok === false) log.info?.('[i2p] I2P is working again');
    if (ok && (found !== way || state.ok === null)) log.info?.(`[i2p] ${found ? `ordinary websites leave I2P by ${found}` : ways.length ? 'no out-proxy answers right now' : 'only .i2p sites open (I2P_OUTPROXY=none)'}`);
    way = found;
    Object.assign(state, { ok, checkedAt: Date.now(), error });
    timer = setTimeout(check, ok && (found || !ways.length) ? CHECK_OK_MS : CHECK_FAILED_MS);
    timer.unref();
  };
  check();

  return {
    connect,
    /** `out`: how ordinary websites are reached now, '' for not at all. */
    info: () => ({ ...state, out: (state.ok && ways.find((w) => (w === 'tor' ? networks.tor?.info()?.ok : w === way))) || '' }),
    close() { closed = true; clearTimeout(timer); session?.end(); for (const s of going) s.close(); npmI2p?.close(); },
  };
}

module.exports = { createI2pBackend, ADDRESS };
