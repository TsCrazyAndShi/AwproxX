'use strict';
/**
 * Outgoing connection guard for the AWprox engine (server/awx-engine.js). Private, loopback and reserved addresses,
 * blocked ports and blocked host names are refused. Host names are checked after they are looked up, so a public name
 * that points at 127.0.0.1 (or the cloud metadata address) is refused too.
 */
const dns = require('node:dns');
const net = require('node:net');

const v4 = (ip) => ip.split('.').reduce((n, p) => n * 256 + Number(p), 0);
const inV4 = (ip, base, bits) => Math.floor(v4(ip) / 2 ** (32 - bits)) === Math.floor(v4(base) / 2 ** (32 - bits));

/** 'public' | 'private' | 'loopback' | 'reserved' for an IP address. */
function classify(ip) {
  const a = String(ip).toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIPv4(a)) {
    if (inV4(a, '127.0.0.0', 8) || inV4(a, '0.0.0.0', 8)) return 'loopback'; // 0.0.0.0 reaches this machine on Linux
    if (inV4(a, '10.0.0.0', 8) || inV4(a, '172.16.0.0', 12) || inV4(a, '192.168.0.0', 16) || inV4(a, '100.64.0.0', 10) || inV4(a, '169.254.0.0', 16) || inV4(a, '198.18.0.0', 15)) return 'private';
    if (inV4(a, '224.0.0.0', 4) || inV4(a, '240.0.0.0', 4) || inV4(a, '192.0.0.0', 24) || inV4(a, '192.0.2.0', 24) || inV4(a, '198.51.100.0', 24) || inV4(a, '203.0.113.0', 24)) return 'reserved';
    return 'public';
  }
  if (!net.isIPv6(a)) return 'reserved';
  const embedded = a.match(/^(?:0{0,4}:){0,5}:?ffff:(\d+\.\d+\.\d+\.\d+)$/) || a.match(/^64:ff9b::(\d+\.\d+\.\d+\.\d+)$/);
  if (embedded) return classify(embedded[1]);
  if (a === '::1' || a === '::') return 'loopback';
  if (/^f[cd]/.test(a) || /^fe[89ab]/.test(a)) return 'private';
  if (/^ff/.test(a) || /^2001:0?db8:/.test(a)) return 'reserved';
  return 'public';
}

function createGuard({ allowPrivate = false, allowLoopback = false, allowDirectIp = true, blockedPorts = [], blockedHostnames = [], dnsTtlSeconds = 0 } = {}) {
  const ports = new Set(blockedPorts.map(Number));
  const hosts = blockedHostnames.map((s) => { try { return new RegExp(s, 'i'); } catch { return new RegExp(String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); } });

  function allowedIp(ip) {
    const kind = classify(ip);
    return kind === 'public' || (kind === 'private' && allowPrivate) || (kind === 'loopback' && allowLoopback);
  }

  /** Why a connection to host:port is refused, or '' when it may go ahead (names are checked again after lookup). */
  function refusal(host, port) {
    const h = String(host || '').replace(/^\[|\]$/g, '');
    if (ports.has(Number(port))) return `port ${port} is blocked`;
    if (hosts.some((re) => re.test(h))) return `${h} is blocked on this server`;
    // Local names, refused by name as well: a name sent to Tor is never looked up here (Tor would refuse it with a warning).
    if ((!allowLoopback && /(^|\.)localhost\.?$/i.test(h)) || (!allowPrivate && /(^|\.)local\.?$/i.test(h))) return `${h} is a private or local address`;
    if (net.isIP(h)) {
      if (!allowDirectIp) return 'connections to bare IP addresses are turned off';
      if (!allowedIp(h)) return `${h} is a private or local address`;
    }
    return '';
  }

  /** A DNS lookup (Node's, or one a library brought along) whose answers must all be public addresses. */
  const checked = (resolve) => function lookup(hostname, options, callback) {
    if (typeof options === 'function') { callback = options; options = {}; }
    if (typeof options === 'number') options = { family: options };
    resolve(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err);
      const list = Array.isArray(addresses) ? addresses : [{ address: addresses, family: net.isIP(addresses) }];
      if (!list.length || list.some((x) => !allowedIp(x.address))) return callback(Object.assign(new Error(`${hostname} points to a private or local address`), { code: 'EAWXBLOCKED' }));
      if (options.all) return callback(null, list);
      return callback(null, list[0].address, list[0].family);
    });
  };
  // Answers are remembered for PROXY_DNS_TTL, so a page's many connections to one host do not each wait for a lookup.
  // Every answer is still checked on every use.
  const ttl = Math.max(0, Number(dnsTtlSeconds) || 0) * 1000;
  const answers = new Map();
  const remembered = (hostname, options, callback) => {
    const key = `${hostname}|${options.family || 0}`;
    const hit = ttl && answers.get(key);
    if (hit && Date.now() - hit.at < ttl) { process.nextTick(callback, null, hit.addresses); return; }
    dns.lookup(hostname, options, (err, addresses) => {
      if (!err && ttl) { if (answers.size >= 2000) answers.clear(); answers.set(key, { at: Date.now(), addresses }); }
      callback(err, addresses);
    });
  };
  const lookup = checked(remembered);

  return { allowedIp, refusal, lookup };
}

module.exports = { classify, createGuard };
