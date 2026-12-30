'use strict';
/**
 * The nginx configurations (scripts/nginx.js, deploy/nginx). They are read here as nginx reads them, word by word, and
 * where nginx is installed it reads them itself (`nginx -t`).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { render, installed, tryOut } = require('../scripts/nginx');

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
test('nginx itself accepts them', { skip: here ? false : 'no nginx on this computer; on the server: npm run nginx -- --check' }, () => {
  for (const options of [{}, { tunnel: true }, { anyDomain: true }, { pqc: 'classical' }]) {
    const { ok, said } = tryOut(render({ ...options, version: here.version }));
    assert.ok(ok, said);
  }
});
