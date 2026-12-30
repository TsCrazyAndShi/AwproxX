'use strict';
/* Shared by the tests of AWprox OS: one server, one browser, and pages that start on a finished setup (or not). */
const { startTestServer, gotoApp } = require('./helpers');
const { chrome, sleep, chord } = require('./panic-helpers');

const PROFILE = { deviceName: 'Laptop', displayName: 'Sam', avatarColor: 10, mode: 'guest', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: 1 };

/** Starts both and closes them after the test. `env`: settings of the server. */
async function osServer(t, { env = {}, server = null } = {}) {
  const puppeteer = require('puppeteer-core');
  const srv = server || await startTestServer(env);
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); if (!server) await srv.stop(); });

  /**
   * A page in a browser profile of its own, so nothing is left from another test. `profile`: what differs in the person's profile,
   * null for a first visit. `wait`: what shows that it is there.
   */
  const open = async ({ address = '/os', size = [1280, 800], prefs = {}, profile = {}, cookies, wait = '.os-dock' } = {}) => {
    const page = await (await browser.createBrowserContext()).newPage();
    page.setDefaultTimeout(15000);
    await page.setViewport({ width: size[0], height: size[1], isMobile: size[0] < 700, hasTouch: size[0] < 700 });
    if (cookies) await page.setCookie(...cookies.map(([name, value]) => ({ name, value, url: srv.base })));
    page.problems = [];
    page.on('pageerror', (e) => page.problems.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) page.problems.push(m.text()); });
    await page.evaluateOnNewDocument((person, values) => { // once, in the top page: a reload keeps what the test changed
      if (window.top !== window || sessionStorage.getItem('awx.test.seeded')) return;
      sessionStorage.setItem('awx.test.seeded', '1');
      if (person) { localStorage.setItem('awx.os.profile', JSON.stringify(person)); localStorage.setItem('awx.os.welcomed', 'true'); }
      localStorage.setItem('awx.prefs.v1', JSON.stringify(values));
    }, profile && { ...PROFILE, ...profile }, { 'startup.boot': false, ...prefs });
    await gotoApp(page, srv.base, address, { waitUntil: 'domcontentloaded' });
    if (wait) await page.waitForSelector(wait, { timeout: 25000 });
    /** Opens an app and waits until its window stands still. */
    page.launch = async (app, args = {}, opts = {}) => {
      await page.evaluate((a, b, c) => window.__os.desktop.launch(a, b, c).then(() => {}), app, args, opts);
      await page.waitForFunction((a) => window.__os.desktop.wm.byApp(a).some((w) => w.el.classList.contains('shown')), {}, app);
      await sleep(120);
    };
    /** The middle of an element, and its box. */
    page.box = (sel, i = 0) => page.evaluate((s, n) => { const r = document.querySelectorAll(s)[n].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) }; }, sel, i);
    page.drag = async (from, to, steps = 8) => { await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(to.x, to.y, { steps }); await page.mouse.up(); };
    page.chord = (...keys) => chord(page, keys);
    return page;
  };
  return { srv, browser, open };
}

module.exports = { osServer, chrome, sleep, PROFILE };
