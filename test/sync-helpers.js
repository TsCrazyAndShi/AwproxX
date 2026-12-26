'use strict';
/* Helpers for the account sync tests: one server, one account, several isolated "devices" (separate browser profiles). */
const { startTestServer, client, gotoApp } = require('./helpers');
const { chrome, sleep } = require('./panic-helpers');
const { listing } = require('./room-helpers');

const PASSWORD = 'Sturdy-Pass-Phrase-42';
const OS_PROFILE = { deviceName: 'T', displayName: 'Sam', avatarColor: 10, mode: 'account', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: 1 };

async function setup(t) {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const account = async (username) => {
    const c = client(srv.base);
    const r = await c.post('/api/auth/signup', { username, password: PASSWORD });
    return { c, id: r.json.user.id };
  };
  /** A new device: its own storage, signed in as `who` (or signed out). */
  const device = async (who, { seed = {} } = {}) => {
    const ctx = await browser.createBrowserContext();
    const open = async (path, { os = false } = {}) => {
      const page = await ctx.newPage();
      await page.setViewport({ width: 1280, height: 800 });
      page.problems = [];
      page.on('pageerror', (e) => page.problems.push(e.message));
      if (who) await page.setCookie(...[...who.c.jar].map(([name, value]) => ({ name, value, url: srv.base })));
      await page.evaluateOnNewDocument((s, withOs, profile) => {
        for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, JSON.stringify(v));
        if (withOs) { localStorage.setItem('awx.os.profile', JSON.stringify(profile)); localStorage.setItem('awx.os.welcomed', 'true'); }
      }, seed, os, OS_PROFILE);
      await gotoApp(page, srv.base, path, { waitUntil: 'networkidle2' });
      if (os) await page.waitForSelector('.os-dock', { timeout: 20000 });
      return page;
    };
    return { ctx, open };
  };
  return { srv, browser, account, device };
}

/** Runs sync on this page until `check` (run in the page) is true, or fails after a while. */
async function syncUntil(page, check, arg, { tries = 12 } = {}) {
  for (let i = 0; i < tries; i++) {
    await page.evaluate(async () => { const { sync } = await import('/js/core/sync.js'); await sync.syncNow(); });
    if (await page.evaluate(check, arg)) return true;
    await sleep(500);
  }
  throw new Error(`sync did not reach the expected state: ${check}`);
}

/** Syncs this page once, after what is already under way. Returns the error shown for notes in Settings, '' for none. */
const syncOnce = (page) => page.evaluate(async () => {
  const { sync } = await import('/js/core/sync.js');
  for (let i = 0; i < 400 && (!sync.active || sync.busy); i++) await new Promise((r) => setTimeout(r, 50));
  await sync.syncNow();
  return sync.snapshot().find((i) => i.key === 'notes').error;
});

const writeNote = (page, name, text) => page.evaluate(async (n, x) => { const { vfs } = await import('/js/os/vfs.js'); await vfs.writeFile(vfs.dir('Notes').id, n, x, 'text/markdown'); }, name, text);
const removeNote = (page, name) => page.evaluate(async (n) => { const { vfs } = await import('/js/os/vfs.js'); await vfs.remove(vfs.byName(vfs.dir('Notes').id, n).id); }, name);
/** What this page shows in the Notes folder: 'Trip.md: pack bags'. */
const notesOn = async (page) => (await page.evaluate(listing)).filter((l) => l.startsWith('Notes/')).map((l) => l.slice(6));
/** The account's copy: its notes, and how many deleted ones it remembers. */
const onAccount = async (who) => { const { value } = (await who.c.get('/api/sync/notes')).json; return [Object.values(value.notes).map((n) => `${n.name}: ${n.text}`).sort(), Object.keys(value.deleted).length]; };

module.exports = { setup, syncUntil, syncOnce, writeNote, removeNote, notesOn, onAccount, sleep, chrome, PASSWORD };
