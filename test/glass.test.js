'use strict';
/**
 * Glass transparency (Settings > Appearance): on, app windows and the taskbar are see-through and blurred;
 * off, windows, the taskbar and Start are solid. Needs Chrome or Edge; skipped otherwise.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { startTestServer, gotoApp } = require('./helpers');

const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));

test('glass transparency reaches windows and the taskbar, and off makes them solid', { skip: chrome ? false : 'no Chrome found', timeout: 120000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const srv = await startTestServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  await page.evaluateOnNewDocument(() => {
    localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'Sam', avatarColor: 10, mode: 'guest', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: Date.now() }));
    localStorage.setItem('awx.os.welcomed', 'true');
    localStorage.removeItem('awx.os.session');
  });
  await gotoApp(page, srv.base, '/os', { waitUntil: 'networkidle2' });
  await page.waitForSelector('.os-dock', { timeout: 20000 });
  await page.evaluate(() => window.__os.desktop.launch('notes'));
  await page.waitForSelector('.wm-win.shown', { timeout: 10000 });

  const look = () => page.evaluate(() => {
    // Alpha of a computed color: rgba(r, g, b, a), color(srgb r g b / a), or 1 when it has none.
    const alpha = (c) => Number((c.match(/\/\s*([\d.]+)\s*\)$/) || c.match(/^rgba\(.*,\s*([\d.]+)\)$/) || [0, 1])[1]);
    const blurred = (el) => [getComputedStyle(el).backdropFilter, getComputedStyle(el, '::before').backdropFilter].some((f) => /blur\((?!0px)/.test(f));
    const win = document.querySelector('.wm-win.shown');
    const taskbar = document.querySelector('.os-dock-wrap');
    return {
      glassClassOff: document.documentElement.classList.contains('no-glass'),
      body: alpha(getComputedStyle(win.querySelector('.wm-body')).backgroundColor),
      bar: alpha(getComputedStyle(win.querySelector('.wm-bar')).backgroundColor),
      app: alpha(getComputedStyle(win.querySelector('.notes')).backgroundColor), // the app's own background must not cover the glass
      winBlur: blurred(win),
      taskbar: alpha(getComputedStyle(taskbar).backgroundColor),
      taskbarBlur: blurred(taskbar),
      // Real glass: a lit top edge over the window and the taskbar, and richer colors behind the blur.
      edge: getComputedStyle(win, '::after').display !== 'none' && getComputedStyle(win, '::after').boxShadow.includes('inset'),
      taskbarEdge: getComputedStyle(taskbar).boxShadow.includes('inset'),
      saturated: /saturate/.test(getComputedStyle(taskbar).backdropFilter),
    };
  });

  const on = await look();
  assert.equal(on.glassClassOff, false, 'glass is on by default');
  assert.ok(on.body < 1 && on.bar < 1, `window is see-through with glass on: ${JSON.stringify(on)}`);
  assert.equal(on.app, 0, 'the app steps aside so the glass shows');
  assert.ok(on.winBlur, 'window blurs what is behind it');
  assert.ok(on.taskbar < 1 && on.taskbarBlur, 'taskbar is see-through and blurred');
  assert.deepEqual({ edge: on.edge, taskbarEdge: on.taskbarEdge, saturated: on.saturated }, { edge: true, taskbarEdge: true, saturated: true }, 'glass catches light and deepens colors');

  await page.evaluate(async () => (await import('/js/core/prefs.js')).prefs.set('appearance.glass', false));
  const off = await look();
  assert.equal(off.glassClassOff, true);
  assert.deepEqual({ body: off.body, bar: off.bar, app: off.app, taskbar: off.taskbar }, { body: 1, bar: 1, app: 1, taskbar: 1 }, 'window and taskbar are solid with glass off');
  assert.equal(off.winBlur || off.taskbarBlur, false, 'nothing blurs with glass off');
  assert.equal(off.edge || off.taskbarEdge, false, 'no glass highlights with glass off');
  await page.click('.os-dock-search');
  await page.waitForSelector('.os-l-panel', { timeout: 5000 });
  // Start's own color (--surface-strong) is 95% solid by design; with glass off nothing see-through is mixed in.
  const start = await page.$eval('.os-l-panel', (el) => getComputedStyle(el).backgroundColor);
  const startAlpha = Number((start.match(/\/\s*([\d.]+)\s*\)$/) || start.match(/^rgba\(.*,\s*([\d.]+)\)$/) || [0, 1])[1]);
  assert.ok(startAlpha >= 0.95, `Start is solid with glass off: ${start}`);
});
