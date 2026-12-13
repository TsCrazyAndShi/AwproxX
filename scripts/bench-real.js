#!/usr/bin/env node
'use strict';
/*
 * Real-website benchmark. Opens public sites through the proxy in Chrome and, for reference, in plain Chrome.
 *   first   first visit in a fresh browser profile
 *   repeat  the same page again in the same tab
 *   newtab  the same page in a brand-new tab of the same browser
 * Usage: node scripts/bench-real.js [--sites url,url] [--engines ultraviolet,scramjet] [--transport epoxy] [--runs 3] [--prefs json] [--json file]
 */
const fs = require('node:fs');
const { startTestServer, gotoApp } = require('../test/helpers');

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; };
const SITES = arg('sites', 'https://en.wikipedia.org/wiki/Web_browser,https://developer.mozilla.org/en-US/docs/Web/JavaScript,https://www.bbc.com/news').split(',');
const ENGINES = arg('engines', 'ultraviolet,scramjet').split(',');
const RUNS = Number(arg('runs', '3'));
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && fs.existsSync(p));
const median = (xs) => { const s = xs.filter((x) => x != null).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const LIMIT = 45000;

async function native(browser, url) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  const go = async (p) => { const t = Date.now(); await p.goto(url, { waitUntil: 'load', timeout: LIMIT }); return Date.now() - t; };
  const first = await go(page);
  const repeat = await go(page);
  const p2 = await ctx.newPage();
  const newtab = await go(p2);
  await ctx.close();
  return { first, repeat, newtab };
}

async function proxied(browser, base, engine, url, prefs) {
  const ctx = await browser.createBrowserContext();
  const open = async () => {
    const page = await ctx.newPage();
    await page.evaluateOnNewDocument((p) => { if (!localStorage.getItem('awx.prefs.v1')) localStorage.setItem('awx.prefs.v1', JSON.stringify(p)); }, prefs);
    await gotoApp(page, base, `/awprox?engine=${engine}`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__awproxBrowser?.ready, { timeout: LIMIT, polling: 50 });
    return page;
  };
  const go = async (page) => {
    // Mark the current document so "finished" can only mean the NEW document has fully loaded.
    await page.evaluate(() => { try { const f = window.__awproxBrowser.active?.iframe; if (f) f.contentWindow.__awxOld = 1; } catch { /* no frame yet */ } });
    const t = Date.now();
    await page.evaluate((u) => window.__awproxBrowser.navigate(u), url);
    await page.waitForFunction(() => { const f = window.__awproxBrowser.active?.iframe; if (!f) return false; try { const w = f.contentWindow; return w.location.href !== 'about:blank' && !w.__awxOld && w.document.readyState === 'complete'; } catch { return false; } }, { timeout: LIMIT, polling: 25 });
    return Date.now() - t;
  };
  const page = await open();
  const first = await go(page);
  const repeat = await go(page);
  const p2 = await open();
  const newtab = await go(p2);
  await ctx.close();
  return { first, repeat, newtab };
}

async function main() {
  if (!CHROME) throw new Error('Chrome or Chromium not found (set CHROME_PATH).');
  const srv = await startTestServer({ PROXY_CONNECTIONS_PER_IP: '200', PROXY_PRECOMPRESS: 'true' });
  await srv.app.ctx.proxy.whenPrecompressed();
  const puppeteer = require('puppeteer-core');
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const prefs = { 'proxy.transport': arg('transport', 'epoxy'), ...JSON.parse(arg('prefs', '{}')) };
  const rows = [];
  for (const site of SITES) {
    for (const mode of ['chrome', ...ENGINES]) {
      const runs = [];
      for (let i = 0; i < RUNS; i++) {
        try { runs.push(mode === 'chrome' ? await native(browser, site) : await proxied(browser, srv.base, mode, site, prefs)); } catch (e) { console.error(`  ${mode} ${site} run ${i + 1}: ${e.message}`); }
      }
      const m = (k) => median(runs.map((r) => r[k]));
      rows.push({ site, mode, runs: runs.length, first: m('first'), repeat: m('repeat'), newtab: m('newtab') });
    }
  }
  await browser.close();
  await srv.stop();
  console.log(`\nreal sites (${RUNS} runs, median ms)  [${arg('label', 'unlabelled')}]`);
  for (const r of rows) console.log(`${new URL(r.site).host.padEnd(26)} ${r.mode.padEnd(12)} first ${String(r.first ?? 'fail').padStart(6)}  repeat ${String(r.repeat ?? 'fail').padStart(6)}  newtab ${String(r.newtab ?? 'fail').padStart(6)}`);
  if (arg('json')) fs.writeFileSync(arg('json'), JSON.stringify({ label: arg('label', ''), at: new Date().toISOString(), rows }, null, 2));
}
main().catch((e) => { console.error(e); process.exit(1); });
