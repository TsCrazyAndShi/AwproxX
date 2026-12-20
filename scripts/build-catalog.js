#!/usr/bin/env node
'use strict';
/**
 * Builds the Cloud Gaming game list from now.gg's public pages.
 *
 *   npm run build:catalog                 (node scripts/build-catalog.js [--no-images])
 *
 * Sources, all public: now.gg's site-search list (every app: name, icon, page), its front page (trending and featured
 * games with genre and rating), its game-genre pages (which genre each game is listed under, in now.gg's order) and the
 * page of its Roblox app, which the search list leaves out (see ROBLOX).
 * Only games are kept: apps from non-game categories never appear in a game genre. Android games come first, then the HTML5
 * games that now.gg hosts (labelled "Web"). now.gg's Casino category is left out on purpose. So is any game whose play link
 * leads off now.gg: now.gg sends many HTML5 games to its now.us site, which refuses this server, and players reach now.gg
 * only through this server, so those games could not load for anyone. Links now.gg no longer has (404) are left out too.
 *
 * Each game's icon and, where now.gg has one, its cover tile are downloaded once and shrunk to small WebP files in
 * public/img/games (with Chrome or Edge; without one the originals are kept). A cache (scripts/.nowgg-cache.json)
 * remembers what was already made, so running this again only fetches what is new. The list is written to
 * public/js/games/nowgg-data.js. This is metadata for a game list: the games themselves run on now.gg's servers.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const args = process.argv.slice(2);
const IMAGES = !args.includes('--no-images');
const ROOT = path.join(__dirname, '..');
const DATA = path.join(ROOT, 'public', 'js', 'games', 'nowgg-data.js');
const IMG_DIR = path.join(ROOT, 'public', 'img', 'games');
const CACHE = path.join(__dirname, '.nowgg-cache.json');
const UA = 'AWproxX-catalog-builder/3.0 (game list for a self-hosted game hub)';
const GENRES = { action: 'Action', adventure: 'Adventure', arcade: 'Arcade', board: 'Board', card: 'Card', casual: 'Casual', educational: 'Educational', platformer: 'Platformer', puzzle: 'Puzzle', racing: 'Racing', 'role-playing': 'Role Playing', simulation: 'Simulation', sports: 'Sports', strategy: 'Strategy', trivia: 'Trivia', word: 'Word' };
const GENRE_ALIASES = { 'Role Playing': 'Role Playing', Shooter: 'Action', Educational: 'Educational' };
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, as = 'text') {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.8' }, signal: AbortSignal.timeout(30000) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return as === 'bytes' ? Buffer.from(await res.arrayBuffer()) : as === 'json' ? res.json() : res.text();
    } catch (err) {
      if (attempt >= 2) throw new Error(`${url}: ${err.message}`);
      await sleep(1500 * (attempt + 1));
    }
  }
}

const sixAtATime = async (items, fn) => { const out = []; for (let i = 0; i < items.length; i += 6) out.push(...await Promise.all(items.slice(i, i + 6).map(fn))); return out; };
const playLink = (g) => `https://now.gg/play/${g.dev}/${g.id}/${g.slug}`;

/** False when the game's play link is gone or leads off now.gg (see the top). Network trouble keeps the game. */
async function opensOnNowgg(g) {
  try {
    const res = await fetch(playLink(g), { redirect: 'manual', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
    return res.status !== 404 && res.status !== 410 && /(^|\.)now\.gg$/.test(new URL(res.headers.get('location') || '/', 'https://now.gg/').hostname);
  } catch { return true; }
}

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const PAGE = /^\/apps\/([a-z0-9-]+)\/(\d+)\/([a-z0-9._-]+?)\.html$/i;
const isWeb = (pkg) => /\.h5\./i.test(pkg || '');
// now.gg's page for the Roblox app itself (its search box finds it; its old one, /apps/roblox-corporation/5349, sends you to
// the front page). now.gg's search list and genre pages leave it out, so the app is read from this page. Every other now.gg
// Roblox page runs the app inside one game: those are dropped, and Roblox's `was` names them, so old links and saved games
// find Roblox (public/js/games/catalog.js); `was` always keeps the id Roblox had before (Brookhaven's page, until
// 2026-12-19), which every Roblox saved before then carries. Its icon is roblox.com's apple-touch-icon (now.gg shows a
// placeholder). If now.gg drops this page, the build stops; look for Roblox in now.gg's search box then.
const ROBLOX = { id: '19900', page: 'https://now.gg/apps/a/19900/b.html', pkg: 'com.roblox.client', was: ['19905'], icon: 'https://images.rbxcdn.com/905bd722ee0a6ceda3caacde54c0b081.png' };
const NEXT_DATA = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/;

/** The trending, featured and other games on the front page, with genre, rating and developer. */
async function frontPage() {
  const html = await get('https://now.gg/');
  const m = html?.match(NEXT_DATA);
  if (!m) throw new Error('now.gg changed its front page: the game list was not found.');
  const pp = JSON.parse(m[1]).props?.pageProps || {};
  const g = pp.gamesList || {};
  const found = new Map();
  for (const [tag, list] of [['trending', g.topBarApps], ['featured', g.showcaseApps], ['', g.topApps], ['', g.otherApps], ['', g.remainingApps], ['new', pp.newLaunches]]) {
    for (const a of list || []) if (a?.appId && !found.has(String(a.appId))) found.set(String(a.appId), { ...a, tag });
  }
  return found;
}

/** Which genre page lists each game, in now.gg's own order. */
async function genrePages() {
  const genreOf = new Map();
  const order = new Map();
  for (const [slug, name] of Object.entries(GENRES)) {
    let total = Infinity;
    for (let page = 1; (page - 1) * 60 < total && page <= 20; page++) {
      const html = await get(page === 1 ? `https://now.gg/games/${slug}.html` : `https://now.gg/games/${slug}/${page}.html`);
      if (!html) break;
      total = Number(html.match(/item(\d+) container games-list/)?.[1]) || 0;
      const cards = [...html.matchAll(/<a href="(\/apps\/[^"]+)" data-package="([^"]*)" class="games-item/g)];
      if (!cards.length) break;
      for (const [, href] of cards) {
        const id = href.match(PAGE)?.[2];
        if (!id) continue;
        if (!genreOf.has(id)) genreOf.set(id, name);
        if (!order.has(id)) order.set(id, order.size);
      }
      process.stdout.write(`  ${name} page ${page}: ${cards.length} games (${total} listed)\n`);
      await sleep(250);
    }
  }
  return { genreOf, order };
}

/** Shrinks images to WebP in Chrome. Returns null when no browser is available (originals are kept). */
async function makeShrinker() {
  if (!CHROME || !IMAGES) return null;
  let puppeteer;
  try { puppeteer = require('puppeteer-core'); } catch { return null; }
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  return {
    async shrink(bytes, type, width, height) {
      const out = await page.evaluate(async (src, w, h) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight); // cover the box, centred
        const sw = w / scale; const sh = h / scale;
        ctx.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, 0, 0, w, h);
        return c.toDataURL('image/webp', 0.8);
      }, `data:${type};base64,${bytes.toString('base64')}`, width, height);
      return Buffer.from(out.split(',')[1], 'base64');
    },
    close: () => browser.close(),
  };
}

/** Downloads one image and keeps a small copy. Remembers the result per source address. */
async function keepImage(cache, shrinker, src, id, kind, w, h) {
  if (!src) return '';
  const hit = cache[src];
  if (hit !== undefined) {
    if (!hit) return ''; // known to be missing
    if (fs.existsSync(path.join(IMG_DIR, hit))) return `/img/games/${hit}`;
  }
  const raw = await get(src, 'bytes').catch(() => null);
  if (!raw || raw.length < 200) { cache[src] = ''; return ''; }
  const type = /\.jpe?g(\?|$)/i.test(src) ? 'image/jpeg' : /\.webp(\?|$)/i.test(src) ? 'image/webp' : 'image/png';
  let body = raw;
  let ext = type.split('/')[1].replace('jpeg', 'jpg');
  if (shrinker) {
    try { body = await shrinker.shrink(raw, type, w, h); ext = 'webp'; } catch { cache[src] = ''; return ''; }
  }
  const file = `${id}${kind === 'cover' ? 'c' : ''}-${crypto.createHash('sha256').update(body).digest('hex').slice(0, 10)}.${ext}`;
  fs.writeFileSync(path.join(IMG_DIR, file), body);
  cache[src] = file;
  return `/img/games/${file}`;
}

(async () => {
  console.log('Reading now.gg ...');
  const [search, front] = await Promise.all([get('https://now.gg/webapi/search/app', 'json'), frontPage()]);
  const all = new Map();
  for (const a of search?.data || []) {
    const m = String(a.page_path || '').match(PAGE);
    if (m) all.set(m[2], { id: m[2], dev: m[1], slug: m[3], name: clean(a.name || a.title), pkg: a.packageName || '', iconSrc: a.icon || '' });
  }
  for (const [id, a] of front) {
    const page = String(a.appPageUrl || '').replace(/^https:\/\/now\.gg/, '').match(PAGE);
    if (!page) continue;
    const base = all.get(id) || { id, dev: page[1], slug: page[3], pkg: a.packageName || '' };
    all.set(id, { ...base, name: clean(a.appName) || base.name, iconSrc: a.media?.icon || base.iconSrc, tileSrc: /game-tiles\//.test(a.media?.tile || '') ? a.media.tile : '', genre: clean(a.appGenre), rating: Number(a.appRating) || 0, devName: clean(a.appDeveloperInfo?.name), tag: a.tag, android: a.appType === 'Android' });
  }
  const app = JSON.parse((await get(ROBLOX.page))?.match(NEXT_DATA)?.[1] || '{}').props?.pageProps?.appInfo;
  const appPage = String(app?.appPageUrl || '').replace(/^https:\/\/now\.gg/, '').match(PAGE);
  if (appPage?.[2] === ROBLOX.id && app.packageName === ROBLOX.pkg) {
    all.set(ROBLOX.id, { ...all.get(ROBLOX.id), id: ROBLOX.id, dev: appPage[1], slug: appPage[3], pkg: ROBLOX.pkg, genre: clean(app.appGenre), rating: Number(app.appRating) || 0 });
  }
  console.log(`${all.size} apps listed. Reading the game genres ...`);
  const { genreOf, order } = await genrePages();

  let games = [];
  const robloxWas = [];
  const robloxTags = new Set();
  let robloxOrder = Infinity;
  for (const g of all.values()) {
    if (g.pkg === ROBLOX.pkg) {
      robloxTags.add(g.tag);
      robloxOrder = Math.min(robloxOrder, order.get(g.id) ?? Infinity);
      if (g.id !== ROBLOX.id) { robloxWas.push(g.id); continue; }
      Object.assign(g, { name: 'Roblox', devName: '', iconSrc: ROBLOX.icon, roblox: true });
    }
    // A front-page game keeps the genre now.gg gives it there; the rest take the first game-genre page that lists them.
    const genre = (front.has(g.id) && g.genre && g.genre !== 'Other' ? GENRE_ALIASES[g.genre] || g.genre : '') || genreOf.get(g.id) || (g.roblox ? GENRE_ALIASES[g.genre] || g.genre : '');
    if (!genre || g.genre === 'Other' || /casino|slots|poker/i.test(g.genre || '')) continue; // not listed as a game
    const web = g.android === false || isWeb(g.pkg);
    games.push({ ...g, genre, web });
  }
  robloxWas.push(...ROBLOX.was.filter((id) => !robloxWas.includes(id)));
  const roblox = games.find((g) => g.roblox);
  if (roblox) { // Roblox takes its games' place: their best tag, and the first place now.gg's genre pages give any of them
    roblox.tag = ['trending', 'featured'].find((t) => robloxTags.has(t)) || roblox.tag;
    if (robloxOrder < Infinity) order.set(roblox.id, robloxOrder);
  }
  console.log(`${games.length} games. Checking that each one opens on now.gg ...`);
  const opens = await sixAtATime(games, opensOnNowgg);
  const off = games.filter((_, i) => !opens[i]);
  if (off.length > games.length / 2) throw new Error(`${off.length} of ${games.length} games do not open on now.gg (is it down, or changed?). The list was left as it was.`);
  games = games.filter((_, i) => opens[i]);
  // Without it every saved Roblox would stop opening, so the old list is kept instead.
  if (!games.some((g) => g.roblox)) throw new Error(`now.gg's Roblox app page (${ROBLOX.page}) was not usable, so the list would have no Roblox. The list was left as it was: look for Roblox in now.gg's search box and update ROBLOX.`);
  console.log(`${games.length} games (${games.filter((g) => !g.web).length} Android, ${games.filter((g) => g.web).length} web); ${off.length} left out (${off.filter((g) => g.web).length} web).`);
  const rankOf = (g) => (g.tag === 'trending' ? 0 : g.tag === 'featured' ? 1 : 2) * 1e6 + (order.has(g.id) ? order.get(g.id) : 5e5) + (g.web ? 1e5 : 0);
  games.sort((a, b) => rankOf(a) - rankOf(b));

  fs.mkdirSync(IMG_DIR, { recursive: true });
  const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};
  const shrinker = await makeShrinker();
  if (!shrinker && IMAGES) console.warn('No Chrome, Edge or puppeteer-core found: images are kept at full size. Install one and run this again for small images.');
  const out = [];
  let done = 0;
  const work = games.map((g, i) => async () => {
    // A cover tile is tried at now.gg's usual address for it; many newer games have none, and then the icon is used.
    // When the list has no icon, now.gg's usual addresses for one are tried (by package name, then by game number).
    const cdn = 'https://cdn.now.gg/apps-content';
    const first = async (sources, kind, w, h) => { for (const src of sources.filter(Boolean)) { const kept = await keepImage(cache, shrinker, src, g.id, kind, w, h); if (kept) return kept; } return ''; };
    const [icon, cover] = IMAGES ? await Promise.all([
      first([g.iconSrc, g.pkg && `${cdn}/${g.pkg}/icon/${g.slug}.png`, `${cdn}/${g.id}/icon/${g.slug}.png`], 'icon', 128, 128),
      g.roblox ? '' : first([g.tileSrc || (g.pkg && `${cdn}/${g.pkg}/game-tiles/${g.slug}.jpg`), `${cdn}/${g.id}/game-tiles/${g.slug}.jpg`], 'cover', 240, 336),
    ]) : ['', ''];
    const devName = g.devName && !/^[a-z0-9]+(-[a-z0-9]+)+$/i.test(g.devName) && ![norm(g.name), norm(g.slug)].includes(norm(g.devName)) ? g.devName.slice(0, 60) : '';
    out[i] = {
      id: g.id, name: g.name.slice(0, 60), dev: devName, genre: g.genre, rating: g.rating ? Math.round(g.rating * 10) / 10 : 0,
      url: playLink(g), rank: i + 1, ...(g.tag ? { tag: g.tag } : {}), ...(g.web ? { web: true } : {}), ...(g.roblox ? { was: robloxWas } : {}), icon, ...(cover ? { cover } : {}),
    };
    if (++done % 50 === 0) process.stdout.write(`  images: ${done}/${games.length}\n`);
  });
  await sixAtATime(work, (fn) => fn());
  await shrinker?.close();
  fs.writeFileSync(CACHE, JSON.stringify(cache));
  const keep = new Set(out.flatMap((g) => [g.icon, g.cover].filter(Boolean).map((p) => path.basename(p))));
  for (const f of fs.readdirSync(IMG_DIR)) if (/^\d+c?-[0-9a-f]{10}\.(webp|png|jpg)$/.test(f) && !keep.has(f)) fs.unlinkSync(path.join(IMG_DIR, f));
  const builtAt = new Date().toISOString();
  fs.writeFileSync(DATA, `/* Generated by scripts/build-catalog.js from now.gg's public game lists on ${builtAt.slice(0, 10)}. Do not edit by hand:
 * run "npm run build:catalog" to refresh it. Icons and covers are small copies kept in public/img/games. */
export const BUILT_AT = ${JSON.stringify(builtAt)};
export const GAMES = [
${out.map((g) => `  ${JSON.stringify(g)},`).join('\n')}
];
`);
  console.log(`Wrote ${out.length} games (${out.filter((g) => g.cover).length} with a cover) to ${path.relative(ROOT, DATA)} and ${keep.size} images to ${path.relative(ROOT, IMG_DIR)}.`);
})().catch((err) => { console.error(`build-catalog failed: ${err.message}`); process.exit(1); });
