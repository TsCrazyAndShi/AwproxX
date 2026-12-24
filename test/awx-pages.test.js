'use strict';
/** What the AWprox engine does to pages and scripts on the server (server/awx-engine.js, server/awx-scripts.js). Local websites only. */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const zlib = require('node:zlib');
const { startTestServer } = require('./helpers');
const { AwxCookies } = require('../public/ax/cookies.js');

const enc = (o) => Buffer.from(o).toString('base64url');
/** A page's address in the engine ("~": its scripts read the site's own address). */
const page = (url, root = 'ax') => { const u = new URL(url); return `/${root}/~${enc(u.origin)}${u.pathname}${u.search}`; };
const plain = (url) => page(url).replace('~', '');
const HTML = '<!doctype html><html><head><title>t</title></head><body><iframe src="/in"></iframe><img src="https://b.test/i.png"></body></html>';
const JS = `'use strict';\nif (top === self) document.title = location.host;\n${'// padding\n'.repeat(200)}`;

/** Raw request: fetch() hides Content-Encoding and refuses to send some headers. */
const get = (base, path, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
  const req = http.request(base + path, { method, headers: { 'user-agent': 'test', ...headers } }, (res) => {
    const parts = []; res.on('data', (c) => parts.push(c));
    res.on('end', () => {
      let body = Buffer.concat(parts); const coding = res.headers['content-encoding'];
      if (coding === 'br') body = zlib.brotliDecompressSync(body); else if (coding === 'gzip') body = zlib.gunzipSync(body);
      resolve({ status: res.statusCode, headers: res.headers, coding, text: body.toString() });
    });
  });
  req.on('error', reject); req.end();
});

