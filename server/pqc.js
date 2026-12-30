'use strict';
/**
 * Post-quantum key exchange for AWprox's own TLS connections: to websites (server/awx-engine.js) and, with TLS_CERT_FILE,
 * from visitors. Traffic that is recorded today can be opened later by a large quantum computer, unless its keys were agreed
 * with ML-KEM (NIST FIPS 203). All of the cryptography is OpenSSL's, which comes with Node.js; this file only chooses.
 *
 *   PQC_MODE=hybrid     (default) X25519 and ML-KEM-768 together (RFC 10024) wherever the other side has it, else X25519
 *   PQC_MODE=classical  never ML-KEM: for networks whose filters choke on the longer first message
 *   PQC_MODE=pq         ML-KEM or nothing: a website without it does not open
 *
 * It covers the key exchange, which is what recorded traffic depends on. Certificates are still signed the classical way,
 * because no public authority signs with ML-DSA yet.
 */
const net = require('node:net');
const tls = require('node:tls');

const HYBRID = 'X25519MLKEM768:SecP256r1MLKEM768:SecP384r1MLKEM1024';
const CLASSICAL = 'X25519:P-256:P-384:P-521';
/** What each mode adds to a TLS connection. hybrid adds nothing: Node's own choice begins with X25519MLKEM768 and offers X25519 in
 *  the same message, so a website without ML-KEM costs no extra round trip. pq needs TLS 1.3, the only version with ML-KEM. */
const OPTIONS = {
  hybrid: {},
  classical: { ecdhCurve: CLASSICAL },
  pq: { ecdhCurve: `${HYBRID}:MLKEM768:MLKEM1024`, minVersion: 'TLSv1.3' },
};
/** The other side has none of the key exchanges (or TLS versions) it was offered. Node says so in the code or, as EPROTO, in the message. */
const noneInCommon = (err) => /(?:handshake.failure|protocol.version|(?:unsupported|wrong).(?:protocol|version)|key.share|shared.group|illegal.parameter)/i.test(`${err?.code} ${err?.message}`);
const known = () => { try { tls.createSecureContext({ ecdhCurve: 'X25519MLKEM768' }); return true; } catch { return false; } };

/** `supported`: whether this Node.js has ML-KEM (tests say no to play an older one). */
function createPqc(mode, { supported = known(), log = null } = {}) {
  if (mode === 'pq' && !supported) {
    throw new Error(`PQC_MODE=pq needs ML-KEM, which this Node.js does not have (${process.version}, OpenSSL ${process.versions.openssl}). Use Node.js 22.20 or newer from nodejs.org, or set PQC_MODE=hybrid.`);
  }
  const active = supported ? mode : 'classical';
  const reason = active === mode ? '' : 'The Node.js on this server has no ML-KEM, so connections are classical. Node.js 22.20 or newer from nodejs.org has it.';
  if (reason) log?.warn?.(`[pqc] ${reason}`);

  return {
    active,
    /** For tls.connect(), https.Agent and https.createServer(). */
    options: OPTIONS[active],
    /** Whether a website was turned down because of PQC_MODE=pq. */
    turnedDown: (err) => active === 'pq' && noneInCommon(err),
    info: () => ({ mode, active, reason }),
    /** Asks a website for a post-quantum connection, then, when it says no, for an ordinary one. Sends nothing but the handshake. */
    async probe({ host, port, lookup }) {
      const knock = (options) => new Promise((resolve, reject) => {
        const s = tls.connect({ host, port, lookup, servername: net.isIP(host) ? undefined : host, rejectUnauthorized: false, ...options });
        s.setTimeout(8000, () => s.destroy(Object.assign(new Error('no answer'), { code: 'ETIMEDOUT' })));
        s.once('error', reject);
        s.once('secureConnect', () => { resolve({ protocol: s.getProtocol(), group: s.getEphemeralKeyInfo()?.name || '' }); s.destroy(); });
      });
      if (supported) {
        try { return { pq: true, protocol: (await knock({ ecdhCurve: HYBRID, minVersion: 'TLSv1.3' })).protocol, group: 'ML-KEM with a classical curve' }; } catch (err) { if (!noneInCommon(err)) throw err; }
      }
      return { pq: supported ? false : null, ...(await knock({ ecdhCurve: CLASSICAL })) };
    },
  };
}

module.exports = { createPqc };
