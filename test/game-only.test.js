'use strict';
/**
 * The game screen shows only the game (public/js/games/player.js): now.gg's header, ads and game lists are hidden and
 * the game's section fills the screen; its dialogs (sign-in) stay. A page that does not look like now.gg's game page is
 * left whole. Uses local pages shaped like now.gg's, through the real proxy. Needs Chrome or Edge.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { startTestServer, gotoApp } = require('./helpers');
const { chrome } = require('./panic-helpers');

const NOWGG = '<!doctype html><title>Fake now.gg</title><style>body{margin:0}</style>'
  + '<header id="top">now.gg header</header><aside id="ads">Ads help keep now.gg Free!</aside>'
  + '<section id="outer"><section id="inner"><div><button id="ng-play-browser-btn">Play in browser</button><video id="js-game-video"></video></div></section><ul id="more"><li>More games</li></ul></section>'
  + '<div role="dialog" id="login">Sign in to now.gg</div>';
// After Play, a web (HTML5) game is a frame where the button was.
const WEB = NOWGG.replace('<button id="ng-play-browser-btn">Play in browser</button><video id="js-game-video"></video>', '<iframe id="htmlFrame" title="game"></iframe>');
const OTHER = '<!doctype html><title>Something else</title><header id="top">A different page</header><p>No game here</p>';

test('the game screen shows only the game', { skip: chrome ? false : 'no Chrome found', timeout: 120000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const site = http.createServer((q, s) => { s.writeHead(200, { 'content-type': 'text/html' }); s.end(q.url === '/other' ? OTHER : q.url === '/web' ? WEB : NOWGG); });
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  const srv = await startTestServer({ PROXY_ALLOW_LOOPBACK: 'true', PROXY_ALLOW_PRIVATE: 'true' });
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); site.close(); });
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 800 });
  await gotoApp(page, srv.base, '/cloud');
  const open = (path) => page.evaluate(async (url) => {
    const { GameScreen } = await import('/js/games/player.js');
    document.querySelector('.gs')?.remove();
    const gs = new GameScreen({ game: { id: 'fake', name: 'Fake', url, genre: 'Test' }, onClose() {} });
    document.body.append(gs.el);
    gs.start();
  }, `http://127.0.0.1:${site.address().port}${path}`);
  const inFrame = () => page.waitForFunction(() => { try { const d = document.querySelector('.gs-frame').contentDocument; return d.getElementById('top') && d.readyState === 'complete'; } catch { return false; } }, { timeout: 30000, polling: 100 });
  const looks = () => page.evaluate(() => {
    const d = document.querySelector('.gs-frame').contentDocument;
    const s = (id) => d.defaultView.getComputedStyle(d.getElementById(id));
    const inner = d.getElementById('inner');
    return { header: s('top').visibility, ads: d.getElementById('ads') ? s('ads').visibility : null, more: d.getElementById('more') ? s('more').visibility : null, game: inner ? s('inner').visibility : null, fixed: inner ? s('inner').position : null, fills: inner ? inner.getBoundingClientRect().width === d.documentElement.clientWidth : null, dialog: d.getElementById('login') ? s('login').visibility : null };
  });

  const settled = () => page.waitForFunction(() => document.querySelector('.gs-frame').contentDocument.defaultView.getComputedStyle(document.querySelector('.gs-frame').contentDocument.getElementById('top')).visibility === 'hidden', { timeout: 10000, polling: 100 }).catch(() => {});
  const GAME_ONLY = { header: 'hidden', ads: 'hidden', more: 'hidden', game: 'visible', fixed: 'fixed', fills: true, dialog: 'visible' };

  await t.test('now.gg: the game section fills the screen, the rest of the page is hidden, dialogs stay', async () => {
    await open('/');
    await inFrame();
    await settled();
    assert.deepEqual(await looks(), GAME_ONLY);
  });

  await t.test('a now.gg web game: after Play, the section with its frame fills the screen the same way', async () => {
    await open('/web');
    await inFrame();
    await settled();
    assert.deepEqual(await looks(), GAME_ONLY);
  });

  await t.test('a page that is not now.gg\'s game page is left whole', async () => {
    await open('/other');
    await inFrame();
    await new Promise((r) => setTimeout(r, 500));
    assert.equal((await looks()).header, 'visible');
  });
});
