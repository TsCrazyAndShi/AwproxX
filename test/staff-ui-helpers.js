'use strict';
/* Browser helpers for the staff feature tests. */
const { staffServer } = require('./staff-helpers');
const { gotoApp } = require('./helpers');
const { chrome, sleep } = require('./panic-helpers');

const OS_SEED = () => {
  localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'Sam', avatarColor: 10, mode: 'account', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: 1 }));
  localStorage.setItem('awx.os.welcomed', 'true');
  localStorage.removeItem('awx.os.session');
};

async function setup(t) {
  const puppeteer = require('puppeteer-core');
  const s = await staffServer(t);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(() => browser.close());
  /** A page in its own browser profile, signed in as `who` (or nobody). */
  const open = async (who, path, { reduced = false, prefs = null, wait = 'networkidle2' } = {}) => {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }]);
    page.problems = [];
    page.on('pageerror', (e) => page.problems.push(e.message));
    if (who) await page.setCookie(...[...s.people[who].c.jar].map(([name, value]) => ({ name, value, url: s.srv.base })));
    await page.evaluateOnNewDocument(OS_SEED);
    if (prefs) await page.evaluateOnNewDocument((p) => localStorage.setItem('awx.prefs.v1', JSON.stringify(p)), prefs);
    await gotoApp(page, s.srv.base, path, { waitUntil: wait });
    return page;
  };
  /** Waits until this page's live connection is up, so it cannot miss the next event. */
  const onLine = async (page) => {
    for (let i = 0; i < 120; i++) {
      if (await page.evaluate(async () => { const m = await import('/js/core/live.js'); const s = await m.startLive(); return s.connected; })) return;
      await sleep(50);
    }
    throw new Error('the live connection did not open');
  };
  return { ...s, browser, open, onLine };
}

module.exports = { setup, chrome, sleep };
