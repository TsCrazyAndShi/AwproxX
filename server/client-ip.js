'use strict';
/**
 * Who a visit comes from. A proxy (a Cloudflare Tunnel, nginx, Caddy) connects to the app itself and passes the visitor's
 * address in X-Forwarded-For, added to the right of anything the visitor sent. TRUST_PROXY says which proxies to believe:
 * `loopback` (the default) for proxies on this machine, a number for that many proxies in front of the app, proxy
 * addresses or ranges, or 0 for none. Express reads the setting, so pages, live sockets and the web proxy agree.
 */
const express = require('express');

const compiled = new Map();
function compileTrust(setting) {
  if (typeof setting === 'function') return setting;
  if (!compiled.has(setting)) {
    try {
      compiled.set(setting, express().set('trust proxy', setting).get('trust proxy fn'));
    } catch {
      throw new Error(`TRUST_PROXY=${setting} is not valid. Use loopback, the number of proxies in front of the app, proxy addresses such as 10.0.0.0/8, or 0.`);
    }
  }
  return compiled.get(setting);
}

const hopsOf = (forwardedFor) => String(forwardedFor || '').split(',').map((p) => p.trim()).filter(Boolean).reverse();

/** The visitor's address: start at whoever connected and step left through X-Forwarded-For past each trusted proxy. */
function clientIp(socketAddress, forwardedFor, setting) {
  const trust = compileTrust(setting);
  const hops = hopsOf(forwardedFor);
  let addr = socketAddress || 'unknown';
  for (let i = 0; i < hops.length && trust(addr, i); i++) addr = hops[i];
  return addr;
}

const isNearby = compileTrust('loopback, linklocal, uniquelocal');
const isLoopback = compileTrust('loopback');

/**
 * Notices a proxy that TRUST_PROXY doesn't match. Every visitor would then share the proxy's address, and with it the sign-in,
 * AI and connection limits and the online count. The log says once which setting fixes it, and the owner's Server view shows
 * the same. Only proxies on this machine or network are judged: anyone can send the header, so a stranger's never decides it.
 */
function createAddressCheck({ setting, log }) {
  let done = false;
  let fix = '';
  return {
    inspect(socketAddress, headers) {
      if (done || !headers['x-forwarded-for'] || !isNearby(socketAddress, 0)) return;
      done = true;
      const chain = [socketAddress, ...hopsOf(headers['x-forwarded-for'])];
      const cf = headers['cf-connecting-ip']; // Cloudflare's own word on the visitor, when it sits in front
      const visitor = cf && chain.includes(cf) ? cf : chain[1];
      if (clientIp(socketAddress, headers['x-forwarded-for'], setting) === visitor) return;
      const proxies = chain.slice(0, chain.indexOf(visitor));
      fix = proxies.every((a) => isLoopback(a, 0)) ? 'TRUST_PROXY=loopback' : `TRUST_PROXY=${proxies.length}`;
      log?.warn?.(`[proxy] Visits arrive through a proxy at ${socketAddress}, but TRUST_PROXY=${setting} does not match it, so visitors are not told apart and share sign-in, AI and connection limits. Set ${fix} in .env and restart.`);
    },
    status: () => ({ ok: !fix, fix }),
  };
}

module.exports = { clientIp, compileTrust, createAddressCheck };
