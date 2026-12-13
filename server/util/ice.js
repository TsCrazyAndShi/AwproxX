'use strict';
const crypto = require('node:crypto');

/**
 * ICE servers for WebRTC.
 * STUN comes from STUN_URLS. TURN uses time-limited credentials derived from TURN_SECRET (coturn "use-auth-secret"),
 * so long-lived TURN passwords never reach the browser. If neither is configured the list is empty and WebRTC
 * only works where peers can reach each other directly. The UI says so instead of pretending otherwise.
 */
function buildIceServers(config, userKey = 'anon', now = Date.now()) {
  const { stunUrls, turnUrls, turnSecret, turnTtlSeconds } = config.ice;
  const servers = [];
  if (stunUrls.length) servers.push({ urls: stunUrls });
  if (turnUrls.length && turnSecret) {
    const expiry = Math.floor(now / 1000) + turnTtlSeconds;
    const username = `${expiry}:${String(userKey).replace(/[^\w.-]/g, '').slice(0, 32) || 'anon'}`;
    const credential = crypto.createHmac('sha1', turnSecret).update(username).digest('base64');
    servers.push({ urls: turnUrls, username, credential });
  }
  return servers;
}

function iceSummary(config) {
  return { stun: config.ice.stunUrls.length > 0, turn: config.ice.turnUrls.length > 0 && Boolean(config.ice.turnSecret) };
}

module.exports = { buildIceServers, iceSummary };
