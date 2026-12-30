'use strict';
/**
 * The AWprox browser's tabs (public/js/proxy/browser.js, tabs.js): dragging, pinning, opening closed ones again (never incognito ones),
 * finding one of many, the keyboard, and what it says about the site on screen. Uses a local website. Needs Chrome or Edge.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { osServer, chrome, sleep } = require('./os-helpers');

test('AWprox browser tabs', { skip: chrome ? false : 'no Chrome found', timeout: 120000 }, async (t) => {
  const site = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<!doctype html><title>Page ${req.url.slice(1)}</title><p>hello`); });
  await new Promise((r) => { site.listen(0, '127.0.0.1', r); });
  t.after(() => site.close());
  const base = `http://127.0.0.1:${site.address().port}`;
  const { open } = await osServer(t, { env: { PROXY_ALLOW_LOOPBACK: 'true', PROXY_ALLOW_PRIVATE: 'true' } });

  const start = async (urls = []) => {
    const page = await open({ address: '/awprox', wait: '.pb-tab' });
    await page.waitForFunction(async () => (await import('/js/proxy/runtime.js')).runtime.status === 'ready' && !document.querySelector('.pb-boot'), { timeout: 30000, polling: 100 });
    for (const u of urls) await visit(page, u);
    return page;
  };
  /** Opens an address in a new tab and waits for its title. */
  const visit = async (page, name, opts = {}) => {
    await page.evaluate((u, o) => window.__awproxBrowser.newTab({ url: u, ...o }), `${base}/${name}`, opts);
    await page.waitForFunction((n) => [...document.querySelectorAll('.pb-tab')].some((e) => e.title === n), {}, `Page ${name}`);
  };
  const tabs = (page) => page.$$eval('.pb-tab', (e) => e.map((x) => x.title));

  await t.test('a tab goes where it is dragged, pinned ones stay in front, and both are kept for the next visit', async () => {
    const page = await start(['one', 'two', 'three']);
    assert.deepEqual(await tabs(page), ['New tab', 'Page one', 'Page two', 'Page three']);
    const [last, second] = [await page.box('.pb-tab', 3), await page.box('.pb-tab', 1)];
    await page.drag(last, { x: second.left + 8, y: second.y });
    assert.deepEqual(await tabs(page), ['New tab', 'Page three', 'Page one', 'Page two']);
    assert.equal(await page.$eval('.pb-tab.active', (e) => e.title), 'Page three');
    const two = await page.box('.pb-tab', 3);
    await page.mouse.click(two.x, two.y, { button: 'right' });
    await page.evaluate(() => [...document.querySelectorAll('.menu [role=menuitem]')].find((b) => b.textContent === 'Pin tab').click());
    assert.deepEqual(await tabs(page), ['Page two', 'New tab', 'Page three', 'Page one']);
    assert.equal((await page.box('.pb-tab.pinned')).width, 38);
    const [three, pin] = [await page.box('.pb-tab', 2), await page.box('.pb-tab', 0)];
    await page.drag(three, { x: pin.left - 5, y: pin.y });
    assert.deepEqual(await tabs(page), ['Page two', 'Page three', 'New tab', 'Page one'], 'not in front of the pinned one');
    // "Close other tabs" leaves the pinned one alone.
    const now = await page.box('.pb-tab', 1);
    await page.mouse.click(now.x, now.y, { button: 'right' });
    await page.evaluate(() => [...document.querySelectorAll('.menu [role=menuitem]')].find((b) => b.textContent === 'Close other tabs').click());
    assert.deepEqual(await tabs(page), ['Page two', 'Page three']);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelectorAll('.pb-tab').length === 2, { timeout: 20000 });
    assert.deepEqual([await tabs(page), await page.$$eval('.pb-tab.pinned', (e) => e.map((x) => x.title))], [['Page two', 'Page three'], ['Page two']]);
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('closed tabs open again where they were, the last one first; incognito ones never', async () => {
    const page = await start(['one', 'two']);
    await visit(page, 'secret', { incognito: true });
    await page.chord('Alt', 'KeyW');
    await page.evaluate(() => { const b = window.__awproxBrowser; b.closeTab(b.tabs[1].id); });
    assert.deepEqual(await tabs(page), ['New tab', 'Page two']);
    await page.chord('Alt', 'Shift', 'KeyT');
    await page.waitForFunction(() => document.querySelectorAll('.pb-tab')[1]?.title === 'Page one' && document.querySelectorAll('.pb-tab').length === 3);
    assert.deepEqual(await tabs(page), ['New tab', 'Page one', 'Page two']);
    await page.chord('Alt', 'Shift', 'KeyT');
    await page.waitForFunction(() => /No closed tab/.test(document.querySelector('.toasts')?.textContent));
    assert.equal((await tabs(page)).length, 3, 'the incognito tab is not offered');
    // With as many tabs as there may be, a closed one stays on the list.
    const left = await page.evaluate(() => { const b = window.__awproxBrowser; b.closeTab(b.tabs[1].id); while (b.newTab({ activate: false })); b.reopen(); return [b.tabs.length, b.closed.length]; });
    assert.deepEqual(left, [30, 1]);
    // Clearing the history forgets them too, also when it is done in another window.
    const other = await page.browserContext().newPage();
    await other.goto(page.url(), { waitUntil: 'domcontentloaded' });
    await other.evaluate(async () => (await import('/js/proxy/library.js')).history.clear());
    await page.waitForFunction(async () => window.__awproxBrowser.closed.length === 0 && !(await import('/js/proxy/library.js')).history.recent(9).length, { polling: 100, timeout: 5000 });
    await other.close();
    await page.close();
  });

  await t.test('the search finds an open tab and one closed lately', async () => {
    const page = await start(['apples', 'pears']);
    await page.evaluate(() => { const b = window.__awproxBrowser; b.closeTab(b.tabs.at(-1).id); b.activate(b.tabs[0].id); });
    await page.chord('Alt', 'Shift', 'KeyA');
    await page.waitForSelector('.pb-tabfind');
    assert.match(await page.$eval('.pb-tabfind', (e) => e.innerText), /Open \(2\)[\s\S]*Page apples[\s\S]*Closed lately[\s\S]*Page pears/);
    await page.keyboard.type('apples'); await page.keyboard.press('Enter');
    assert.deepEqual([await page.$eval('.pb-tab.active', (e) => e.title), await page.$('.pb-tabfind')], ['Page apples', null]);
    await page.click('.pb-find');
    await page.keyboard.type('pears'); await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.pb-tab.active').title === 'Page pears');
    await page.close();
  });

  await t.test('arrow keys go along the tabs, and Delete closes one', async () => {
    const page = await start(['one', 'two']);
    await page.focus('.pb-tab.active');
    await page.keyboard.press('ArrowRight');
    await sleep(200);
    assert.equal(await page.evaluate(() => document.activeElement.title), 'New tab', 'around to the first, and the page does not take the keyboard');
    await page.keyboard.press('End'); await page.keyboard.press('Delete');
    assert.deepEqual(await tabs(page), ['New tab', 'Page one']);
    await page.close();
  });

  await t.test('the address bar\'s lock says how the site is reached', async () => {
    const page = await start(['one']);
    await page.click('.pb-omni-icon');
    await page.waitForSelector('.pb-site');
    const text = await page.$eval('.pb-site', (e) => e.innerText);
    assert.match(text, /127\.0\.0\.1[\s\S]*Not encrypted[\s\S]*Through AWprox[\s\S]*server's address, not yours[\s\S]*Only https connections can have it/);
    await page.keyboard.press('Escape');
    assert.equal(await page.$('.pb-site'), null);
    await sleep(50);
    assert.deepEqual(page.problems, []);
    await page.close();
  });
});
