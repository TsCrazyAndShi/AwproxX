'use strict';
/* Release-specific addresses for scripts and styles: pages never mix two releases, and an open page learns about an update. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { io: connect } = require('socket.io-client');
const { startTestServer, client, gotoApp, FRAMED } = require('./helpers');
const { staffServer } = require('./staff-helpers');
const { chrome, sleep } = require('./panic-helpers');
const { hashFiles } = require('../server/assets');

test('asset versions on the server', async (t) => {
  const srv = await startTestServer({ ASSET_VERSIONS: 'true', NODE_ENV: 'production' });
  t.after(() => srv.stop());
  const { version } = srv.app.ctx.assets;
  const c = client(srv.base);
  await t.test('the version is a hash of the scripts and styles', () => {
    assert.match(version, /^[0-9a-f]{12}$/);
    assert.equal(version, hashFiles(srv.app.ctx.config.publicDir));
  });
  await t.test('every page links scripts and styles from this release only', async () => {
    for (const p of ['/', '/home', '/os', '/awprox', '/ai', '/cloud', '/admin', '/updates']) {
      // The OS has no address of its own: it is the view "/" answers with when the landing page opens it in place.
      // Only "/" is visited directly; the apps load inside it, or as OS windows (frames on this site).
      const html = (p === '/os' ? await c.get('/', { headers: { 'x-awx-view': 'os' } }) : await c.get(p, { headers: p === '/' ? {} : FRAMED })).text;
      assert.doesNotMatch(html, /(?:src|href)="\/(?:js|css)\//, `${p} still has a plain address`);
      assert.match(html, new RegExp(`(?:src|href)="/v/${version}/(?:js|css)/`), `${p} links this release`);
    }
  });
  await t.test('this release is kept for good; an old one is served but never stored', async () => {
    const current = await c.get(`/v/${version}/js/core/live.js`);
    assert.equal(current.status, 200);
    assert.match(current.headers.get('cache-control'), /immutable/);
    const old = await c.get('/v/0123456789ab/js/core/live.js');
    assert.equal(old.status, 200);
    assert.equal(old.headers.get('cache-control'), 'no-store');
    assert.equal((await c.get(`/v/${version}/package.json`)).status, 404, 'only scripts and styles');
  });
  await t.test('the live channel tells pages which release the server runs', async () => {
    const s = connect(`${srv.base}/live`, { transports: ['websocket'], extraHeaders: { origin: srv.base } });
    const state = await new Promise((resolve, reject) => { s.once('state', resolve); s.once('connect_error', reject); });
    s.close();
    assert.equal(state.version, version);
  });
});

test('asset versions in a browser', { skip: chrome ? false : 'no Chrome found', timeout: 120000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const { srv, people, make } = await staffServer(t, {}, { ASSET_VERSIONS: 'true' });
  await make('olive', 'owner');
  const { version } = srv.app.ctx.assets;
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'no-preference' }]);
  const problems = [];
  const plain = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin === srv.base && /^\/(?:js|css)\//.test(u.pathname)) plain.push(u.pathname); });
  await gotoApp(page, srv.base, `/home`, { waitUntil: 'networkidle2' });
  // The page's own copy of the live module, from the same release address the page used (Home runs inside the XDS
  // Global page, which loads it from the hints for Home's modules).
  await page.waitForFunction(() => document.documentElement.dataset.view === 'home', { timeout: 15000 });
  const liveUrl = await page.evaluate(() => new URL('../core/live.js', document.querySelector('link[rel="modulepreload"][href$="/js/home/main.js"]').href).href);
  assert.ok(liveUrl.includes(`/v/${version}/js/core/live.js`), liveUrl);
  const online = async () => page.evaluate(async (u) => { const s = await (await import(u)).startLive(); return s.connected; }, liveUrl);
  for (let i = 0; i < 100 && !(await online()); i++) await sleep(50);

  await t.test('every script and style comes from this release, and effects still play', async () => {
    const r = await people.olive.c.post('/api/admin/effects', { type: 'confetti', seconds: 6 });
    assert.equal(r.status, 201);
    await page.waitForFunction(() => Boolean(document.querySelector('.awx-fx-stage canvas')), { timeout: 6000 });
    assert.match(await page.$eval('link[data-awx-fx]', (l) => l.href), new RegExp(`/v/${version}/css/fx\.css$`));
    await people.olive.c.del('/api/admin/effects');
    assert.deepEqual(plain, [], 'no plain /js/ or /css/ address was requested');
  });
  await t.test('a page left open across an update offers to reload', async () => {
    assert.equal(await page.$('.awx-update'), null, 'nothing to offer while the release matches');
    await page.evaluate(async (u) => { const s = await (await import(u)).startLive(); s.listeners('state')[0]({ version: 'a-newer-one', effects: [] }); }, liveUrl);
    await page.waitForSelector('.awx-update', { timeout: 4000 });
    assert.match(await page.$eval('.awx-update', (e) => e.textContent), /was updated/);
  });
  assert.deepEqual(problems, []);
});
