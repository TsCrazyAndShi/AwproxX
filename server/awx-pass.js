'use strict';
/**
 * Signed in at the websites' own address. With PROXY_SUBDOMAIN websites open at an address where AWprox's sign-in cookie is never
 * sent, yet Tor and I2P are for signed-in accounts only, and staff get in during maintenance. So AWprox's page asks for a ticket,
 * good for one minute, and the hidden page at the websites' address (public/ax/host.js) trades it for a cookie of its own.
 * The cookie only names the session: it opens the engine and nothing else, scripts cannot read it, and it ends with the session.
 */
const { token, hmac, safeEqual } = require('./util/ids');

const TICKET_MS = 60_000;

function createPass({ sessions, secret, secure }) {
  const name = secure ? '__Host-awx_web' : 'awx_web'; // on https no other address can plant a cookie of that name
  const key = secret || token(); // without SESSION_SECRET: new with every start, and AWprox's page asks again when it reconnects
  const sign = (kind, text) => hmac(key, `awx-pass|${kind}|${text}`);
  return {
    ticket(sessionId) {
      const text = `${sessionId}.${Date.now() + TICKET_MS}`;
      return `${text}.${sign('ticket', text)}`;
    },
    /** The Set-Cookie line for a ticket, or '' when it is not a good one. */
    redeem(ticket) {
      const [id, until, mac] = String(ticket).split('.');
      if (!mac || !(Number(until) > Date.now()) || !safeEqual(mac, sign('ticket', `${id}.${until}`))) return '';
      return `${name}=${id}.${sign('cookie', id)}; Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
    },
    /** The live { session, user } a Cookie header names, or null. */
    async resolve(header) {
      for (const pair of String(header || '').split(/;\s*/)) {
        const eq = pair.indexOf('=');
        if (pair.slice(0, eq) !== name) continue;
        const [id, mac] = pair.slice(eq + 1).split('.');
        if (mac && safeEqual(mac, sign('cookie', id))) return sessions.byId(id);
      }
      return null;
    },
  };
}

module.exports = { createPass };
