'use strict';
/* Shared helpers for the panic key tests: a Chrome page opener that starts from known storage, and a key-chord presser. */
const fs = require('node:fs');
const { gotoApp } = require('./helpers');

const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const COMBO = ['Alt', 'Shift', 'KeyX'];
const BACKUP = ['Alt', 'Shift', 'KeyC'];

async function chord(page, keys) {
  const mods = keys.slice(0, -1);
  for (const m of mods) await page.keyboard.down(m);
  await page.keyboard.press(keys.at(-1));
  for (const m of [...mods].reverse()) await page.keyboard.up(m);
}

const state = (page) => page.evaluate(() => ({ cover: Boolean(document.getElementById('awx-panic')), inert: Boolean(document.body.inert), title: document.title, icon: document.querySelector('link[rel~="icon"]')?.getAttribute('href') || '' }));
const panic = (over = {}) => ({ 'panic.config': { on: true, combo: 'Alt+Shift+KeyX', action: 'hide', url: '', silence: true, ...over } });

/** Returns open(path, prefs, { seedOs }): a new page whose localStorage is exactly `prefs` (or empty) before the page loads. */
function opener(browser, base) {
  return async (path, prefs, { seedOs = false } = {}) => {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });
    page.problems = [];
    page.on('pageerror', (e) => page.problems.push(e.message));
    await page.evaluateOnNewDocument((p, os) => {
      if (p) localStorage.setItem('awx.prefs.v1', JSON.stringify(p)); else localStorage.removeItem('awx.prefs.v1');
      if (os) { localStorage.setItem('awx.os.profile', JSON.stringify({ deviceName: 'T', displayName: 'Sam', avatarColor: 10, mode: 'guest', setupDone: true, setupStep: 0, setupDraft: {}, pin: null, fails: 0, lockedUntil: 0, createdAt: 1 })); localStorage.setItem('awx.os.welcomed', 'true'); localStorage.removeItem('awx.os.session'); }
    }, prefs || null, seedOs);
    await gotoApp(page, base, path, { waitUntil: 'networkidle2' });
    return page;
  };
}

module.exports = { chrome, sleep, COMBO, BACKUP, chord, state, panic, opener };
