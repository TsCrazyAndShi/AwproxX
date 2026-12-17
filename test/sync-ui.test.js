'use strict';
/** Account sync safety and controls: guests do not sync, a different account in the same browser is asked first, and the settings panel. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { client } = require('./helpers');
const { setup, syncUntil, sleep, chrome } = require('./sync-helpers');

test('sync safety and settings panel', { skip: chrome ? false : 'no Chrome found', timeout: 240000 }, async (t) => {
  const { srv, account, device } = await setup(t);
  const sam = await account('sam');
  const alex = await account('alex');
  const items = async (who) => (await who.c.get('/api/sync')).json.items;

  await t.test('a guest session never syncs', async () => {
    const g = client(srv.base);
    await g.post('/api/auth/guest', {});
    const dev = await device({ c: g });
    const page = await dev.open('/awprox');
    await page.evaluate(async () => (await import('/js/proxy/library.js')).bookmarks.add({ url: 'https://guest.example/', title: 'G' }));
    await sleep(1500);
    assert.equal(await page.evaluate(async () => (await import('/js/core/sync.js')).sync.active), false);
    assert.equal((await g.get('/api/sync')).status, 403);
    assert.deepEqual(page.problems, []);
    await page.close();
  });

  await t.test('another account in the same browser is asked before anything is shared', async () => {
    const seed = { 'awx.sync.meta': { owner: sam.id, choice: 'merge', keys: {} }, 'awx.bookmarks': [{ id: 'b_1', url: 'https://sams-private.example/', title: 'Private', createdAt: 1 }] };
    const dev = await device(alex, { seed });
    const page = await dev.open('/awprox');
    await page.waitForFunction(() => /Sync this browser/.test(document.body.innerText), { timeout: 12000 });
    await page.evaluate(() => [...document.querySelectorAll('.modal button')].find((b) => /Do not sync/.test(b.textContent)).click());
    await sleep(1200);
    assert.deepEqual(await items(alex), {}, "nothing of Sam's reached Alex's account");
    assert.equal(await page.evaluate(async () => (await import('/js/core/sync.js')).sync.meta().choice), 'skip');
    await page.close();
  });

  await t.test('the settings panel shows each item, can turn one off, and can delete the server copy', async () => {
    const dev = await device(sam);
    const page = await dev.open('/home');
    await page.evaluate(async () => { const { local } = await import('/js/core/storage.js'); local.set('calc.history', [{ e: '1+1', r: '2' }]); });
    await page.evaluate(async () => { const { registerCalcSync } = await import('/js/core/sync-data.js'); registerCalcSync(); const { syncPanel } = await import('/js/ui/sync-ui.js'); const p = syncPanel(); p.id = 'panel'; document.body.prepend(p); });
    await page.waitForSelector('#panel .sync-row');
    assert.equal(await page.evaluate(() => document.querySelectorAll('#panel .sync-row').length), 7, 'Settings plus the six data items');
    assert.match(await page.$eval('#panel', (e) => e.innerText), /Signed in as sam/);
    await syncUntil(page, async () => Boolean((await (await fetch('/api/sync')).json()).items.calc));
    // turn Calculator off, change the data, and confirm it stops syncing
    await page.evaluate(() => [...document.querySelectorAll('#panel .sync-row')].find((r) => /Calculator/.test(r.textContent)).querySelector('input').click());
    const before = (await items(sam)).calc.updatedAt;
    await page.evaluate(async () => { const { local } = await import('/js/core/storage.js'); local.set('calc.history', [{ e: '9+9', r: '18' }]); const { sync } = await import('/js/core/sync.js'); await sync.syncNow(); });
    assert.equal((await items(sam)).calc.updatedAt, before, 'a turned-off item is not uploaded');
    await sleep(2600); // turning Calculator off is itself a synced setting: let its save go out before deleting
    // delete the server copy
    await page.evaluate(() => [...document.querySelectorAll('#panel button')].find((b) => /Delete server copy/.test(b.textContent)).click());
    await page.waitForSelector('.modal');
    await page.evaluate(() => [...document.querySelectorAll('.modal button')].find((b) => /^Delete$/.test(b.textContent.trim())).click());
    await sleep(800);
    assert.deepEqual(await items(sam), {});
    assert.deepEqual(page.problems, []);
    await page.close();
  });
});
