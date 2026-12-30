'use strict';
/**
 * The nginx configurations (scripts/nginx.js, deploy/nginx). They are read here as nginx reads them, word by word. Where nginx
 * is installed it reads them itself (`nginx -t`), and then stands in front of AWprox as it does on the server.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const http2 = require('node:http2');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const tls = require('node:tls');
const { once } = require('node:events');
const { spawnSync } = require('node:child_process');
const { WebSocket, WebSocketServer } = require('ws');
const { io } = require('socket.io-client');
const { render, installed, trial, tryOut } = require('../scripts/nginx');
const { startTestServer } = require('./helpers');
const { boot, freePort } = require('./db-servers');

/** [{ words: ['listen', '80'], block: [...] }, ...] */
function parse(text) {
  const tokens = text.match(/#[^\n]*|'[^']*'|"[^"]*"|[{};]|[^\s{};'"]+/g).filter((t) => t[0] !== '#');
  const read = () => {
    const out = [];
    for (let words = []; tokens.length;) {
      const t = tokens.shift();
      if (t === '}') { assert.deepEqual(words, [], 'a ; is missing before }'); return out; }
      if (t === ';') { out.push({ words }); words = []; } else if (t === '{') { out.push({ words, block: read() }); words = []; } else words.push(t.replace(/^(['"])(.*)\1$/s, '$2'));
    }
    return out;
  };
  return read();
}
const all = (nodes, name) => nodes.filter((n) => n.words[0] === name).map((n) => n.words.slice(1).join(' '));
const servers = (text) => parse(text).filter((n) => n.words[0] === 'server').map((n) => n.block);
const app = (text) => servers(text).find((s) => s.some((n) => n.words[0] === 'location' && n.words[1] === '~'));
const everyWord = (nodes) => nodes.flatMap((n) => [n.words[0], ...everyWord(n.block || [])]);

test('the files in deploy/nginx are exactly what npm run nginx writes', () => {
  for (const [file, options] of [['xdsglobal.com.conf', {}], ['xdsglobal.com.tunnel.conf', { tunnel: true }], ['any-domain.conf', { anyDomain: true }]]) {
    assert.equal(fs.readFileSync(path.join(__dirname, '..', 'deploy', 'nginx', file), 'utf8').replaceAll('\r\n', '\n'), render(options), `${file}: run npm run nginx again`);
  }
});

test('an older nginx gets no word it does not know', () => {
  for (const [version, unknown] of [['1.18.0', ['http2', 'ssl_reject_handshake', '$ssl_curve']], ['1.19.6', ['http2', '$ssl_curve']], ['1.22.1', ['http2']], ['1.24.0', ['http2']], ['1.25.1', []], ['1.30.0', []]]) {
    const text = render({ version });
    const words = everyWord(parse(text));
    for (const w of ['http2', 'ssl_reject_handshake']) assert.equal(words.includes(w), !unknown.includes(w), `${w} for ${version}`);
    assert.equal(/X-AWX-TLS "[^"]*\$ssl_curve/.test(text), !unknown.includes('$ssl_curve'), `$ssl_curve for ${version}`);
    assert.equal(all(app(text), 'listen').some((l) => /http2/.test(l)), unknown.includes('http2'), `${version} has HTTP/2 one way or the other`);
    // Until 1.19.7 HTTP/2 had limits of its own: 4 KB a header would turn away people with many cookies of websites.
    assert.deepEqual([...all(app(text), 'http2_max_field_size'), ...all(app(text), 'http2_max_header_size')], ['1.18.0', '1.19.6'].includes(version) ? ['32k', '128k'] : [], version);
  }
});

test('websites of every kind are passed on piece by piece, at any size, and leave no trace in the logs', () => {
  for (const text of [render(), render({ tunnel: true }), render({ anyDomain: true })]) {
    const engine = app(text).find((n) => n.words[1] === '~');
    const matches = new RegExp(engine.words[2]);
    for (const p of ['/ax/aHR0cHM', '/ax/~aHR0cHM/x', '/axt/aHR0cHM/', '/axi/aHR0cHM/', '/remote']) assert.match(p, matches); // without the question mark, as nginx compares them
    for (const p of ['/', '/api/health', '/axe/', '/x/ax/', '/remotes']) assert.doesNotMatch(p, matches);
    for (const [word, value] of [['error_log', '/dev/null crit'], ['proxy_buffering', 'off'], ['proxy_request_buffering', 'off'], ['client_max_body_size', '0'], ['proxy_read_timeout', '1h']]) assert.deepEqual(all(engine.block, word), [value], word);
    // Requests that end elsewhere, on the page for a restart or on a redirect, may have been for a website too.
    for (const s of servers(text)) assert.deepEqual(all(s, 'access_log'), ['off']);
    // A website's own X-Accel-Redirect would make nginx answer with another page of AWprox.
    assert.match(all(engine.block, 'proxy_ignore_headers')[0] || '', /^X-Accel-Redirect X-Accel-Expires X-Accel-Limit-Rate X-Accel-Buffering X-Accel-Charset$/);
    assert.deepEqual(all(app(text), 'error_page'), ['502 504 =503 @away'], 'a restart is 503: with 502 Cloudflare shows a page of its own');
    // Nothing in a location may repeat proxy_set_header: nginx would then drop all of the server's.
    for (const n of app(text)) if (n.block) assert.deepEqual(all(n.block, 'proxy_set_header'), []);
  }
});

test('the visitor is who connected, or whom Cloudflare names, and nobody else decides it', () => {
  const s = app(render());
  const sent = Object.fromEntries(all(s, 'proxy_set_header').map((l) => { const i = l.indexOf(' '); return [l.slice(0, i), l.slice(i + 1)]; }));
  assert.deepEqual([sent['X-Forwarded-For'], sent['X-Real-IP'], sent['X-Forwarded-Proto'], sent.Host], ['$remote_addr', '$remote_addr', '$awx_proto', '$host']);
  assert.deepEqual([sent.Upgrade, sent.Connection], ['$http_upgrade', '$awx_connection']);
  assert.deepEqual(all(s, 'real_ip_header'), ['CF-Connecting-IP']);
  const believed = all(s, 'set_real_ip_from');
  assert.ok(believed.includes('127.0.0.1') && believed.includes('104.16.0.0/13'));
  assert.ok(believed.every((r) => r === '127.0.0.1' || /\/\d+$/.test(r)));
  assert.ok(!believed.some((r) => /^(?:0\.0\.0\.0|10\.|192\.168\.|::\/0)/.test(r)));
  assert.deepEqual(all(app(render({ tunnel: true })), 'set_real_ip_from'), ['127.0.0.1']);
  for (const o of [{}, { tunnel: true }, { anyDomain: true }]) assert.ok(all(app(render(o)), 'listen').includes('127.0.0.1:8090'), 'the entrance without HTTPS is for this computer only');
  assert.deepEqual(all(app(render({ tunnel: true })), 'listen'), ['127.0.0.1:8090'], 'and with a tunnel it is the only one');
});

test('PQC_MODE has the same meaning in nginx', () => {
  assert.deepEqual(all(app(render()), 'ssl_ecdh_curve'), [], 'hybrid: OpenSSL\'s own list, which has it');
  assert.deepEqual([all(app(render({ pqc: 'pq' })), 'ssl_ecdh_curve'), all(app(render({ pqc: 'pq' })), 'ssl_protocols')], [['X25519MLKEM768'], ['TLSv1.3']]);
  assert.ok(servers(render({ pqc: 'pq' })).slice(1).every((s) => all(s, 'ssl_protocols')[0] === 'TLSv1.3'), 'on every server of the port: nginx takes some of it from the default one');
  assert.doesNotMatch(all(app(render({ pqc: 'classical' })), 'ssl_ecdh_curve')[0], /MLKEM/);
});

test('the command prints for another domain and refuses what it cannot read', () => {
  const run = (...args) => spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'nginx.js'), ...args], { encoding: 'utf8' });
  const ok = run('--domain', 'school.example.com', '--port', '9000', '--no-www', '--nginx', '1.24.0');
  assert.deepEqual(all(app(ok.stdout), 'server_name'), ['school.example.com web.school.example.com']);
  assert.match(ok.stdout, /server 127\.0\.0\.1:9000;/);
  assert.doesNotMatch(ok.stdout, /www\.|xdsglobal/);
  for (const args of [['--domian', 'x'], ['--domain', 'x; include /etc/passwd'], ['--port'], ['--pqc', 'none']]) {
    const bad = run(...args);
    assert.equal(bad.status, 1, args.join(' '));
    assert.equal(bad.stdout, '');
  }
});

const here = installed();
const skip = here ? false : 'no nginx on this computer; on the server: npm run nginx -- --check';
const mlkem = /^(?:3\.(?:[5-9]|\d\d)|[4-9])\./.test(here?.openssl); // OpenSSL 3.5 and newer
test('nginx itself accepts them', { skip }, () => {
  for (const options of [{}, { tunnel: true }, { anyDomain: true }, { pqc: 'classical' }]) {
    const { ok, said } = tryOut(render({ ...options, version: here.version }));
    assert.ok(ok, said);
  }
});

test('AWprox behind the real nginx', { skip, timeout: 120_000 }, async (t) => {
  // A website that answers in two halves, counts what it is sent and echoes WebSocket messages.
  let second;
  let arrived = 0;
  const site = http.createServer((req, res) => {
    if (req.url === '/slow') { res.writeHead(200, { 'content-type': 'text/plain' }); res.write('first'); second = () => res.end(' second'); return; }
    req.on('data', (d) => { arrived += d.length; });
    req.on('end', () => res.end(`got ${arrived}`));
  });
  new WebSocketServer({ server: site }).on('connection', (ws) => ws.on('message', (m) => ws.send(`echo ${m}`)));
  await once(site.listen(0, '127.0.0.1'), 'listening');
  const ax = (p) => `/ax/${Buffer.from(`http://127.0.0.1:${site.address().port}`).toString('base64url')}${p}`;

  const port = await freePort();
  const env = { PORT: String(port), NODE_ENV: 'production', PUBLIC_URL: 'https://xdsglobal.com', PROXY_SUBDOMAIN: 'web', PROXY_ALLOW_LOOPBACK: 'true' };
  let srv = await startTestServer(env);
  const stops = [];
  t.after(async () => { for (const stop of stops) await stop(); await srv.stop(); site.closeAllConnections(); site.close(); });

  /** nginx with one of the configurations: { ports, ask(path, options), agent(options) }. Requests go by name, as on the internet. */
  async function start(options = {}, names = ['xdsglobal.com']) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awx-nginx-'));
    const ports = { http: await freePort(), https: await freePort(), entrance: await freePort() };
    const main = trial(render({ version: here.version, port, entrance: ports.entrance, ...options }), dir, { ...ports, names, main: 'daemon off;\nmaster_process off;\n' });
    fs.mkdirSync(path.join(dir, 'webroot', '.well-known', 'acme-challenge'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'webroot', '.well-known', 'acme-challenge', 'token'), 'proof');
    const ca = names.map((n) => fs.readFileSync(path.join(dir, 'live', n, 'fullchain.pem'), 'utf8'));
    stops.push(await boot('nginx', ['-p', dir, '-c', main], ports.entrance, dir));
    const lookup = (_name, o, done) => (o.all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4));
    const agent = (o) => new https.Agent({ ca, lookup, ...o });
    const ask = (p, { name = names[0], to = 'https', headers, body, method, localAddress, ...o } = {}) => new Promise((resolve, reject) => {
      const how = { method, localAddress, headers: { host: name, ...headers } };
      const req = to === 'https' ? https.request(`https://${name}:${ports.https}${p}`, { ...how, agent: agent(o) }) : http.request({ ...how, host: '127.0.0.1', port: ports[to], path: p });
      req.on('error', reject).on('response', async (res) => {
        let text = '';
        for await (const d of res.setEncoding('utf8')) text += d;
        resolve({ status: res.statusCode, headers: res.headersDistinct, text, json: /json/.test(res.headers['content-type']) ? JSON.parse(text) : null });
      }).end(body);
    });
    return { ports, ca, ask, agent };
  }
  const { ports, ca, ask, agent } = await start();
  const HSTS = ['max-age=31536000; includeSubDomains'];

  await t.test('the page, over HTTP/2 too, also with many cookies, and every security header once', async () => {
    const r = await ask('/');
    assert.equal(r.status, 200);
    assert.deepEqual([r.headers['strict-transport-security'], r.headers.server], [HSTS, ['nginx']]);
    for (const h of ['content-security-policy', 'x-content-type-options', 'referrer-policy']) assert.equal(r.headers[h]?.length, 1, h);
    const h2 = http2.connect('https://xdsglobal.com', { createConnection: () => tls.connect({ host: '127.0.0.1', port: ports.https, servername: 'xdsglobal.com', ca, ALPNProtocols: ['h2'] }) });
    const [got] = await once(h2.request({ ':path': '/', cookie: `axc_a=${'x'.repeat(10_000)}` }), 'response');
    h2.destroy();
    assert.equal(got[':status'], 200);
  });

  await t.test('port 80 leads to HTTPS, www to the short name, and no other name gets an answer', async () => {
    assert.deepEqual((await ask('/a?b=1', { to: 'http', name: 'web.xdsglobal.com' })).headers.location, ['https://web.xdsglobal.com/a?b=1']);
    assert.equal((await ask('/.well-known/acme-challenge/token', { to: 'http' })).text, 'proof', "Let's Encrypt's question");
    assert.deepEqual((await ask('/a?b=1', { name: 'www.xdsglobal.com' })).headers.location, ['https://xdsglobal.com/a?b=1']);
    for (const servername of ['other.example', '']) await assert.rejects(ask('/', { servername }), /unrecognized name/);
    assert.equal((await ask('/', { servername: 'xdsglobal.com', headers: { host: 'other.example' } })).status, 421);
  });

  await t.test('AWprox hears how the visitor is connected, and with which key exchange', async () => {
    const connection = async (o) => (await ask('/api/connection', o)).json.tls;
    if (mlkem) assert.deepEqual(await connection(), { protocol: 'TLSv1.3', group: 'X25519MLKEM768', pq: true });
    assert.deepEqual(await connection({ ecdhCurve: 'X25519' }), { protocol: 'TLSv1.3', group: 'X25519', pq: false });
    assert.deepEqual(await connection({ ecdhCurve: 'P-256', maxVersion: 'TLSv1.2' }), { protocol: 'TLSv1.2', group: 'prime256v1', pq: false });
  });

  await t.test('nobody can pass for another address, except Cloudflare on this computer', async () => {
    const lies = { 'cf-connecting-ip': '6.6.6.6', 'x-forwarded-for': '6.6.6.6', 'x-real-ip': '6.6.6.6', 'x-forwarded-proto': 'http', 'x-awx-tls': 'TLSv1.3 MLKEM1024' };
    const direct = (await ask('/api/connection', { headers: lies, localAddress: '127.0.0.2', ecdhCurve: 'X25519' })).json;
    assert.deepEqual([direct.address, direct.https, direct.tls.group], ['127.0.0.2', true, 'X25519']);
    const tunnel = (await ask('/api/connection', { to: 'entrance', headers: { 'cf-connecting-ip': '203.0.113.9', 'x-forwarded-proto': 'https', 'cf-ray': '1' } })).json;
    assert.deepEqual([tunnel.address, tunnel.https, tunnel.cloudflare, tunnel.tls], ['203.0.113.9', true, true, null]);
  });

  await t.test('websites come through piece by piece, in both directions, and so do WebSockets', { timeout: 20_000 }, async () => {
    const request = (p, o) => https.request(`https://web.xdsglobal.com:${ports.https}${ax(p)}`, { agent: agent(), headers: { host: 'web.xdsglobal.com' }, ...o });
    const [down] = await once(request('/slow').end(), 'response');
    assert.equal(String((await once(down, 'data'))[0]), 'first', 'before the website is done');
    second();
    assert.equal(String((await once(down, 'data'))[0]), ' second');

    const up = request('/upload', { method: 'POST' });
    up.write(Buffer.alloc(1e6));
    while (!arrived) await new Promise((r) => setTimeout(r, 20)); // it has the beginning while the rest is still to come
    up.end(Buffer.alloc(19e6));
    const [answer] = await once(up, 'response');
    assert.equal(String((await once(answer, 'data'))[0]), 'got 20000000');

    const ws = new WebSocket(`wss://web.xdsglobal.com:${ports.https}${ax('/')}`, { agent: agent(), headers: { host: 'web.xdsglobal.com' } });
    await once(ws, 'open');
    ws.send('hello');
    assert.equal(String((await once(ws, 'message'))[0]), 'echo hello');
    ws.close();
  });

  await t.test('an account, and the chat connection both ways it can take', async () => {
    const origin = 'https://xdsglobal.com';
    const signup = await ask('/api/auth/signup', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ username: 'nginxuser', password: 'Sturdy-Pass-Phrase-42' }) });
    assert.equal(signup.status, 201, signup.text);
    assert.ok(signup.headers['set-cookie'].every((c) => /; Secure/i.test(c)));
    const cookie = signup.headers['set-cookie'].map((c) => c.split(';')[0]).join('; ');
    for (const transport of ['websocket', 'polling']) {
      const s = io(`https://xdsglobal.com:${ports.https}`, { transports: [transport], agent: agent(), extraHeaders: { cookie, origin, host: 'xdsglobal.com' }, reconnection: false, forceNew: true });
      await new Promise((resolve, reject) => { s.once('connect', resolve); s.once('connect_error', reject); });
      s.close();
    }
  });

  await t.test('while AWprox restarts there is a neutral page, and then AWprox again', async () => {
    await srv.stop();
    for (const p of ['/', '/api/health']) {
      const r = await ask(p);
      assert.deepEqual([r.status, r.headers['retry-after'], r.headers['cache-control'], r.headers['strict-transport-security']], [503, ['5'], ['no-store'], HSTS]);
      assert.match(r.text, /Back in a moment/);
      assert.doesNotMatch(r.text, /awprox/i);
    }
    srv = await startTestServer(env);
    assert.equal((await ask('/')).status, 200);
  });

  await t.test('for every domain: each has its own certificate', async () => {
    const any = await start({ anyDomain: true }, ['one.example', 'two.example']);
    for (const name of ['one.example', 'two.example']) {
      const s = tls.connect({ host: '127.0.0.1', port: any.ports.https, servername: name, ca: any.ca });
      await once(s, 'secureConnect');
      assert.equal(s.getPeerCertificate().subject.CN, name);
      s.destroy();
      assert.equal((await any.ask('/', { name })).status, 200);
    }
    await assert.rejects(any.ask('/', { name: 'three.example' }));
  });

  await t.test('PQC_MODE=pq: a browser without ML-KEM does not connect', { skip: mlkem ? false : 'this nginx has no ML-KEM' }, async () => {
    const strict = await start({ pqc: 'pq' });
    assert.equal((await strict.ask('/api/connection')).json.tls.group, 'X25519MLKEM768');
    await assert.rejects(strict.ask('/', { ecdhCurve: 'X25519' }), /handshake failure/);
  });
});
