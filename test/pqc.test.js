'use strict';
/**
 * Post-quantum key exchange (server/pqc.js): what each PQC_MODE really does, seen from real TLS servers and clients on this
 * computer. A website that only takes ML-KEM, one that only takes X25519 and one that stops at TLS 1.2 tell the modes apart.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const tls = require('node:tls');
const { startTestServer, client } = require('./helpers');
const { selfSigned } = require('../scripts/self-signed');
const { loadConfig } = require('../server/config');
const { createPqc } = require('../server/pqc');

const CERT = selfSigned();
tls.setDefaultCACertificates([...tls.getCACertificates('default'), CERT.cert]); // the engine checks certificates, as it should
const ax = (url) => { const u = new URL(url); return `/ax/${Buffer.from(u.origin).toString('base64url')}${u.pathname}`; };

/** A website over HTTPS that takes only what `options` allow, or one without encryption. */
async function site(options, plain = false) {
  const server = (plain ? http : https).createServer({ ...CERT, ...options }, (_req, res) => { res.setHeader('content-type', 'text/html'); res.end('<title>site</title>it opened'); });
  server.on('tlsClientError', () => {});
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  return { url: `http${plain ? '' : 's'}://127.0.0.1:${port}/`, host: `127.0.0.1:${port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

test('PQC_MODE is hybrid unless it says otherwise, and a typo stops the server', () => {
  assert.equal(loadConfig({}).pqc.mode, 'hybrid');
  for (const mode of ['classical', 'hybrid', 'pq']) assert.equal(loadConfig({ PQC_MODE: mode.toUpperCase() }).pqc.mode, mode);
  assert.throws(() => loadConfig({ PQC_MODE: 'quantum' }), /PQC_MODE must be hybrid, classical or pq/);
});

test('an older Node.js without ML-KEM: hybrid says that it falls back, pq does not start', () => {
  const said = [];
  const old = createPqc('hybrid', { supported: false, log: { warn: (m) => said.push(m) } });
  assert.deepEqual([old.info().mode, old.info().active], ['hybrid', 'classical']);
  assert.match(old.info().reason, /22\.20/);
  assert.equal(said.length, 1, 'the log says it once');
  assert.throws(() => createPqc('pq', { supported: false }), /PQC_MODE=pq needs ML-KEM.*PQC_MODE=hybrid/s, 'it must not go on without what it promises');
  assert.equal(createPqc('classical', { supported: false }).info().reason, '');
});

test('what each mode opens', { timeout: 60_000 }, async (t) => {
  const sites = { mlkem: await site({ ecdhCurve: 'X25519MLKEM768' }), pure: await site({ ecdhCurve: 'MLKEM1024' }), x25519: await site({ ecdhCurve: 'X25519' }), tls12: await site({ maxVersion: 'TLSv1.2' }), both: await site({}), http: await site({}, true) };
  t.after(() => Object.values(sites).forEach((s) => s.close()));
  const opens = { classical: ['x25519', 'tls12', 'both', 'http'], hybrid: ['mlkem', 'x25519', 'tls12', 'both', 'http'], pq: ['mlkem', 'pure', 'both'] };

  for (const [mode, open] of Object.entries(opens)) {
    await t.test(mode, async () => {
      const srv = await startTestServer({ PQC_MODE: mode, PROXY_ALLOW_LOOPBACK: 'true' });
      try {
        const c = client(srv.base);
        assert.deepEqual((await c.get('/api/proxy/info')).json.pqc, { mode, active: mode, reason: '' });
        for (const [name, s] of Object.entries(sites)) {
          const r = await c.get(ax(s.url), { headers: { 'sec-fetch-dest': 'iframe' } });
          if (open.includes(name)) assert.match(r.text, /it opened/, `${mode}: the ${name} site opens`);
          else {
            assert.equal(r.status, name === 'http' ? 403 : 502, `${mode}: the ${name} site does not open`);
            if (mode === 'pq') assert.match(r.text, name === 'http' ? /no encryption \(http:\/\/\), and this server allows nothing without/ : /no post-quantum encryption, and this server allows nothing else/, 'and the page says why');
            else assert.doesNotMatch(r.text, /post-quantum/);
          }
        }
        // A website is asked which it has, whatever the mode.
        const ask = async (s) => { const r = (await c.post('/api/proxy/security', { url: s.url })).json; return [r.pq, r.protocol, r.group]; };
        assert.deepEqual(await ask(sites.both), [true, 'TLSv1.3', 'ML-KEM with a classical curve']);
        assert.deepEqual(await ask(sites.x25519), [false, 'TLSv1.3', 'X25519']);
        assert.equal((await ask(sites.tls12))[0], false);
      } finally { await srv.stop(); }
    });
  }
});

test('asking a website is guarded like opening it', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.stop());
  const c = client(srv.base);
  for (const url of ['https://127.0.0.1/', 'https://localhost/', 'https://192.168.1.1/', 'https://example.com:25/', 'https://[::1]/', 'https://hidden.onion/', 'https://hidden.i2p/']) {
    const r = await c.post('/api/proxy/security', { url });
    assert.equal(r.status, 400, url);
    assert.equal(r.json.error, 'refused', url);
  }
  for (const url of ['', 'http://example.com/', 'file:///etc/passwd', 'nonsense', 5]) assert.equal((await c.post('/api/proxy/security', { url })).status, 400, String(url));
});

test('AWprox over its own HTTPS keeps to the mode for its visitors too', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awx-cert-'));
  for (const k of ['key', 'cert']) fs.writeFileSync(path.join(dir, k), CERT[k]);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const visit = (port, options) => new Promise((resolve) => {
    const s = tls.connect({ port, host: '127.0.0.1', rejectUnauthorized: false, ...options }, () => { resolve(true); s.destroy(); });
    s.on('error', () => resolve(false));
  });
  for (const [mode, old] of [['hybrid', true], ['pq', false]]) {
    const srv = await startTestServer({ PQC_MODE: mode, TLS_CERT_FILE: path.join(dir, 'cert'), TLS_KEY_FILE: path.join(dir, 'key') });
    assert.equal(await visit(srv.port, { ecdhCurve: 'X25519MLKEM768' }), true, `${mode}: a current browser`);
    assert.equal(await visit(srv.port, { ecdhCurve: 'X25519' }), old, `${mode}: a browser without ML-KEM`);
    assert.equal(await visit(srv.port, { maxVersion: 'TLSv1.2' }), old, `${mode}: TLS 1.2`);
    await srv.stop();
  }
});

test('what the server can say about a visitor\'s own connection', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.stop());
  const c = client(srv.base);
  const via = async (headers, server = c) => (await server.get('/api/connection', { headers })).json;
  assert.deepEqual(await via({}), { address: '127.0.0.1', family: 4, https: false, forwarded: false, cloudflare: false, tls: null });
  const nginx = { 'x-forwarded-for': '203.0.113.9', 'x-forwarded-proto': 'https', 'x-awx-tls': 'TLSv1.3 X25519MLKEM768' };
  assert.deepEqual(await via(nginx), { address: '203.0.113.9', family: 4, https: true, forwarded: true, cloudflare: false, tls: { protocol: 'TLSv1.3', group: 'X25519MLKEM768', pq: true } });
  assert.deepEqual((await via({ ...nginx, 'x-awx-tls': 'TLSv1.3 0x11ec' })).tls, { protocol: 'TLSv1.3', group: 'X25519MLKEM768', pq: true }, 'nginx with an OpenSSL that has no name for it');
  assert.deepEqual((await via({ ...nginx, 'x-awx-tls': 'TLSv1.2 prime256v1' })).tls, { protocol: 'TLSv1.2', group: 'prime256v1', pq: false });
  assert.deepEqual((await via({ ...nginx, 'x-awx-tls': 'TLSv1.3 ' })).tls, { protocol: 'TLSv1.3', group: '', pq: null }, 'an old nginx does not say');
  assert.equal((await via({ ...nginx, 'x-awx-tls': '<script>' })).tls, null);
  assert.equal((await via({ ...nginx, 'cf-ray': '8f1-AMS' })).cloudflare, true, 'then the page asks Cloudflare how the visitor reached it');
  const alone = await startTestServer({ TRUST_PROXY: '0' });
  t.after(() => alone.stop());
  assert.deepEqual(await via({ ...nginx, 'cf-ray': 'x' }, client(alone.base)), { address: '127.0.0.1', family: 4, https: false, forwarded: false, cloudflare: false, tls: null }, 'a visitor who writes the header is not believed');
});
