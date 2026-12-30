'use strict';
/**
 * What the server can say about connections, for the consoles and Settings:
 *   GET  /api/connection           how this visitor reaches AWprox: their address, HTTPS, and its key exchange when a proxy tells
 *   POST /api/proxy/security {url}  whether a website offers post-quantum key exchange (server/pqc.js)
 */
const net = require('node:net');
const { HttpError } = require('./util/validate');
const { createLimiter } = require('./util/rate');
const { onlyIn } = require('./net-guard');

// Names nginx writes as a number when its OpenSSL is too old to know them (RFC 10024, draft-ietf-tls-mlkem).
const GROUPS = { '0x11eb': 'SecP256r1MLKEM768', '0x11ec': 'X25519MLKEM768', '0x11ed': 'SecP384r1MLKEM1024', '0x0201': 'MLKEM768', '0x0202': 'MLKEM1024' };

/** "TLSv1.3 X25519MLKEM768", as deploy/nginx writes it into X-AWX-TLS. */
function tlsOf(text) {
  const m = /^(TLSv1(?:\.[123])?)(?: ([\w.:-]{0,40}))?$/.exec(String(text || '').trim());
  if (!m) return null;
  const group = GROUPS[(m[2] || '').toLowerCase()] || m[2] || '';
  return { protocol: m[1], group, pq: group ? /mlkem/i.test(group) : null };
}

function register(ctx) {
  const { app, config, pqc, guard } = ctx;
  const limiter = createLimiter({ windowMs: 60_000, max: 30 * config.auth.rateScale });
  ctx.onClose.push(() => limiter.stop());

  app.get('/api/connection', (req, res) => {
    const forwarded = Boolean(req.get('x-forwarded-for')) && app.get('trust proxy fn')(req.socket.remoteAddress, 0); // else anybody could write these headers
    const address = String(req.ip || '').replace(/^::ffff:(?=\d+\.)/, '');
    const own = req.socket.encrypted ? { protocol: req.socket.getProtocol(), group: pqc.active === 'pq' ? 'ML-KEM' : '', pq: pqc.active === 'pq' ? true : null } : null;
    res.set('Cache-Control', 'no-store').json({ address, family: net.isIP(address), https: req.secure, forwarded, cloudflare: forwarded && Boolean(req.get('cf-ray')), tls: forwarded ? tlsOf(req.get('x-awx-tls')) : own });
  });

  app.post('/api/proxy/security', async (req, res) => {
    let url;
    try { url = new URL(req.body?.url); } catch { /* below */ }
    if (url?.protocol !== 'https:') throw new HttpError(400, 'invalid_input', 'Give an address that begins with https://.');
    if (!config.proxy.enabled) throw new HttpError(503, 'proxy_off', 'The proxy is turned off on this server.');
    if (!limiter.hit(req.ip).ok) throw new HttpError(429, 'rate_limited', 'Too many checks. Wait a moment.');
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const port = Number(url.port) || 443;
    const why = guard.refusal(host, port) || (onlyIn(host) && `only ${onlyIn(host)} knows that name, and nobody else is asked about it`);
    if (why) throw new HttpError(400, 'refused', `Refused: ${why}.`);
    const answer = await pqc.probe({ host, port, lookup: guard.lookup }).catch((err) => { throw new HttpError(400, err.code === 'EAWXBLOCKED' ? 'refused' : 'unreachable', err.code === 'EAWXBLOCKED' ? `Refused: ${err.message}.` : `${url.host} could not be reached (${err.code || err.message}).`); });
    res.set('Cache-Control', 'no-store').json({ host: url.host, ...answer });
  });
}

module.exports = { register, tlsOf };
