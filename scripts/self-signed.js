'use strict';
/**
 * A throwaway certificate nobody vouches for, for tests and for `npm run nginx:check` (nginx wants a certificate before it
 * looks at a configuration). Key and signature come from Node's crypto; this file only puts them into the X.509 form.
 * Never for a real site: browsers warn about it.
 */
const crypto = require('node:crypto');
const net = require('node:net');

const size = (n) => (n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255]);
const der = (tag, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([Buffer.from([tag, ...size(body.length)]), body]); };
const seq = (...parts) => der(0x30, ...parts);
const oid = (hex) => der(0x06, Buffer.from(hex, 'hex'));
const when = (ms) => der(0x17, Buffer.from(new Date(ms).toISOString().replace(/^..(..)-(..)-(..)T(..):(..):(..).*/, '$1$2$3$4$5$6Z')));

/** { key, cert } in PEM form, good for `names` (host names and IPv4 addresses) for two days. */
function selfSigned(names = ['localhost', '127.0.0.1']) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const ecdsaWithSha256 = seq(oid('2a8648ce3d040302'));
  const name = seq(der(0x31, seq(oid('550403'), der(0x0c, Buffer.from(names[0])))));
  const altNames = seq(...names.map((n) => (net.isIPv4(n) ? der(0x87, Buffer.from(n.split('.').map(Number))) : der(0x82, Buffer.from(n)))));
  const serial = crypto.randomBytes(8);
  serial[0] = (serial[0] & 0x7f) | 1; // a positive number without a leading zero
  const body = seq(
    der(0xa0, der(0x02, Buffer.from([2]))), der(0x02, serial), ecdsaWithSha256, name,
    seq(when(Date.now() - 86_400_000), when(Date.now() + 2 * 86_400_000)), name,
    publicKey.export({ type: 'spki', format: 'der' }),
    der(0xa3, seq(seq(oid('551d11'), der(0x04, altNames)))),
  );
  const cert = seq(body, ecdsaWithSha256, der(0x03, Buffer.from([0]), crypto.sign('sha256', body, privateKey)));
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    cert: `-----BEGIN CERTIFICATE-----\n${cert.toString('base64').replace(/.{64}/g, '$&\n')}\n-----END CERTIFICATE-----\n`,
  };
}

module.exports = { selfSigned };
