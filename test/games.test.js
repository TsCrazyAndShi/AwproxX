'use strict';
/**
 * Cloud Gaming in a real browser: the now.gg game list, details, favourites, adding a game by its link, and Play opening
 * the game on a screen inside the hub through the proxy, with fullscreen. now.gg itself is never contacted: the proxy
 * server here refuses it (PROXY_BLOCKED_HOSTNAMES), so only AWprox's own behaviour is tested. Needs Chrome; skipped otherwise.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, gotoApp } = require('./helpers');
const { chrome, sleep } = require('./panic-helpers');

const GAME_ID = '6391'; // Retro Bowl in public/js/games/nowgg-data.js
const GAME_URL = 'https://now.gg/play/new-star/6391/retro-bowl';

test('games: now.gg games play on a screen through the proxy', { skip: chrome ? false : 'no Chrome found', timeout: 240000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer({ PROXY_BLOCKED_HOSTNAMES: 'now\\.gg$' });
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const problems = [];
  const outside = [];
  const open = async (hash = '', prefs = null) => {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('request', (r) => { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && u.origin !== srv.base) outside.push(r.url()); });
    if (prefs) await page.evaluateOnNewDocument((p) => localStorage.setItem('awx.prefs.v1', JSON.stringify(p)), prefs);
    await gotoApp(page, srv.base, `/cloud${hash}`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('.hub-nav-item');
    return page;
  };
  const text = (page, sel = 'body') => page.evaluate((s) => document.querySelector(s)?.innerText || '', sel);

  await t.test('the hub lists 500+ now.gg games with small local covers and icons, and nothing from the old store', async () => {
    const page = await open('#/all');
    await page.waitForSelector('.grid-cards .gcard');
    const total = await page.evaluate(() => Number(document.querySelector('.row-head .dim').textContent.match(/\d+/)[0]));
    assert.ok(total >= 500, `${total} games`);
    assert.equal(await page.evaluate(() => document.querySelectorAll('.grid-cards .gcard').length), 60, 'shown 60 at a time');
    const body = await text(page);
    assert.match(body, /now\.gg/);
    assert.doesNotMatch(body, /GeForce|Steam|Downloadable|Mature/i);
    await page.waitForFunction(() => { const i = document.querySelector('.grid-cards .gcard img'); return i && i.complete && i.naturalWidth > 0; });
    const icon = await page.evaluate(() => { const i = document.querySelector('.grid-cards .gcard img'); return { src: new URL(i.src).pathname, lazy: i.loading, decoding: i.decoding, w: i.naturalWidth }; });
    assert.match(icon.src, /^\/img\/games\/\d+c?-[0-9a-f]{10}\.webp$/, 'a cover or icon kept on this server');
    assert.equal(icon.decoding, 'async');
    assert.ok(icon.w <= 256, 'icons are small copies');
    const head = await fetch(srv.base + icon.src);
    assert.match(head.headers.get('cache-control'), /immutable/);
    assert.ok(Number(head.headers.get('content-length')) < 40000, 'an icon is a few KB');
    await page.close();
  });

  await t.test('search, genres and favourites', async () => {
    const page = await open('#/home');
    await page.waitForSelector('.hero');
    const imageLoading = await page.evaluate(() => ({
      eagerRows: document.querySelectorAll('.game-row img[loading="eager"]').length,
      eagerHero: document.querySelectorAll('.hero img[loading="eager"]').length,
    }));
    assert.equal(imageLoading.eagerRows, 0, 'home rows do not eagerly fetch images below the fold');
    assert.ok(imageLoading.eagerHero > 0, 'the featured game image stays eager');
    await page.type('.hub-search-input', 'gacha');
    // The search runs from the first letter on: wait for the whole word, not the results for "g".
    await page.waitForFunction(() => location.hash === '#/search/gacha' && [...document.querySelectorAll('.grid-cards .gcard-title')].every((e) => /gacha/i.test(e.textContent)), { timeout: 10000 });
    const names = await page.evaluate(() => [...document.querySelectorAll('.grid-cards .gcard-title')].map((e) => e.textContent));
    assert.ok(names.length >= 2 && names.every((n) => /gacha/i.test(n)), names.join(', '));
    await page.evaluate(() => { location.hash = '#/genre/Sports'; });
    await page.waitForFunction(() => document.querySelector('.view-title')?.textContent === 'Sports');
    await page.click('.grid-cards .gcard .gcard-fav');
    await page.evaluate(() => { location.hash = '#/favorites'; });
    await page.waitForFunction(() => document.querySelectorAll('.grid-cards .gcard').length === 1);
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('awx.cloud.favorites'))).length, 1);
    await page.close();
  });

  await t.test('Roblox games have a genre of their own, and a search for roblox finds them', async () => {
    const page = await open('#/genre/Roblox');
    await page.waitForFunction(() => document.querySelector('.view-title')?.textContent === 'Roblox' && document.querySelectorAll('.grid-cards .gcard').length > 0, { timeout: 10000 });
    const found = await page.evaluate(async () => {
      const { catalog } = await import('/js/games/catalog.js');
      const names = (list) => list.map((g) => g.name);
      return { genre: names(catalog.query({ genre: 'Roblox' })), search: names(catalog.query({ search: 'roblox' })), listed: [...document.querySelectorAll('.hub-genre')].some((a) => a.firstChild.textContent === 'Roblox') };
    });
    assert.ok(found.genre.length >= 80 && found.genre.includes('Brookhaven') && found.genre.includes('Welcome to Bloxburg'), `${found.genre.length}: ${found.genre.slice(0, 5).join(', ')}`);
    assert.deepEqual(found.search.slice().sort(), found.genre.slice().sort(), 'the same games by search');
    assert.ok(found.listed, 'listed with the genres');
    await page.close();
  });

  await t.test('an installed game is listed under Installed, shows on the AWprox OS desktop and opens straight into play', async () => {
    const hub = await open(`#/game/${GAME_ID}`);
    await hub.waitForSelector('.gd-actions');
    const button = (label) => [...document.querySelectorAll('.gd-actions button')].find((b) => b.textContent.trim() === label);
    await hub.evaluate(`(${button})('Install').click()`);
    await hub.waitForFunction(`Boolean((${button})('Uninstall'))`, { timeout: 5000 });
    assert.deepEqual((await hub.evaluate(() => JSON.parse(localStorage.getItem('awx.cloud.apps')))).map((a) => a.name), ['Retro Bowl']);
    await hub.evaluate(() => { location.hash = '#/installed'; });
    await hub.waitForFunction(() => [...document.querySelectorAll('.hub-content .gcard-title')].map((e) => e.textContent).join() === 'Retro Bowl', { timeout: 5000 });
    await hub.close();
    const page = await browser.newPage();
    page.on('pageerror', (e) => problems.push(`os pageerror: ${e.message}`));
    await page.evaluateOnNewDocument(() => {
      localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'T', avatarColor: 10, mode: 'guest', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: Date.now() }));
      localStorage.setItem('awx.os.welcomed', 'true');
    });
    await gotoApp(page, srv.base, '/os', { waitUntil: 'networkidle2' });
    await page.waitForFunction(() => [...document.querySelectorAll('.dicon')].some((d) => d.textContent === 'Retro Bowl' && d.querySelector('img')), { timeout: 15000, polling: 100 });
    // Start lists it under All apps, and its search finds it.
    const inStart = await page.evaluate(() => {
      const d = window.__os.desktop;
      const row = () => [...document.querySelectorAll('.os-l-row')].some((r) => r.textContent === 'Retro Bowl' && r.querySelector('img'));
      d.openLauncher();
      const listed = row();
      const input = document.querySelector('.os-l-search');
      input.value = 'retro';
      input.dispatchEvent(new Event('input'));
      const found = row();
      d.closeLauncher();
      return { listed, found };
    });
    assert.deepEqual(inStart, { listed: true, found: true });
    await page.evaluate(() => [...document.querySelectorAll('.dicon')].find((d) => d.textContent === 'Retro Bowl').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
    await page.waitForSelector('iframe[title="Cloud Gaming"]', { timeout: 10000 });
    assert.match(await page.$eval('iframe[title="Cloud Gaming"]', (f) => f.getAttribute('src')), new RegExp(`#/play/${GAME_ID}$`));
    await page.close();
  });

  await t.test('details offer Play, Favorite and a browser tab with the Scramjet engine', async () => {
    const page = await open(`#/game/${GAME_ID}`);
    await page.waitForSelector('.gd-actions');
    const actions = await text(page, '.gd-actions');
    assert.match(actions, /Play/);
    assert.match(actions, /Favorite/);
    // The AWprox browser has no address of its own: it opens inside the XDS Global page, with the game in a tab.
    await page.evaluate(() => [...document.querySelectorAll('.gd-actions button')].find((b) => /browser tab/.test(b.textContent)).click());
    await page.waitForFunction((u) => document.documentElement.dataset.view === 'awprox' && window.__awproxBrowser?.tabs.some((x) => x.url === u), { timeout: 20000 }, GAME_URL);
    assert.equal(await page.evaluate(() => location.pathname), '/');
    // The game opened once; the browser stays on the Scramjet engine for it, and a reload does not open the game again.
    const url = new URL(await page.evaluate(() => sessionStorage.getItem('awx.view')), srv.base);
    assert.equal(url.pathname, '/awprox');
    assert.equal(url.searchParams.get('url'), null, 'the one-time address was dropped once used');
    assert.equal(url.searchParams.get('engine'), 'scramjet');
    await page.close();
  });

  await t.test('Play opens the game on a screen through the proxy, with fullscreen', async () => {
    const page = await open('#/home');
    await page.evaluate((id) => { location.hash = `#/play/${id}`; }, GAME_ID);
    await page.waitForSelector('.gs .gs-stage');
    await page.waitForSelector('.gs-frame', { timeout: 30000 });
    // The frame shows the game through Scramjet: a same-origin proxied address that carries the now.gg address.
    await page.waitForFunction(() => { const f = document.querySelector('.gs-frame'); try { return f.contentWindow.location.pathname.startsWith('/~/sj/'); } catch { return false; } }, { timeout: 30000 });
    const framePath = await page.evaluate(() => document.querySelector('.gs-frame').contentWindow.location.pathname);
    assert.ok(decodeURIComponent(framePath).includes(GAME_URL), framePath);
    assert.match(await text(page, '.gs-bar'), /Retro Bowl/);
    // now.gg is unreachable from this test server, and the screen says so instead of claiming the game loaded.
    await page.waitForFunction(() => { const v = document.querySelector('.gs-veil'); return !v.hidden && /could not be reached/.test(v.textContent); }, { timeout: 20000 });
    assert.match(await text(page, '.gs-pill'), /Did not load/);
    assert.match(await text(page, '.gs-veil'), /Try again/);
    assert.match(await text(page, '.gs-hint'), /Play in browser/);
    // Fullscreen: the screen itself goes fullscreen (or fills the window where the browser has no fullscreen).
    await page.click('.gs-actions [aria-label="Fullscreen"]');
    await page.waitForFunction(() => document.querySelector('.gs').classList.contains('gs-fs'));
    const fs = await page.evaluate(() => ({ el: document.fullscreenElement?.className || '', pseudo: document.querySelector('.gs').classList.contains('gs-pseudo-fs') }));
    assert.ok(fs.el.includes('gs-stage') || fs.pseudo, JSON.stringify(fs));
    await page.evaluate(() => document.querySelector('.gs-float [aria-label="Exit fullscreen"]').click());
    await page.waitForFunction(() => !document.querySelector('.gs').classList.contains('gs-fs') && !document.fullscreenElement);
    // Back leaves the screen, stops the game and remembers it as recently played.
    await page.click('.gs-bar [aria-label="Back to games"]');
    await page.waitForFunction(() => !document.querySelector('.gs'));
    assert.equal(await page.evaluate(() => document.querySelectorAll('iframe').length), 0, 'the game frame is gone');
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('awx.cloud.recent')))[0].id, GAME_ID);
    await page.close();
  });

  await t.test('the engine setting can pick Ultraviolet for games', async () => {
    const page = await open(`#/play/${GAME_ID}`, { 'games.proxyEngine': 'ultraviolet' });
    await page.waitForFunction(() => { const f = document.querySelector('.gs-frame'); try { return f.contentWindow.location.pathname.startsWith('/service/'); } catch { return false; } }, { timeout: 30000 });
    await page.close();
  });

  await t.test('any now.gg game can be added by its link, played and removed', async () => {
    const page = await open('#/mine');
    await page.type('.mine-form input[aria-label="now.gg game link"]', 'https://example.com/not-a-game');
    await page.click('.mine-form button[type=submit]');
    await sleep(300);
    assert.equal(await page.evaluate(() => document.querySelectorAll('.grid-cards .gcard').length), 0, 'only now.gg links are accepted');
    await page.evaluate(() => { document.querySelector('.mine-form input[aria-label="now.gg game link"]').value = ''; });
    await page.type('.mine-form input[aria-label="now.gg game link"]', 'now.gg/apps/some-studio/987654/space-race.html');
    await page.click('.mine-form button[type=submit]');
    await page.waitForFunction(() => document.querySelectorAll('.grid-cards .gcard').length === 1);
    assert.match(await text(page, '.grid-cards'), /Space Race/);
    const saved = JSON.parse(await page.evaluate(() => localStorage.getItem('awx.cloud.custom')));
    assert.equal(saved[0].url, 'https://now.gg/play/some-studio/987654/space-race');
    await page.evaluate(() => { location.hash = '#/play/987654'; });
    await page.waitForSelector('.gs .gs-stage');
    await page.click('.gs-bar [aria-label="Close game"]');
    await page.waitForFunction(() => !document.querySelector('.gs'));
    await page.evaluate(() => { location.hash = '#/mine'; });
    await page.waitForSelector('[aria-label="Remove Space Race"]');
    await page.click('[aria-label="Remove Space Race"]');
    await page.waitForFunction(() => !document.querySelector('.grid-cards'));
    await page.close();
  });

  await t.test('an engine from a link applies to that tab only', async () => {
    const page = await browser.newPage();
    await gotoApp(page, srv.base, `/awprox?engine=ultraviolet`, { waitUntil: 'networkidle2' });
    await page.waitForFunction(() => sessionStorage.getItem('awx.engineOverride') === 'ultraviolet', { timeout: 15000 });
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('awx.prefs.v1') || '{}')['browser.engine']);
    assert.notEqual(saved, 'ultraviolet', 'the saved setting is untouched');
    await page.close();
  });

  await t.test('inside AWprox OS the game plays in the Games window, and a browser tab opens a Browser window', async () => {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    page.on('pageerror', (e) => problems.push(`os pageerror: ${e.message}`));
    await page.evaluateOnNewDocument(() => {
      localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'T', avatarColor: 10, mode: 'guest', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: Date.now() }));
      localStorage.setItem('awx.os.welcomed', 'true');
      localStorage.setItem('awx.prefs.v1', JSON.stringify({ 'games.proxyEngine': 'scramjet' })); // an earlier step chose Ultraviolet
    });
    await gotoApp(page, srv.base, '/os', { waitUntil: 'networkidle2' });
    await page.waitForSelector('.os-dock');
    await page.evaluate((id) => window.__os.desktop.launch('store', { game: id }), GAME_ID);
    // Watched from the page: a frame handle taken before the window has loaded the hub can miss it (seen under load).
    await page.waitForFunction(() => { try { return Boolean(document.querySelector('iframe[title="Cloud Gaming"]').contentDocument.querySelector('.gd-actions')); } catch { return false; } }, { polling: 200, timeout: 30000 });
    const handle = await page.$('iframe[title="Cloud Gaming"]');
    assert.match(await page.evaluate((f) => f.getAttribute('allow'), handle), /fullscreen/);
    const frame = await handle.contentFrame();
    await frame.evaluate(() => [...document.querySelectorAll('.gd-actions a')].find((a) => /Play/.test(a.textContent)).click());
    await frame.waitForSelector('.gs .gs-stage');
    await frame.evaluate(() => [...document.querySelectorAll('.gs-actions button')].find((b) => b.getAttribute('aria-label') === 'Open in a browser tab').click());
    await page.waitForFunction(() => window.__os.desktop.wm.byApp('browser').length === 1, { timeout: 8000 });
    const src = await page.evaluate(() => document.querySelector('iframe[title="AWprox browser"]').getAttribute('src'));
    const q = new URL(src, 'http://x').searchParams;
    assert.equal(q.get('url'), GAME_URL);
    assert.equal(q.get('engine'), 'scramjet');
    await page.close();
  });

  assert.deepEqual(problems, []);
  assert.deepEqual(outside.filter((u) => !/^https:\/\/now\.gg\//.test(u)), [], 'the hub itself loads nothing from other sites');
});
