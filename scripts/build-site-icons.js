'use strict';
/**
 * Keeps a small copy of each built-in shortcut site's icon in public/img/sites/<id>.webp (the sites are listed in
 * public/js/proxy/shortcut-sites.js, with the Movies app's sites). Run once, and again after changing a list: npm run build:site-icons
 * (or only some: npm run build:site-icons -- tubi plex)
 * The browser then shows them at once and never contacts a site for its icon (the same idea as the game covers,
 * scripts/build-catalog.js). The icons belong to their sites and are only used to link to them. Needs Chrome or Edge.
 */
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const OUT = path.join(__dirname, '..', 'public', 'img', 'sites');
const SIZE = 96;
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && fs.existsSync(p));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
// More places to look, for sites whose own page names only a small icon or turns scripts away.
const EXTRA = {
  google: ['https://www.google.com/images/branding/googleg/1x/googleg_standard_color_128dp.png'],
  spotify: ['https://www.spotify.com/'],
  reddit: ['https://www.redditstatic.com/shreddit/assets/favicon/192x192.png'],
};

const attr = (tag, name) => (new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag) || []).slice(1).find((v) => v !== undefined) || '';
const get = (url, accept) => fetch(url, { headers: { 'user-agent': UA, accept }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
// A big raster first (an apple-touch-icon or one that says it is at least 96 px), then SVG, then the rest.
const score = (c) => (c.size >= 96 ? 1000 + c.size : 0) + (c.rel.includes('apple') ? 500 : 0) + (c.svg ? 300 : 0) + c.size - (c.rel === 'guess' ? 50 : 0);

/** Icon addresses for one site, best first: what its page names, then the usual file names. */
async function candidates(site) {
  const list = [];
  for (const page of [site.url, ...(EXTRA[site.id] || [])]) {
    if (/\.(png|ico|svg|webp)(\?|$)/i.test(page)) { list.push({ href: page, size: 512, rel: 'extra' }); continue; }
    try {
      const html = await (await get(page, 'text/html')).text();
      for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
        const rel = attr(tag, 'rel').toLowerCase();
        if (!rel.includes('icon') || !attr(tag, 'href')) continue;
        const size = Math.max(0, ...attr(tag, 'sizes').split(/\s+/).map((s) => Number(s.split('x')[0]) || 0));
        list.push({ href: new URL(attr(tag, 'href'), page).href, size, rel, svg: /svg/i.test(attr(tag, 'type')) || /\.svg(\?|$)/i.test(attr(tag, 'href')) });
      }
    } catch { /* that page did not answer */ }
    list.push({ href: new URL('/apple-touch-icon.png', page).href, size: 180, rel: 'guess' }, { href: new URL('/favicon.ico', page).href, size: 16, rel: 'guess' });
  }
  return list.sort((a, b) => score(b) - score(a));
}

(async () => {
  if (!CHROME) throw new Error('Chrome or Edge is needed to resize the icons (set CHROME_PATH).');
  const { DEFAULT_SHORTCUTS, MOVIE_SITES } = await import(pathToFileURL(path.join(__dirname, '..', 'public', 'js', 'proxy', 'shortcut-sites.js')).href);
  const puppeteer = require('puppeteer-core');
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  fs.mkdirSync(OUT, { recursive: true });
  let missing = 0;
  const only = process.argv.slice(2); // ids to make, or all
  for (const site of [...DEFAULT_SHORTCUTS, ...MOVIE_SITES].filter((s) => !s.icon && (!only.length || only.includes(s.id)))) {
    const list = await candidates(site);
    let done = '';
    for (const min of [48, 16]) { // a sharp icon if there is one, else whatever there is
      for (const c of list) {
        if (done) break;
        try {
          const r = await get(c.href, 'image/*');
          const type = (r.headers.get('content-type') || '').split(';')[0].trim();
          const bytes = Buffer.from(await r.arrayBuffer());
          if (!r.ok || !/^image\//.test(type) || bytes.length < 100) continue;
          const webp = await page.evaluate(async (src, size, smallest) => {
            const img = new Image();
            img.src = src;
            await img.decode();
            if (!img.naturalWidth || img.naturalWidth < smallest) return null;
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');
            ctx.imageSmoothingQuality = 'high';
            const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight); // fit inside, centred
            const w = img.naturalWidth * scale;
            const h = img.naturalHeight * scale;
            ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
            return canvas.toDataURL('image/webp', 0.9);
          }, `data:${type};base64,${bytes.toString('base64')}`, SIZE, min);
          if (!webp) continue;
          fs.writeFileSync(path.join(OUT, `${site.id}.webp`), Buffer.from(webp.split(',')[1], 'base64'));
          done = `${site.id}.webp from ${c.href}`;
        } catch { /* the next candidate */ }
      }
    }
    if (!done) missing++;
    console.log(done || `${site.id}: no usable icon found (the shortcut shows a letter instead)`);
  }
  await browser.close();
  process.exitCode = missing ? 1 : 0;
})().catch((err) => { console.error(err.message); process.exit(1); });
