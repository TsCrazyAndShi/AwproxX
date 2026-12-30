'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { once } = require('node:events');
const { WebSocket, WebSocketServer } = require('ws');
const { startTestServer, client, FRAMED } = require('./helpers');

test('app: public routes, pages and the admin guard stay in their lanes', async (t) => {
  const srv = await startTestServer({ ALLOW_GUESTS: 'true' });
  t.after(() => srv.stop());
  const c = client(srv.base);

  await t.test('public API routes work for anonymous visitors', async () => {
    const health = await c.get('/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    assert.doesNotMatch(health.text, /awprox/i, 'the cover site does not name the app to anyone who asks');
    const info = await c.get('/api/proxy/info');
    assert.equal(info.status, 200, 'proxy info must not be behind the admin guard');
    assert.ok(info.json);
  });

  await t.test('any domain pointed at the server works as itself: no redirect to one name, and its own origin is trusted', async () => {
    const as = (host, path, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
      const r = http.request({ host: '127.0.0.1', port: srv.port, path, method, headers: { host, ...headers } }, (res) => { let t = ''; res.on('data', (d) => { t += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text: t })); });
      r.on('error', reject);
      r.end(body);
    });
    for (const host of ['mirror-one.example', 'anything.mirror-two.example:8443']) {
      const home = await as(host, '/');
      assert.equal(home.status, 200, host);
      assert.match(home.text, /data-view="xds"/);
      assert.equal((await as(host, '/?p=os', { headers: { 'x-awx-view': 'os' } })).status, 200, `${host}: the OS opens in place`);
    }
    const guest = await client(srv.base).post('/api/auth/guest', {});
    const cookie = guest.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const out = await as('mirror-one.example', '/api/auth/logout', { method: 'POST', headers: { cookie, origin: 'http://mirror-one.example', 'content-type': 'application/json' }, body: '{}' });
    assert.equal(out.status, 200, 'a signed-in request from that domain is not taken for a cross-site one');
  });

  await t.test('admin routes are guarded', async () => {
    assert.equal((await c.get('/api/admin/overview')).status, 403);
    assert.equal((await c.get('/api/admin/users')).status, 403);
  });

  await t.test('unknown API paths return JSON 404', async () => {
    const r = await c.get('/api/does-not-exist');
    assert.equal(r.status, 404);
    assert.equal(r.json?.error, 'not_found');
  });

  const APPS = ['/home', '/home/', '/awprox', '/awprox/', '/awprox?url=example.com', '/cloud', '/ai', '/updates', '/admin/'];

  await t.test('the page template cannot be fetched under any spelling', async () => {
    const raw = (p) => new Promise((ok, fail) => { const u = new URL(srv.base); require('node:http').get({ host: u.hostname, port: u.port, path: p }, (r) => { r.resume(); ok([r.statusCode, r.headers.location]); }).on('error', fail); });
    for (const p of ['/index.html', '/%69ndex.html', '/index%2ehtml', '/INDEX.HTML', '/./index.html', '/js/../index.html', '/index.html/', '/index.html.']) {
      assert.deepEqual(await raw(p), [301, '/'], p);
    }
  });

  await t.test('only XDS Global can be visited: every app address says the page does not exist', async () => {
    const xds = await c.get('/');
    assert.equal(xds.status, 200);
    assert.match(xds.text, /data-view="xds"/);
    assert.doesNotMatch(xds.text, /awprox|proxy|data-awx/i, 'the landing page gives nothing away, even in its source');
    assert.equal(xds.headers.get('cache-control'), 'no-cache');
    for (const p of [...APPS, '/games', '/games/']) {
      const r = await c.get(p, { headers: { 'sec-fetch-dest': 'document', 'sec-fetch-site': 'none', 'sec-fetch-mode': 'navigate' } });
      assert.equal(r.status, 404, `${p} typed into the address bar`);
      assert.match(r.text, /That page does not exist/, p);
      assert.equal((await c.get(p)).status, 404, `${p} with no browser headers at all`);
    }
    // A link from another site to an app, or a frame on another site, gets nowhere either.
    assert.equal((await c.get('/awprox', { headers: { 'sec-fetch-dest': 'document', 'sec-fetch-site': 'cross-site' } })).status, 404);
    assert.equal((await c.get('/awprox', { headers: { 'sec-fetch-dest': 'iframe', 'sec-fetch-site': 'cross-site' } })).status, 404);
  });

  await t.test('the apps load as windows inside AWprox OS (frames on this site) and when opened inside XDS Global', async () => {
    for (const p of APPS) {
      const r = await c.get(p, { headers: FRAMED });
      assert.equal(r.status, 200, `${p} in an OS window`);
      assert.match(r.headers.get('content-type') || '', /text\/html/);
      assert.match(r.headers.get('vary') || '', /sec-fetch-dest.*referer/i, 'caches keep the two apart');
      assert.equal(r.headers.get('cache-control'), 'private, no-cache', 'for this browser only');
    }
    for (const id of ['awprox', 'cloud', 'home', 'ai', 'updates', 'admin', 'os']) {
      const r = await c.get(`/?p=${id}`, { headers: { 'x-awx-view': id } });
      assert.equal(r.status, 200, id);
      assert.match(r.text, new RegExp(`data-view="${id}"`));
      assert.equal(r.headers.get('cache-control'), 'private, no-store', 'an app opened in place is never kept by any cache');
    }
    assert.match((await c.get('/?p=os')).text, /data-view="xds"/, 'the query alone opens nothing');
    const remote = await c.get('/remote?url=https://browser.test/', { headers: FRAMED });
    const [, allowed] = /FRAME_ALLOW = '([^']+)'/.exec(fs.readFileSync(path.join(__dirname, '../public/js/proxy/runtime.js'), 'utf8'));
    assert.equal(/ allow="([^"]*)"/.exec(remote.text)?.[1], allowed, 'the remote browser may use what a website in a tab may: films with a lock, for one');
    // Browsers too old to send Sec-Fetch-* (Safari before 16.4): a frame on this site still sends this site as Referer.
    assert.equal((await c.get('/ai', { headers: { referer: `${srv.base}/` } })).status, 200);
    assert.equal((await c.get('/ai', { headers: { referer: 'https://elsewhere.example/' } })).status, 404);
  });

  await t.test('anything after an address is a page that does not exist', async () => {
    for (const p of ['/home/abc', '/awprox/x', '/awprox/x/y?url=a', '/cloud/library', '/ai/chat', '/updates/1', '/admin/users', '/os/anything', '/games/x', '/index.html/x', '/__', '/home/__']) {
      const r = await c.get(p);
      assert.equal(r.status, 404, p);
      assert.match(r.text, /That page does not exist/, p);
    }
  });

  await t.test('the page that does not exist looks like XDS Global and gives nothing away', async () => {
    const r = await c.get('/home/zzqqmarker');
    assert.equal(r.status, 404);
    assert.match(r.text, /<title>Page not found \| XDS Global<\/title>/);
    for (const part of ['href="/css/xds-base.css"', 'href="/css/xds-pages.css"', 'class="site-header"', 'class="site-footer"', 'XDS <b>Global</b>', 'src="/xds-logo.svg"', 'href="/#/grades"']) assert.ok(r.text.includes(part), part);
    assert.doesNotMatch(r.text, /awprox|proxy|\/os\b|\/cloud|\/home\b/i, 'no sign of AWprox');
    assert.ok(!r.text.includes('zzqqmarker'), 'the mistyped address is not echoed');
    assert.equal((await c.post('/home/zzqqmarker', {})).text, 'Not found', 'other methods get a plain answer');
  });

  await t.test('the OS has no address: /os leads to the landing page, where the entry phrase opens it', async () => {
    for (const p of ['/os', '/os/', '/os?safe=1']) {
      const r = await c.get(p);
      assert.equal(r.status, 302, p);
      assert.equal(r.headers.get('location'), '/', p);
    }
    const os = await c.get('/', { headers: { 'x-awx-view': 'os' } });
    assert.equal(os.status, 200);
    assert.match(os.text, /data-view="os"/, 'served only when the landing page asks for it in place');
    assert.match((await c.get('/')).text, /data-view="xds"/);
    assert.match(os.headers.get('vary') || '', /x-awx-view/i, 'caches keep the two apart');
    assert.equal((await c.get('/', { headers: { 'x-awx-view': 'nope' } })).status, 404);
  });
});

