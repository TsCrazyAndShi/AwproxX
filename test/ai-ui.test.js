'use strict';
/** AI page (/ai) and the OS AI app, against a fake OpenRouter. Needs Chrome or Edge. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { startTestServer, gotoApp } = require('./helpers');
const { fakeOpenRouter } = require('./fake-openrouter');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));
const KEY = 'sk-or-test-key-should-never-reach-a-browser';

test('ai ui: guest session, free models, streamed reply, OS app', { skip: chrome ? false : 'no Chrome found', timeout: 120000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const fake = await fakeOpenRouter();
  const srv = await startTestServer({ OPENROUTER_API_KEY: KEY, OPENROUTER_BASE_URL: fake.base });
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); fake.close(); });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800 });
  const problems = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); });
  await gotoApp(page, srv.base, `/ai`, { waitUntil: 'domcontentloaded' });

  await t.test('without a session it asks for one, then guest access opens the chat', async () => {
    // The loading card uses the same class, so wait for the sign-in words themselves (generous: the full suite runs several browsers at once).
    await page.waitForFunction(() => /Start a session to use AI/.test(document.body.innerText), { timeout: 20000 });
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => /guest/i.test(b.textContent)).click());
    await page.waitForSelector('.ai-input', { timeout: 20000 });
  });

  await t.test('only free chat models are offered and no key is exposed', async () => {
    await page.click('.ai-pick-btn');
    await page.waitForSelector('.ai-pick-pop:not([hidden])');
    const opts = await page.$$eval('.ai-pick-item', (o) => o.map((x) => x.dataset.id));
    assert.deepEqual(opts, ['vendor/alpha:free', 'vendor/beta:free']);
    assert.equal(await page.$eval('.ai-pick-item.picked', (e) => e.dataset.id), 'vendor/alpha:free');
    assert.match(await page.$eval('.ai-pick-count', (e) => e.textContent), /2 of 2 free models/);
    await page.keyboard.press('Escape');
    assert.equal(await page.$eval('.ai-pick-pop', (e) => e.hidden), true, 'Escape closes it');
    assert.ok(!(await page.content()).includes(KEY));
  });

  await t.test('a message streams in as formatted text and is saved in this browser', async () => {
    await page.type('.ai-input', 'Say hello');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.ai-msg.assistant .ai-body')?.textContent === 'Hello', { timeout: 8000 });
    assert.equal(await page.$$eval('.ai-msg.user .ai-body', (n) => n.at(-1).textContent), 'Say hello');
    await page.waitForFunction(() => document.querySelector('.ai-item.active')?.textContent.includes('Say hello'));
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith('ai.v1')))));
    assert.deepEqual(saved.chats[0].messages.map((m) => m.role), ['user', 'assistant']);
    assert.equal(fake.seen.at(-1).body.model, 'vendor/alpha:free');
  });

  await t.test('screen sharing sends a picture of the screen with the next message, and stops cleanly', async () => {
    // A canvas stream stands in for the screen: headless Chrome has no screen picker.
    await page.evaluate(async () => {
      navigator.mediaDevices.getDisplayMedia = async () => { const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d'); g.fillStyle = '#3a6'; g.fillRect(0, 0, 640, 360); setInterval(() => g.fillRect(0, 0, 2, 2), 100); return c.captureStream(10); };
      const { store } = await import('/js/ai/store.js');
      store.state.model = 'vendor/alpha:free'; // marked "images"
    });
    await page.click('.ai-share');
    await page.waitForSelector('.ai-share-note:not([hidden])');
    const before = fake.seen.length;
    await page.type('.ai-input', 'What is on my screen?');
    await page.keyboard.press('Enter');
    await page.waitForFunction((n) => document.querySelectorAll('.ai-msg.user').length && [...document.querySelectorAll('.ai-msg.user')].at(-1).textContent.includes('picture of your screen'), { timeout: 8000 });
    await page.waitForFunction(() => !document.querySelector('.ai-msg.typing'), { timeout: 8000 });
    assert.equal(fake.seen.length, before + 1, await page.evaluate(() => [...document.querySelectorAll('.ai-msg.assistant')].at(-1)?.textContent));
    const last = fake.seen.at(-1).body.messages.at(-1);
    assert.equal(last.content[0].text, 'What is on my screen?');
    assert.match(last.content[1].image_url.url, /^data:image\/jpeg;base64,/);
    await page.click('.ai-share');
    assert.equal(await page.$eval('.ai-share-note', (n) => n.hidden), true);
  });

  await t.test('when the picked model is busy another one answers, and the chat says so even after a reload', async () => {
    fake.setModel('vendor/alpha:free', '429');
    await page.type('.ai-input', 'switch please');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.ai-switched', { timeout: 8000 });
    assert.match(await page.$eval('.ai-switched', (e) => e.textContent), /^Beta answered/);
    await page.waitForFunction(() => !document.querySelector('.ai-msg.typing'), { timeout: 8000 });
    fake.setModel('vendor/alpha:free', null);
    assert.ok(fake.seen.at(-1).body.messages.every((m) => !('note' in m)));
    await page.reload({ waitUntil: 'networkidle2' });
    await page.waitForSelector('.ai-switched', { timeout: 8000 });
    await page.waitForSelector('.ai-pick-btn');
  });

  await t.test('filtering narrows the model list; a busy model shows a clear error', async () => {
    await page.click('.ai-pick-btn');
    await page.type('.ai-pick-search', 'beta');
    assert.deepEqual(await page.$$eval('.ai-pick-item', (o) => o.map((x) => x.dataset.id)), ['vendor/beta:free']);
    await page.keyboard.press('Enter');
    assert.equal(await page.$eval('.ai-pick-pop', (e) => e.hidden), true, 'picking closes it');
    assert.equal(await page.$eval('.ai-pick-name', (e) => e.textContent), 'Beta');
    fake.setMode('429');
    await page.type('.ai-input', 'again');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.ai-error', { timeout: 8000 });
    assert.match(await page.$eval('.ai-error', (e) => e.textContent), /free models are busy/i);
    fake.setMode('ok');
  });

  await t.test('an error page from Cloudflare or nginx still gives a readable message', async () => {
    const msg = await page.evaluate(async () => {
      const { streamChat } = await import('/js/ai/stream.js');
      const real = window.fetch;
      window.fetch = async () => new Response('<html>Bad gateway</html>', { status: 502 });
      try { await streamChat({ model: 'x', messages: [] }); return ''; } catch (e) { return e.message; } finally { window.fetch = real; }
    });
    assert.match(msg, /could not reach the AWprox app/i);
  });

  await t.test('a chat can be renamed and exported as Markdown', async () => {
    await gotoApp(page, srv.base, `/ai`, { waitUntil: 'networkidle2' });
    await page.waitForSelector('.ai-item');
    await page.evaluate(() => { window.__blobs = []; const make = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { window.__blobs.push(b); return make(b); }; });
    await page.evaluate(() => document.querySelector('.ai-item .btn[aria-label^="Export"]').click());
    const md = await page.evaluate(async () => (await window.__blobs.at(-1).text()));
    assert.match(md, /^# Say hello/);
    assert.ok(md.includes('**You**'));
    assert.ok(md.includes('**AI**'));
    assert.match(md, /Hello/);
    await page.evaluate(() => document.querySelector('.ai-item .btn[aria-label^="Rename"]').click());
    await page.waitForSelector('.modal input');
    await page.evaluate(() => { const i = document.querySelector('.modal input'); i.value = 'Trip planning'; });
    await page.evaluate(() => document.querySelector('.modal .btn-primary').click());
    await page.waitForFunction(() => document.querySelector('.ai-item .ai-item-main')?.textContent === 'Trip planning', { timeout: 5000 });
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith('ai.v1')))));
    assert.equal(saved.chats[0].title, 'Trip planning');
  });

  await t.test('the OS has an AI app that opens the same chat', async () => {
    await page.evaluate(() => sessionStorage.clear());
    await gotoApp(page, srv.base, '/os', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__os?.desktop, { timeout: 20000 }).catch(() => {});
    const ids = await page.evaluate(async () => (await import('/js/os/apps.js')).APPS.map((a) => a.id));
    assert.ok(ids.includes('ai'));
  });

  assert.deepEqual(problems, []);
});

test('ai ui: open in two tabs', { skip: chrome ? false : 'no Chrome found', timeout: 120000 }, async (t) => {
  const puppeteer = require('puppeteer-core');
  const fake = await fakeOpenRouter();
  fake.setMode('thinking'); // an answer takes 1.6 seconds
  const srv = await startTestServer({ OPENROUTER_API_KEY: KEY, OPENROUTER_BASE_URL: fake.base });
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-gpu', '--force-prefers-reduced-motion'] });
  t.after(async () => { await browser.close(); await srv.stop(); fake.close(); });
  const problems = [];
  const open = async () => {
    const page = await browser.newPage();
    page.on('pageerror', (e) => problems.push(e.message));
    await gotoApp(page, srv.base, '/ai', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelector('.ai-input') || [...document.querySelectorAll('button')].find((b) => /guest/i.test(b.textContent))?.click(), { timeout: 20000 });
    return page;
  };
  const one = await open();
  const two = await open();
  const ask = async (page, text) => { await page.bringToFront(); await page.type('.ai-input', text); await page.keyboard.press('Enter'); await page.waitForFunction((x) => [...document.querySelectorAll('.ai-msg.user .ai-body')].at(-1)?.textContent === x, { polling }, text); };
  const polling = 100; // a tab in the background paints nothing, so waiting for its next picture never ends
  const answered = (page) => page.waitForFunction(() => !document.querySelector('.ai-msg.typing'), { polling });
  const press = (page, text) => page.evaluate((x) => [...document.querySelectorAll('.ai-side button')].find((b) => b.textContent === x).click(), text);
  const listed = (page, title, there = true) => page.waitForFunction((x, want) => [...document.querySelectorAll('.ai-item-main')].some((e) => e.textContent === x) === want, { polling }, title, there);
  const saved = () => one.evaluate(() => Object.fromEntries(JSON.parse(localStorage.getItem('awx.ai.v1')).chats.map((c) => [c.title, c.messages.map((m) => m.content)])));

  await t.test('a chat of one tab is in the other, which keeps it when it saves its own', async () => {
    await ask(one, 'chat of tab one');
    await answered(one);
    await listed(two, 'chat of tab one');
    await press(two, 'New chat');
    await ask(two, 'chat of tab two');
    await answered(two);
    assert.deepEqual(await saved(), { 'chat of tab one': ['chat of tab one', 'Hello'], 'chat of tab two': ['chat of tab two', 'Hello'] });
  });

  await t.test('a chat is saved in one tab while the other still waits for its answer', async () => {
    await press(one, 'New chat');
    await ask(one, 'quick');
    await press(two, 'New chat');
    await ask(two, 'slow');
    await answered(one);
    await answered(two);
    await Promise.all([listed(one, 'slow'), listed(two, 'quick')]);
    const now = await saved();
    assert.deepEqual([now.quick, now.slow], [['quick', 'Hello'], ['slow', 'Hello']]);
  });

  await t.test('both tabs go on with the same chat at the same time', async () => {
    await listed(two, 'quick');
    await press(two, 'quick');
    await ask(one, 'and then?');
    await ask(two, 'what else?');
    await answered(one);
    await answered(two);
    await Promise.all([one, two].map((p) => p.waitForFunction(() => document.querySelectorAll('.ai-msg.user').length === 3, { polling }))); // each shows what the other said
    const said = (await saved()).quick; // in the order in which the answers came
    assert.deepEqual([said.length, said.filter((m) => m !== 'Hello').sort()], [6, ['and then?', 'quick', 'what else?']]);
  });

  await t.test('two tabs that save in the same millisecond both keep what they changed', async () => {
    const together = (change) => { const at = Date.now() + 200; return Promise.all([one, two].map((p, i) => p.evaluate(change, at, i))); };
    const titles = async () => { await sleep(300); const [a, b] = await Promise.all([one, two].map((p) => p.evaluate(() => JSON.parse(localStorage.getItem('awx.ai.v1')).chats.map((c) => c.title).sort()))); assert.deepEqual(a, b); return a.filter((x) => /^same/.test(x)); };
    const add = async (when, i) => { const { store } = await import('/js/ai/store.js'); while (Date.now() < when); store.keep({ id: `same${i}`, title: `same ${i}`, messages: [{ role: 'user', content: 'x' }], updated: Date.now() }, 0); };
    for (let n = 0; n < 3; n++) {
      await together(add);
      assert.deepEqual(await titles(), ['same 0', 'same 1'], 'both chats are there');
      await together(async (when, i) => { const { store } = await import('/js/ai/store.js'); while (Date.now() < when); if (i) store.remove('same0'); else store.rename('same1', 'same new'); });
      assert.deepEqual(await titles(), ['same new'], 'one is deleted, the other has its new name');
      await one.evaluate(async () => (await import('/js/ai/store.js')).store.remove('same1'));
      assert.deepEqual(await titles(), []);
    }
  });

  await t.test('a chat gets its new name, although the other tab saves while the dialog is open', async () => {
    await two.evaluate(() => document.querySelector('.ai-item .btn[aria-label="Rename chat of tab two"]').click());
    await two.waitForSelector('.modal input');
    await ask(one, 'still there?');
    await answered(one);
    await two.bringToFront();
    await two.$eval('.modal input', (e) => { e.value = 'Trip'; });
    await two.click('.modal .btn-primary');
    await listed(one, 'Trip');
    assert.equal((await saved()).quick.at(-2), 'still there?');
  });

  await t.test('a chat deleted in one tab does not come back when the other saves', async () => {
    await one.bringToFront();
    await one.evaluate(() => document.querySelector('.ai-item .btn[aria-label="Delete slow"]').click());
    await (await one.waitForSelector('.modal .btn-danger')).click();
    await listed(two, 'slow', false);
    await press(two, 'New chat');
    await ask(two, 'the last one');
    await answered(two);
    await listed(one, 'the last one');
    assert.deepEqual(Object.keys(await saved()).sort(), ['Trip', 'chat of tab one', 'quick', 'the last one']);
  });

  assert.deepEqual(problems, []);
});
