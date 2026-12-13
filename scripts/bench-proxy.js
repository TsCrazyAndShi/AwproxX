#!/usr/bin/env node
'use strict';
/*
 * Proxy benchmark. Loads a local test site through the real proxy in Chrome and reports, per engine and transport:
 *   start   cold start to the first proxied page finishing (service worker, engine, transport, 45 requests)
 *   reload  the same page loaded again in the same tab (warm)
 *   rtt     average time for one small proxied request
 *   tab2    a second tab opened in the same browser (does it reuse the first tab's connection?)
 *   mbps    download speed of an 8 MB file through the proxy (megabytes per second)
 * --latency N adds N ms of delay to every response from the test site, like a distant server.
 * Usage: node scripts/bench-proxy.js [--engines ultraviolet,scramjet] [--transports epoxy,libcurl] [--runs 3] [--latency 0] [--json file]
 */
const fs = require('node:fs');
const { startTestServer, gotoApp } = require('../test/helpers');
const { createTarget } = require('./bench/target');

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : def; };
const ENGINES = arg('engines', 'ultraviolet,scramjet').split(',');
const TRANSPORTS = arg('transports', 'epoxy,libcurl').split(',');
const RUNS = Number(arg('runs', '3'));
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function once(browser, base, target, engine, transport, extraPrefs) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  const prefs = { 'proxy.transport': transport, ...extraPrefs };
  await page.evaluateOnNewDocument((p) => localStorage.setItem('awx.prefs.v1', JSON.stringify(p)), prefs);
  const beacon = async (v, since) => { for (let i = 0; i < 600; i++) { const b = target.beacons.find((x) => x.v === String(v)); if (b) return b.at - since; await sleep(50); } throw new Error(`page v=${v} never finished loading`); };
  const t0 = Date.now();
  await gotoApp(page, base, `/awprox?url=${encodeURIComponent(`http://127.0.0.1:${target.port}/?v=1`)}&engine=${engine}`, { waitUntil: 'domcontentloaded' });
  const start = await beacon(1, t0);
  const t1 = Date.now();
  await page.evaluate((u) => window.__awproxBrowser.navigate(u), `http://127.0.0.1:${target.port}/?v=2`);
  const reload = await beacon(2, t1);
  const frame = page.frames().find((f) => f.url().includes('/~/sj/') || f.url().includes('/service/'));
  if (!frame) throw new Error('could not find the proxied frame');
  const rtt = await frame.evaluate(async () => { const t = performance.now(); for (let i = 0; i < 30; i++) await (await fetch(`/ping?i=${i}`)).text(); return (performance.now() - t) / 30; });
  const dl = await frame.evaluate(async () => { const t = performance.now(); const n = (await (await fetch('/big.bin?x=1')).arrayBuffer()).byteLength; return { n, ms: performance.now() - t }; });
  const t2 = Date.now();
  const page2 = await ctx.newPage();
  await page2.evaluateOnNewDocument((p) => localStorage.setItem('awx.prefs.v1', JSON.stringify(p)), prefs);
  await gotoApp(page2, base, `/awprox?url=${encodeURIComponent(`http://127.0.0.1:${target.port}/?v=3`)}&engine=${engine}`, { waitUntil: 'domcontentloaded' });
  const tab2 = await beacon(3, t2);
  await ctx.close();
  return { start, tab2, reload, rtt, mbps: dl.n / 1048576 / (dl.ms / 1000) };
}

async function main() {
  if (!CHROME) throw new Error('Chrome or Edge not found (set CHROME_PATH).');
  const target = await createTarget({ latencyMs: Number(arg('latency', '0')) });
  const srv = await startTestServer({ PROXY_ALLOW_LOOPBACK: 'true', PROXY_ALLOW_PRIVATE: 'true', PROXY_CONNECTIONS_PER_IP: '200', PROXY_PRECOMPRESS: 'true' });
  await srv.app.ctx.proxy.whenPrecompressed();
  const puppeteer = require('puppeteer-core');
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-gpu'] });
  const rows = [];
  for (const engine of ENGINES) {
    for (const transport of TRANSPORTS) {
      const runs = [];
      for (let i = 0; i < RUNS; i++) {
        target.beacons.length = 0;
        try { runs.push(await once(browser, srv.base, target, engine, transport, JSON.parse(arg('prefs', '{}')))); } catch (e) { console.error(`  ${engine}/${transport} run ${i + 1} failed: ${e.message}`); }
      }
      if (!runs.length) { rows.push({ engine, transport, failed: true }); continue; }
      const m = (k) => Math.round(median(runs.map((r) => r[k])) * 10) / 10;
      rows.push({ engine, transport, runs: runs.length, start: m('start'), tab2: m('tab2'), reload: m('reload'), rtt: m('rtt'), mbps: m('mbps') });
    }
  }
  await browser.close(); await srv.stop(); target.close();
  console.log(`\nproxy benchmark (${RUNS} runs, median)  [${arg('label', 'unlabelled')}]`);
  console.log('engine       transport  start ms  tab2 ms  reload ms  rtt ms  MB/s');
  for (const r of rows) console.log(r.failed ? `${r.engine.padEnd(12)} ${r.transport.padEnd(9)}  FAILED` : `${r.engine.padEnd(12)} ${r.transport.padEnd(9)}  ${String(r.start).padStart(8)}  ${String(r.tab2).padStart(7)}  ${String(r.reload).padStart(9)}  ${String(r.rtt).padStart(6)}  ${String(r.mbps).padStart(5)}`);
  if (arg('json')) fs.writeFileSync(arg('json'), JSON.stringify({ label: arg('label', ''), at: new Date().toISOString(), rows }, null, 2));
}
main().catch((e) => { console.error(e); process.exit(1); });