test('app: no cloud gaming server', async (t) => {
  const srv = await startTestServer();
  t.after(() => srv.stop());
  const c = client(srv.base);
  assert.equal((await c.get('/api/cloud/status')).status, 404);
  assert.equal((await c.get('/api/admin/cloud')).status, 403, 'unknown admin paths stay behind the admin guard');
});

test('app: a restart does not wait until films and WebSockets of websites are over', { timeout: 20_000 }, async (t) => {
  const site = http.createServer((_req, res) => { res.writeHead(200, { 'content-type': 'video/mp4' }); res.write('x'); }); // and never the end
  new WebSocketServer({ server: site });
  await once(site.listen(0, '127.0.0.1'), 'listening');
  t.after(() => { site.closeAllConnections(); site.close(); });
  const srv = await startTestServer({ PROXY_ALLOW_LOOPBACK: 'true' });
  const at = `${srv.base}/ax/${Buffer.from(`http://127.0.0.1:${site.address().port}`).toString('base64url')}/`;
  assert.equal((await fetch(at)).status, 200);
  const ws = new WebSocket(at.replace('http', 'ws'));
  await once(ws, 'open');
  const [from, closed] = [Date.now(), once(ws, 'close')];
  await srv.stop();
  assert.ok(Date.now() - from < 5000, `it took ${Date.now() - from} ms; cloud-server.js gives up after 10 seconds and skips the rest`);
  await closed;
});