test('pages and scripts through the engine', { timeout: 60000 }, async (t) => {
  let resets = 0; const seen = [];
  const web = http.createServer((req, res) => {
    seen.push(req);
    const type = (x, extra = {}) => res.writeHead(200, { 'content-type': x, ...extra });
    const path = req.url.split('?')[0];
    if (path === '/page') { type('text/html; charset=utf-8', { 'content-security-policy': "default-src 'none'", 'x-frame-options': 'DENY', link: '<https://b.test>; rel=preconnect, </a.css>; rel=preload; as=style', 'speculation-rules': '"/r.json"', 'cross-origin-opener-policy': 'same-origin', etag: '"p1"' }); return res.end(HTML); }
    if (path === '/app.js') { if (req.headers['if-none-match'] === '"v1"') { res.writeHead(304, { etag: '"v1"' }); return res.end(); } type('text/javascript', { etag: '"v1"', 'content-encoding': 'gzip', 'cache-control': 'max-age=60' }); return res.end(zlib.gzipSync(JS)); }
    if (path === '/same.js') { type('text/javascript', { etag: '"s1"', 'content-encoding': 'gzip' }); return res.end(zlib.gzipSync('var a = 1;')); }
    if (path === '/big.js') { type('text/javascript'); return res.end(`${'function a(b){return b/2}\n'.repeat(20000)}location.host;`); }
    if (path === '/huge.js') { // version 1 twice, but the second time it stops after the first words; then version 2
      const n = seen.filter((r) => r.url === '/huge.js').length; const text = `var v = ${n < 3 ? 1 : 2};${'function a(b){return b/2}\n'.repeat(12000)}location.host;`;
      type('text/javascript', { etag: n < 3 ? '"h1"' : '"h2"' }); return n === 2 ? res.write(text.slice(0, 50)) : res.end(text);
    }
    if (path === '/long.js') return req.socket.end(`HTTP/1.1 200 OK\r\nContent-Type: text/javascript\r\nContent-Length: 14\r\n\r\nlocation.host;and more than it had announced`);
    if (path === '/as') { // a page, sent the way the query says
      const q = new URL(req.url, 'http://x').searchParams; const html = q.get('body') || '<!doctype html><title>t</title><script>top.x</script>';
      const text = q.get('wide') ? Buffer.concat([Buffer.from(q.get('mark') ? [0xff, 0xfe] : []), Buffer.from(html, 'utf16le')]) : Buffer.from(html, 'latin1');
      const h = {}; if (q.get('save')) h['content-disposition'] = 'attachment; filename="a.bin"'; if (q.get('type')) h['content-type'] = q.get('type'); if (q.get('coding')) h['content-encoding'] = q.get('coding');
      res.writeHead(Number(q.get('status')) || 200, h); if (q.get('slowly')) { for (const b of text) res.write(Buffer.from([b])); return res.end(); } return res.end(text);
    }
    if (path === '/mine.js') {
      const body = `var who = "${/who=(\w+)/.exec(req.headers.cookie)?.[1]}";${'function a(b){return b/2}\n'.repeat(12000)}location.host;`;
      type('text/javascript', { private: { etag: '"build-7"', 'cache-control': 'private' }, vary: { etag: '"build-7"', vary: 'Cookie' }, set: { etag: '"build-7"', 'set-cookie': 'a=b' }, dated: { 'last-modified': 'Mon, 01 Jan 2024 00:00:00 GMT', 'content-length': body.length } }[/how=(\w+)/.exec(req.url)[1]]);
      return res.end(body);
    }
    if (path === '/forever.js') { type('text/javascript', { etag: '"v9"', 'last-modified': 'Mon, 01 Jan 2024 00:00:00 GMT', 'cache-control': 'public, max-age=31536000, immutable', 'cdn-cache-control': 'max-age=999' }); return res.end(req.headers['if-none-match'] === '"v9"' ? 'asked again' : 'location.host;'); }
    if (path === '/broken.js') { type('text/javascript', { 'content-encoding': 'gzip' }); return res.end('location.host not gzip'); }
    if (path === '/go') { res.writeHead(302, { location: '/page?from=go' }); return res.end(); }
    if (path === '/marked') { type('text/html', { etag: '"m1"' }); return res.end('<p>x'); }
    if (path === '/secret') { res.writeHead(401, { 'content-type': 'text/html', 'www-authenticate': decodeURIComponent(req.url.split('?')[1]) }); return res.end('<p>no'); }
    if (path === '/letter.pdf') { type('application/pdf', req.url.includes('?') ? { 'content-disposition': 'inline; filename="my letter.pdf"' } : {}); return res.end('%PDF-1.4'); }
    if (path === '/link') { type('text/html', { link: decodeURIComponent(req.url.split('?')[1]) }); return res.end('<p>x'); }
    if (path === '/cookie') { type('text/plain', { 'set-cookie': /who=(\w+)/.test(req.url) ? `who=${/who=(\w+)/.exec(req.url)[1]}; Path=/` : 'seen=1; Path=/' }); return res.end('ok'); }
    if (path === '/refused') { res.writeHead(403, { 'content-type': 'text/html', 'content-length': 0, 'set-cookie': 'check=1' }); return res.end(); }
    if (path === '/policy') { type('text/html', { 'permissions-policy': 'autoplay=()' }); return res.end('<p>x</p>'); }
    if (path === '/echo') { type('application/json'); return res.end(JSON.stringify(req.headers)); }
    if (path === '/reset') { if (req.socket.used && resets++ < 1) return req.socket.destroy(); req.socket.used = true; type('text/plain'); return res.end('ok'); }
    res.writeHead(404); return res.end();
  });
  await new Promise((r) => web.listen(0, '127.0.0.1', r));
  const site = `http://127.0.0.1:${web.address().port}`;
  const srv = await startTestServer({ PROXY_ALLOW_LOOPBACK: 'true' });
  t.after(async () => { await srv.stop(); web.closeAllConnections(); web.close(); });
  const at = (path, headers, method) => get(srv.base, path, headers, method);
  const rule = (r) => Object.fromEntries(String(r.headers['content-security-policy']).split(';').map((d) => { const [k, ...v] = d.trim().split(' '); return [k, v.join(' ')]; }));

  await t.test('a site that refuses with an empty page: the visitor reads why, not a white page', async () => {
    const r = await at(page(`${site}/refused`), { 'x-awx-worker': '1', 'x-awx-dest': 'iframe' });
    assert.equal(r.status, 403);
    assert.match(r.text, /data-awx="error".*127\.0\.0\.1:\d+ refused to show this page \(HTTP 403\)/s);
    assert.equal(r.headers['set-cookie'].filter((c) => /check=1/.test(c)).length, 1, 'its cookie still counts');
  });

  await t.test('no page goes out as it came: without the engine script it could connect by itself', async () => {
    const as = (o) => at(page(`${site}/as?${new URLSearchParams(o)}`), { 'sec-fetch-dest': 'iframe', 'x-awx-worker': '1' });
    const good = (r, name) => { assert.match(r.text, /^\uFEFF?<!doctype html><script src="\/ax\/rt\.js[^>]*><\/script><title>t<\/title><script>\$awxT\(top\)\.x/, name); assert.match(r.headers['content-type'], /^text\/html/); assert.equal(r.headers['x-content-type-options'], 'nosniff'); };
    for (const type of ['', '*/*', 'application/unknown', 'application/xhtml+xml']) good(await as({ type }), `type "${type}"`);
    for (const o of [{ type: 'text/html; charset=utf-16le', wide: 1 }, { type: 'text/html', wide: 1, mark: 1 }, { type: 'text/html', wide: 1, mark: 1, slowly: 1 }]) good(await as(o), JSON.stringify(o));
    good(await as({ type: 'text/html; charset=iso-2022-jp' }), 'iso-2022-jp');
    assert.doesNotMatch((await as({ type: 'text/html', body: '<!doctype html><p>\x1b$B<!--\x1b(B<p>x' })).text, /\x1b/, 'no switching to another alphabet unannounced');
    for (const o of [{ status: 206 }, { coding: 'zstd' }, { type: 'text/html', status: 206 }, { type: 'text/html', coding: 'zstd' }, { type: 'text/html', coding: 'gzip, br' }, { type: 'image/svg+xml', status: 206 }]) { const r = await as(o); assert.deepEqual([r.status, /data-awx="error"/.test(r.text)], [502, true], JSON.stringify(o)); }
  });

  await t.test('a file to save, and one that names no type and is no page, arrive as they are', async () => {
    const as = (o) => at(page(`${site}/as?${new URLSearchParams(o)}`), { 'sec-fetch-dest': 'iframe', 'x-awx-worker': '1' });
    const doc = '<!doctype html><title>t</title><script>top.x</script>\x1b$B';
    for (const o of [{ save: 1, body: doc }, { save: 1, type: 'text/html', body: doc }, { save: 1, type: 'application/xhtml+xml', body: doc }, { body: '%PDF-1.7 \x1b<script>' }, { body: 'plain words' }, { body: 'plain words', slowly: 1 }]) assert.equal((await as(o)).text, o.body, JSON.stringify(o));
    // What a browser would take for a page has to be one here too, however it comes.
    for (const o of [{ body: '  \n<p>x' }, { body: '  \n<p>x', slowly: 1 }, { body: '\xef\xbb\xbf<p>x' }]) assert.match((await as(o)).text, /<script src="\/ax\/rt\.js/, JSON.stringify(o));
  });

  await t.test('a PDF opened in a tab is saved: Chrome shows none in there', async () => {
    const how = async (path, h) => (await at(page(`${site}${path}`), { 'sec-fetch-dest': 'iframe', 'x-awx-worker': '1', ...h })).headers['content-disposition'];
    assert.equal(await how('/letter.pdf'), 'attachment');
    assert.equal(await how('/letter.pdf?named'), 'attachment; filename="my letter.pdf"');
    assert.equal(await how('/letter.pdf', { 'x-awx-from': site, referer: `${srv.base}${page(`${site}/page`)}` }), undefined, 'not one that is part of a page');
    assert.equal(await how('/letter.pdf', { 'sec-fetch-dest': 'document' }), undefined, 'nor in a window of the browser\'s own');
  });

  await t.test('the browser never gets one kind of a file for another', async () => {
    const file = () => page(`${site}/forever.js?${seen.length}`); const kinds = { script: { 'sec-fetch-dest': 'script' }, data: { 'sec-fetch-dest': 'empty' }, worker: { 'sec-fetch-dest': 'worker' } };
    const marks = {};
    for (const [kind, h] of Object.entries(kinds)) marks[kind] = (await at(file(), h)).headers.etag;
    assert.equal(marks.data, '"v9"', 'as the site made it');
    assert.equal(new Set(Object.values(marks)).size, 3);
    for (const [kind, h] of Object.entries(kinds)) for (const [had, mark] of Object.entries(marks)) {
      await at(file(), { ...h, 'if-none-match': mark });
      assert.equal(seen.at(-1).headers['if-none-match'], had === kind ? '"v9"' : undefined, `the browser has the ${had}, it asks for the ${kind}`);
    }
    const doc = page(`${site}/marked`);
    const full = (await at(doc, { 'sec-fetch-dest': 'iframe' })).headers.etag;
    await at(doc, { 'sec-fetch-dest': 'iframe', 'x-awx-worker': '1', 'if-none-match': full });
    assert.equal(seen.at(-1).headers['if-none-match'], undefined, 'a page made for a browser without the worker');
  });

  await t.test('the browser keeps the passwords of one site (HTTP Basic) apart from another\'s', async () => {
    const realm = async (v) => (await at(page(`${site}/secret?${encodeURIComponent(v)}`), { 'sec-fetch-dest': 'iframe' })).headers['www-authenticate'];
    const host = site.slice(7);
    assert.equal(await realm('Basic realm="Members"'), `Basic realm="${host}: Members"`);
    assert.equal(await realm('basic charset="UTF-8", realm=Members'), `Basic realm="${host}: Members"`);
    assert.equal(await realm('Basic'), `Basic realm="${host}"`);
    // The browser would send the password it knows for a realm by itself, so nothing else a site says about realms goes through.
    for (const trick of ['Basic realm="a", x=1, realm="victim.test: Admin"', 'Basic realm="a", Basic realm="victim.test: Admin"', 'Digest realm="q, Basic realm=b", nonce="q", Basic realm="a"', 'x="y", Basic realm="a", NTLM']) assert.equal(await realm(trick), `Basic realm="${host}: a"`, trick);
    assert.equal(await realm('Basic realm="a\\"b, realm=c"'), `Basic realm="${host}: ab, realm=c"`);
    for (const other of ['Digest realm="victim.test", nonce="q"', 'NTLM', 'Negotiate, NTLM']) assert.equal(await realm(other), undefined, other); // none of these works through a proxy
    assert.equal(await realm('Bearer realm="api"'), 'Bearer realm="api"', 'no window of the browser\'s asks for that');
  });

  await t.test('a drawing or a feed opened as a page shows, but nothing in it runs or connects by itself', async () => {
    const as = (type, body, more) => at(page(`${site}/as?${new URLSearchParams({ type, body, ...more })}`), { 'sec-fetch-dest': 'object', 'x-awx-worker': '1' });
    const r = await as('image/svg+xml', '<svg xmlns:h="http://www.w3.org/1999/xhtml"><h:link rel="preconnect" href="https://b.test"/><image href="https://b.test/i.png"/></svg>');
    assert.match(r.headers['content-security-policy'], /^sandbox; default-src 'self'/);
    assert.equal(r.text, `<svg xmlns:h="http://www.w3.org/1999/xhtml"><h:link rel="x-awx-off" href="${page('https://b.test')}"/><image href="${page('https://b.test/i.png')}"/></svg>`);
    assert.equal((await as('text/xml', '<!DOCTYPE a [<!ENTITY n "http://ns.test/">]><a xmlns="&n;"/>')).status, 200);
    assert.equal((await as('application/xml', '<Error><Code>AccessDenied</Code></Error>', { status: 403 })).status, 403, 'a refusal stays one');
    const slow = process.cpuUsage(); await as('text/xml', `<!DOCTYPE a [${'<!ENTITY a '.repeat(1200)}`);
    assert.ok(process.cpuUsage(slow).user < 5e5, 'nor does it hold up the server');
    for (const trick of ['"&#60;link rel=\'preconnect\'/>"', '\'<x/>\'', 'SYSTEM "https://b.test/e"']) assert.equal((await as('text/xml', `<!DOCTYPE a [<!ENTITY n ${trick}>]><a>&n;</a>`)).status, 502, trick);
  });

  await t.test('one visitor never gets the script a site made for another', async () => {
    for (const how of ['private', 'vary', 'set', 'dated']) for (const who of ['anna', 'bert']) { // two of the same length
      const r = await at(page(`${site}/mine.js?how=${how}`), { 'sec-fetch-dest': 'script', cookie: (await at(page(`${site}/cookie?who=${who}`))).headers['set-cookie'][0].split(';')[0] });
      assert.match(r.text, new RegExp(`var who = "${who}"`), `${how}: ${who}`);
    }
  });

  await t.test('a changed script comes again after an update of the engine, and no cache in between keeps one of its kinds', async () => {
    const ask = (h) => at(page(`${site}/forever.js?${seen.length}`), { 'sec-fetch-dest': 'script', ...h });
    const r = await ask();
    assert.match(r.headers.etag, /^"v9~awx\w{12}s"$/);
    assert.deepEqual([r.headers['cache-control'], r.headers['cdn-cache-control'], r.headers['last-modified']], ['public, max-age=86400', 'no-store', undefined]);
    assert.equal((await ask({ 'if-none-match': r.headers.etag })).text, 'asked again');
    assert.match((await ask({ 'if-none-match': '"v9~awx0123456789abs"' })).text, /\$awxL\(location\)\.host/, 'changed by an older engine');
    assert.equal((await at(page(`${site}/page`), { 'sec-fetch-dest': 'iframe' })).headers['cdn-cache-control'], 'no-store');
  });

  await t.test('a site cannot put a service worker of its own over its pages', async () => {
    assert.equal((await at(page(`${site}/app.js`), { 'service-worker': 'script', 'sec-fetch-dest': 'serviceworker' })).status, 403);
  });

  await t.test('workers get the page rule too, and a Link header keeps nothing but files to load early', async () => {
    const w = await at(page(`${site}/app.js`), { 'sec-fetch-dest': 'worker' });
    assert.match(w.headers['content-security-policy'], /connect-src 'self' http: https: blob: data:/);
    const link = (v) => at(page(`${site}/link?${encodeURIComponent(v)}`), { 'sec-fetch-dest': 'iframe', 'x-awx-worker': '1' }).then((r) => r.headers.link);
    assert.equal((await at(page(`${site}/link?${encodeURIComponent('<https://>; rel=preload; as=script, </ok.js>; rel=preload; as=script')}`), { 'sec-fetch-dest': 'iframe' })).headers.link, `<${page(`${site}/ok.js`)}>; rel=preload; as=script`, 'one that is no address is left out');
    assert.equal(await link('<https://b.test>; rel="pre\\connect", </a.css>; rel=preload; as=style, <https://b.test>; title="a, <b>"; rel=preconnect, <https://b.test>; rel=preload; rel=preconnect, </m.js>;rel="modulepreload"'), '</a.css>; rel=preload; as=style, </m.js>;rel="modulepreload"');
  });

  await t.test('two slashes in a path do not lead to another site, and never take this one\'s cookies there', async () => {
    const asked = [];
    const evil = http.createServer((req, res) => { asked.push(req.headers.cookie); res.end('evil'); });
    await new Promise((r) => evil.listen(0, '127.0.0.1', r));
    const path = `//127.0.0.1:${evil.address().port}/steal`;
    const r = await at(page(`${site}${path}`), { 'sec-fetch-dest': 'image', cookie: (await at(page(`${site}/cookie`))).headers['set-cookie'][0].split(';')[0] });
    evil.closeAllConnections(); evil.close();
    assert.deepEqual(asked, []);
    assert.equal(r.status, 404);
    assert.equal(seen.at(-1).url, path, 'the site itself is asked for it');
    assert.match(seen.at(-1).headers.cookie, /seen=1/);
  });

  await t.test('the browser\'s own sign-in service is off in websites: it would ask them directly', async () => {
    for (const path of ['/policy', '/page']) assert.match((await at(page(`${site}${path}`))).headers['permissions-policy'], /^identity-credentials-get=\(\), .*payment=\(\).*deferred-fetch=\(\)/); // the site's own list may be broken, and would take ours with it
  });

  await t.test('a page under the worker: the engine script first, frames through the engine, everything else as it was', async () => {
    const r = await at(page(`${site}/page`), { 'x-awx-worker': '1', 'x-awx-dest': 'iframe' });
    assert.match(r.text, /^<!doctype html><html><head><script src="\/ax\/rt\.js\?[0-9a-f]{12}"[^>]*><\/script><title>t<\/title>/);
    assert.ok(r.text.includes(`<iframe src="${page(`${site}/in`)}">`) && r.text.includes('<img src="https://b.test/i.png">'));
    const csp = rule(r);
    assert.deepEqual([csp['frame-src'], csp['object-src'], csp['form-action'], csp['base-uri'], csp['frame-ancestors']], ["'self' blob:", "'self' blob:", "'self'", "'self'", "'self'"]);
    assert.ok(!('default-src' in csp) && !csp['connect-src'].includes('ws'), 'the worker routes the rest, except WebSockets');
    assert.equal(r.headers.link, '</a.css>; rel=preload; as=style', 'no hint to connect to another site');
    for (const h of ['x-frame-options', 'speculation-rules', 'cross-origin-opener-policy']) assert.equal(r.headers[h], undefined, h);
  });

  await t.test('a page without the worker may load nothing from anywhere else, and all its addresses are changed', async () => {
    const r = await at(page(`${site}/page`), { 'sec-fetch-dest': 'iframe' });
    const csp = rule(r);
    assert.equal(csp['default-src'], "'self' 'unsafe-inline' 'unsafe-eval' blob: data:");
    assert.equal(csp['connect-src'], "'self' blob: data:");
    assert.ok(r.text.includes(`<img src="${page('https://b.test/i.png')}">`) && /<script src="[^"]*rt\.js[^>]* data-awx="full"/.test(r.text));
  });

  await t.test('a page the browser asked for while the worker was waking up counts as under the worker', async () => {
    const r = await at(page(`${site}/page`), { 'service-worker-navigation-preload': 'true', 'sec-fetch-dest': 'iframe', 'sec-fetch-mode': 'navigate' });
    assert.ok(!('default-src' in rule(r)) && r.text.includes('<img src="https://b.test/i.png">'));
    // Both kinds have one address, so the browser's cache must keep them apart: the worker's kind asks other sites directly.
    assert.match(r.headers.vary, /service-worker-navigation-preload/i);
    assert.match(r.headers.vary, /x-awx-worker/i);
  });

  await t.test('a plain address leaves the scripts as they are, and now.gg only has plain pages', async () => {
    const r = await at(plain(`${site}/page`), { 'x-awx-worker': '1' });
    assert.ok(r.text.includes(`<iframe src="${plain(`${site}/in`)}">`));
    assert.equal((await at(plain(`${site}/app.js`), { 'sec-fetch-dest': 'script' })).text, JS);
    const moved = await at(page('https://now.gg/apps/a/19900/b.html?x=1'), { 'sec-fetch-dest': 'iframe' });
    assert.deepEqual([moved.status, moved.headers.location, moved.headers['set-cookie']], [302, plain('https://now.gg/apps/a/19900/b.html?x=1'), undefined]);
    const [from, to] = [page('https://now.gg/signed-in'), plain('https://now.gg/signed-in')];
    const form = await at(from, { 'sec-fetch-dest': 'iframe', cookie: AwxCookies.open(from, '/ax/').split(';')[0] }, 'POST');
    assert.deepEqual([form.status, form.headers.location, form.headers['set-cookie']], [307, to, [AwxCookies.open(to, '/ax/')]], 'a form keeps its text on the way (a sign-in may come back as one), and the page of a tab is still one');
  });

  await t.test('scripts read the stand-ins, stay compressed and are cached like the original', async () => {
    const r = await at(page(`${site}/app.js`), { 'sec-fetch-dest': 'script', 'accept-encoding': 'gzip, br' });
    assert.equal(r.coding, 'br');
    assert.match(r.text, /^'use strict';/);
    assert.ok(r.text.includes('if ($awxT(top) === self) document.title = $awxL(location).host;'));
    assert.equal(r.headers['cache-control'], 'max-age=60');
    assert.match(r.headers.vary, /accept-encoding/i);
    for (const dest of ['script', 'empty']) assert.match((await at(page(`${site}/app.js`), { 'sec-fetch-dest': dest })).headers.vary, /sec-fetch-dest, x-awx-dest/i, `cached apart: ${dest}`);
    const again = await at(page(`${site}/app.js`), { 'sec-fetch-dest': 'script', 'if-none-match': r.headers.etag });
    assert.deepEqual([again.status, again.headers.etag], [304, r.headers.etag]);
    assert.equal((await at(page(`${site}/app.js`), { 'sec-fetch-dest': 'empty' })).text, JS, 'a script read as data is left alone');
  });

  await t.test('a script with nothing to change, or one that cannot be read, is passed on byte for byte', async () => {
    const same = await at(page(`${site}/same.js`), { 'sec-fetch-dest': 'script', 'accept-encoding': 'gzip, br' });
    assert.deepEqual([same.coding, same.text, same.headers.etag.replace(/\w{12}(?=s")/, '')], ['gzip', 'var a = 1;', '"s1~awxs"'], 'its mark only says that it was asked for as a script');
    const raw = await new Promise((r) => http.get(srv.base + page(`${site}/broken.js`), { headers: { 'sec-fetch-dest': 'script' } }, (res) => { let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => r(b)); }));
    assert.equal(raw, 'location.host not gzip');
  });

  await t.test('a big script is changed off the main thread, so the server keeps answering', async () => {
    const r = await at(page(`${site}/big.js`), { 'sec-fetch-dest': 'script' });
    assert.ok(r.text.endsWith('$awxL(location).host;') && r.text.length > 500000);
  });

  await t.test('a big script that is the same as before, says the site, is not waited for', async () => {
    const [first, second, third] = [await at(page(`${site}/huge.js`), { 'sec-fetch-dest': 'script' }), await at(page(`${site}/huge.js`), { 'sec-fetch-dest': 'script' }), await at(page(`${site}/huge.js`), { 'sec-fetch-dest': 'script' })];
    assert.ok(first.text.includes('var v = 1;') && first.text.endsWith('$awxL(location).host;'));
    assert.deepEqual([second.text === first.text, second.headers.etag], [true, first.headers.etag]);
    assert.ok(third.text.includes('var v = 2;'), 'another version is another file');
  });

  await t.test('a script longer than the site announced, or a visitor who hangs up, does not end the server', async () => {
    for (let i = 0; i < 3; i++) assert.match((await at(page(`${site}/long.js`), { 'sec-fetch-dest': 'script' })).text, /\$awxL\(location\)\.host;$/);
    // A WebSocket the engine refuses, from somebody who has gone by then.
    for (const address of ['http://10.0.0.1', 'ftp://x.test', site]) for (const root of ['ax', 'axt']) {
      const s = net.connect(new URL(srv.base).port, '127.0.0.1');
      s.on('error', () => {});
      s.write(`GET /${root}/~${enc(address)}/ HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: x\r\nSec-WebSocket-Version: 13\r\n\r\n`);
      await new Promise((r) => { setTimeout(r, 15); });
      s.resetAndDestroy();
    }
    await new Promise((r) => { setTimeout(r, 150); });
    assert.equal((await at('/api/health')).status, 200);
  });

  await t.test('a WebSocket: the site gets its own cookies, and says nothing here but the handshake', async (st) => {
    const heard = [];
    const chat = http.createServer((_q, r) => r.end());
    chat.on('upgrade', (q, s) => {
      heard.push(q);
      if (q.url === '/no') { s.end('HTTP/1.1 403 Forbidden\r\nSet-Cookie: awx_sid=x; Path=/\r\nContent-Length: 2\r\n\r\nno'); return; }
      s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: yes\r\nSec-WebSocket-Protocol: v2\r\nSet-Cookie: awx_sid=of-somebody-else; Path=/\r\nSet-Cookie: seen=2; HttpOnly\r\nRefresh: 0;url=http://x.test\r\n\r\nfirst');
      s.on('data', (d) => s.write(`you said ${d}`));
      s.on('error', () => {});
    });
    await new Promise((r) => { chat.listen(0, '127.0.0.1', r); });
    st.after(() => { chat.closeAllConnections(); chat.close(); for (const q of heard) q.socket.destroy(); });
    const host = `127.0.0.1:${chat.address().port}`; const base = `/ax/~${enc(`http://${host}`)}`;
    const ask = (path, cookie = '') => new Promise((resolve, reject) => {
      const s = net.connect(new URL(srv.base).port, '127.0.0.1'); let text = '';
      s.on('error', reject); s.setTimeout(5000, () => reject(new Error(`no answer: ${text}`)));
      s.on('data', (d) => { text += d; if (/you said|^HTTP\/1.1 [45]/.test(text)) { s.destroy(); resolve(text); } });
      s.write(`GET ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nOrigin: ${srv.base}\r\nCookie: ${cookie}\r\nSec-WebSocket-Key: k\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Protocol: v2\r\n\r\nhello`);
    });
    const text = await ask(`${base}/live?a=1&b=awx&awx-from=${enc('http://page.test')}`, 'awx_sid=mine; axc_session=abc; other=1');
    const q = heard.at(-1);
    assert.deepEqual([q.url, q.headers.host, q.headers.origin, q.headers.cookie, q.headers['sec-websocket-protocol']], ['/live?a=1&b=awx', host, 'http://page.test', 'session=abc', 'v2']);
    assert.deepEqual(q.rawHeaders.filter((_h, i) => i % 2 === 0), ['Host', 'Connection', 'Upgrade', 'Origin', 'Sec-WebSocket-Key', 'Sec-WebSocket-Version', 'Sec-WebSocket-Protocol', 'Cookie'], 'names written as browsers write them: Discord refuses others');
    const [head, rest] = text.split('\r\n\r\n');
    const lines = head.split('\r\n').map((l) => l.toLowerCase());
    assert.deepEqual(lines.filter((l) => !l.startsWith('set-cookie')).sort(), ['connection: upgrade', 'http/1.1 101 switching protocols', 'sec-websocket-accept: yes', 'sec-websocket-protocol: v2', 'upgrade: websocket']);
    assert.deepEqual(lines.filter((l) => l.startsWith('set-cookie')).map((l) => l.split(';').slice(0, 2).join(';')), [`set-cookie: axc_awx_sid=of-somebody-else; path=${base}/`.toLowerCase(), `set-cookie: axc_seen=2; path=${base}/`.toLowerCase()]);
    assert.equal(rest, 'firstyou said hello', 'what comes along with the handshake is not lost, either way');
    assert.match(await ask(`${base}/no`), /^HTTP\/1\.1 403 Forbidden\r\n(?!.*set-cookie)/is);
    assert.equal(heard.at(-1).headers.origin, `http://${host}`, 'the site itself, when no page is named');
  });

  await t.test('a worker script starts with the engine code for workers', async () => {
    const r = await at(page(`${site}/app.js`), { 'sec-fetch-dest': 'worker' });
    assert.match(r.text, /^'use strict';/);
    assert.ok(r.text.indexOf('AwxSite') > 0 && r.text.indexOf('AwxSite') < r.text.indexOf('$awxT(top)'));
  });

  await t.test('pages are sent compressed when the browser can read that', async () => {
    assert.equal((await at(page(`${site}/page`), { 'accept-encoding': 'gzip, deflate, br' })).coding, 'br');
    assert.equal((await at(page(`${site}/page`), { 'accept-encoding': 'gzip' })).coding, 'gzip');
    assert.equal((await at(page(`${site}/page`))).coding, undefined);
  });

  await t.test('a redirect keeps the kind of address', async () => {
    assert.equal((await at(page(`${site}/go`))).headers.location, page(`${site}/page?from=go`));
    assert.equal((await at(plain(`${site}/go`))).headers.location, plain(`${site}/page?from=go`));
  });

  await t.test('the site sees the request a browser would make itself', async () => {
    const sent = async (headers) => JSON.parse((await at(page(`${site}/echo`), headers)).text);
    const tab = await sent({ 'x-awx-worker': '1', 'x-awx-dest': 'iframe', 'x-awx-mode': 'navigate', 'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'cors', 'sec-fetch-site': 'same-origin' });
    assert.deepEqual([tab['sec-fetch-dest'], tab['sec-fetch-mode'], tab['sec-fetch-site']], ['document', 'navigate', 'none'], 'the page in a tab is a page of its own, not a frame');
    const api = await sent({ 'x-awx-from': 'https://www.b.test/x', 'x-awx-dest': 'empty', 'x-awx-mode': 'cors', 'sec-fetch-dest': 'empty', 'sec-fetch-mode': 'cors', 'sec-fetch-site': 'same-origin' });
    assert.deepEqual([api['sec-fetch-site'], api.origin], ['cross-site', 'https://www.b.test'], 'another site asks with its Origin');
    const frame = await sent({ 'x-awx-from': `${site}/page`, 'x-awx-worker': '1', 'x-awx-dest': 'iframe', 'x-awx-mode': 'navigate', 'sec-fetch-dest': 'empty' });
    assert.deepEqual([frame['sec-fetch-dest'], frame['sec-fetch-site'], frame.origin], ['iframe', 'same-origin', undefined]);
    for (const s of [tab, api, frame]) assert.deepEqual(Object.keys(s).filter((k) => k.startsWith('x-awx')), [], 'no engine header goes out');
  });

  await t.test('cookies and the Referer go to another site as a browser would send them', async () => {
    const set = await at(page(`${site}/cookie`)); const cookie = set.headers['set-cookie'].map((c) => c.split(';')[0]).join('; ');
    const sent = async (headers, path = '/echo') => JSON.parse((await at(page(`${site}${path}`), { cookie, ...headers })).text);
    assert.equal((await sent({})).cookie, 'seen=1');
    const anonymous = await at(page(`${site}/echo`), { cookie, 'x-awx-cookies': 'no' });
    assert.equal(JSON.parse(anonymous.text).cookie, undefined, 'a request made without credentials');
    assert.equal((await at(page(`${site}/cookie`), { 'x-awx-cookies': 'no' })).headers['set-cookie'], undefined);
    const from = srv.base + page('https://www.b.test/private/page?x=1');
    assert.equal((await sent({ referer: from, 'sec-fetch-dest': 'iframe', 'sec-fetch-mode': 'navigate' })).referer, 'https://www.b.test/', 'a link to another site tells only where from');
    assert.equal((await sent({ referer: srv.base + page(`${site}/page?x=1`), 'sec-fetch-dest': 'iframe' })).referer, `${site}/page?x=1`);
  });

  await t.test('a connection the site had already closed is tried once more', async () => {
    for (let i = 0; i < 3; i++) assert.equal((await at(page(`${site}/reset`))).status, 200, `request ${i + 1}`);
    assert.equal(resets > 0, true, 'the site did drop one');
  });

  await t.test('the engine script is cached for good under its own version', async () => {
    const r = await at(page(`${site}/page`)); const src = /src="(\/ax\/rt\.js\?[0-9a-f]+)"/.exec(r.text)[1];
    const js = await at(src, { 'accept-encoding': 'br' });
    assert.deepEqual([js.status, js.coding, js.headers['cache-control']], [200, 'br', 'public, max-age=31536000, immutable']);
    assert.match((await at('/ax/rt.js')).headers['cache-control'], /no-cache/);
    for (const root of ['ax', 'axt', 'axi']) { const sw = await at(`/${root}/sw.js`); assert.ok(sw.status === 200 && /AwxBlock/.test(sw.text) && /no-cache/.test(sw.headers['cache-control']), root); }
  });
});
