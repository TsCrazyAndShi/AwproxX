'use strict';
/**
 * Movies (free, legal films through the AWprox engine, and free movie sites), the Soundboard (CC0 sound files) and the
 * AWprox OS system sounds (Web Audio tones, Settings > Sound). The Chrome part needs Chrome or Edge.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { startTestServer, gotoApp } = require('./helpers');

const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
const pub = (...p) => path.join(__dirname, '..', 'public', ...p);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('movies list: free, legal films with a still each, and free movie sites with icons', async () => {
  const { FILMS } = await import(pathToFileURL(pub('js', 'os', 'apps', 'films.js')).href);
  const { MOVIE_SITES } = await import(pathToFileURL(pub('js', 'proxy', 'shortcut-sites.js')).href);
  assert.ok(FILMS.length >= 20, `${FILMS.length} films`);
  assert.equal(new Set(FILMS.map((f) => f.id)).size, FILMS.length, 'each film once');
  for (const f of FILMS) {
    assert.match(f.url, /^https:\/\/archive\.org\/download\//, f.id);
    assert.match(f.license, /creativecommons\.org\/(licenses\/by\/|licenses\/publicdomain|publicdomain\/)/, `${f.id}: an open license`);
    assert.ok(['classic', 'open'].includes(f.kind) && f.title && f.year && f.minutes > 5 && f.credit, f.id);
    assert.ok(fs.statSync(pub('img', 'movies', `${f.id}.webp`)).size > 1000, `${f.id}: a still`);
  }
  assert.equal(MOVIE_SITES.length, 4);
  for (const s of MOVIE_SITES) {
    assert.match(s.url, /^https:\/\//, s.id);
    assert.ok(fs.existsSync(pub('img', 'sites', `${s.icon || s.id}.webp`)), `${s.id}: an icon`);
  }
});

test('soundboard: every sound ships with its credit', () => {
  const credits = fs.readFileSync(pub('sounds', 'CREDITS.txt'), 'utf8');
  const app = fs.readFileSync(pub('js', 'os', 'apps', 'soundboard.js'), 'utf8');
  const files = fs.readdirSync(pub('sounds')).filter((f) => f.endsWith('.mp3'));
  assert.equal(files.length, 15);
  for (const f of files) {
    assert.match(credits, new RegExp(`^${f.replace('.', '\\.')} .*https://freesound\\.org/people/`, 'm'), `${f}: credited`);
    assert.ok(app.includes(`['${f.slice(0, -4)}', `), `${f}: on a pad`);
  }
});

test('movies, soundboard and system sounds in AWprox OS', { skip: chrome ? false : 'no Chrome found', timeout: 180000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  // archive.org is refused here, so a film cannot load (the app must say so) and nothing leaves this machine.
  const srv = await startTestServer({ PROXY_BLOCKED_HOSTNAMES: 'archive\\.org$' });
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion', '--autoplay-policy=no-user-gesture-required'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'Sam', avatarColor: 10, mode: 'guest', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: Date.now() }));
    localStorage.setItem('awx.os.welcomed', 'true');
    localStorage.removeItem('awx.os.session');
    // Count the OS's tones, and note every sound or film that starts playing.
    window.__tones = 0;
    const osc = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () { window.__tones++; return osc.call(this); };
    window.__played = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { window.__played.push(this.src); return play.call(this); };
  });
  await gotoApp(page, srv.base, '/os', { waitUntil: 'networkidle2' });
  await page.waitForSelector('.os-dock', { timeout: 20000 });
  await page.mouse.click(640, 300); // browsers allow sound once the person has clicked
  await sleep(2100); // the start-up tune plays alone: other sounds wait 2 s after it
  const tones = () => page.evaluate(() => window.__tones);
  const setPref = (id, value) => page.evaluate(async (k, v) => (await import('/js/core/prefs.js')).prefs.set(k, v), id, value);

  await t.test('opening a window and an error message make a sound, and nothing does with system sounds off', async () => {
    let before = await tones();
    await page.evaluate(() => window.__os.desktop.launch('about'));
    await page.waitForSelector('.about');
    assert.ok((await tones()) > before, 'a tone as the window opened');
    before = await tones();
    await page.evaluate(async () => (await import('/js/core/ui.js')).toast('Something failed', { type: 'err' }));
    assert.ok((await tones()) > before, 'a tone for the error');
    await setPref('sound.effects', false);
    before = await tones();
    await page.evaluate(() => window.__os.desktop.launch('calculator'));
    await sleep(400);
    assert.equal(await tones(), before, 'quiet when turned off');
    await setPref('sound.effects', true);
  });

  await t.test('Movies lists films and sites; a film plays through the engine, and one that cannot load says so', async () => {
    await page.evaluate(() => {
      const d = window.__os.desktop;
      const launch = d.launch.bind(d);
      d.launch = (id, args) => { if (id !== 'browser' && !id.startsWith('site:')) return launch(id, args); window.__opened = args?.url || id; return null; }; // no real site is opened
      d.launch('movies');
    });
    await page.waitForSelector('.movie-card');
    assert.ok((await page.$$eval('.movie-card', (c) => c.length)) >= 20);
    assert.ok(await page.$eval('.movie-card img', (i) => i.decode().then(() => i.naturalWidth > 0)), 'a still shows');
    await page.click('.movie-card');
    const src = await page.$eval('.movie-video', (v) => v.getAttribute('src'));
    assert.match(src, new RegExp(`^/ax/${Buffer.from('https://archive.org').toString('base64url')}/download/`), 'through the engine');
    await page.waitForFunction(() => { const s = document.querySelector('.movie-status'); return s && !s.hidden && /could not be loaded through the proxy/.test(s.textContent); }, { timeout: 15000 });
    await page.click('.movie-bar .btn');
    await page.waitForSelector('.movie-site');
    assert.equal(await page.$$eval('.movie-site', (s) => s.length), 4);
    await page.click('.movie-site');
    assert.equal(await page.evaluate(() => window.__opened), 'site:https://tubitv.com/', 'a movie site opens in a window of its own, not the Browser');
  });

  await t.test('a Soundboard pad plays its sound', async () => {
    await page.evaluate(() => window.__os.desktop.launch('soundboard'));
    await page.waitForSelector('.soundboard-pad');
    await page.click('.soundboard-pad');
    await page.waitForFunction(() => window.__played.some((s) => s.endsWith('/sounds/applause.mp3')), { timeout: 5000 });
  });

  assert.deepEqual(problems, []);
});
