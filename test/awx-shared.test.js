'use strict';
/**
 * Public files of websites that one visitor fetched and the next ones get from this server's memory (server/awx-shared.js): what is
 * shared and, above all, what never is. The website answers with the headers its address names, and each answer has a number of its own.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const zlib = require('node:zlib');
const { Readable } = require('node:stream');
const { startTestServer } = require('./helpers');
const { sleep } = require('./panic-helpers');
const { createShared } = require('../server/awx-shared.js');

/** An answer of a website that is still coming in. */
const coming = () => Object.assign(new Readable({ read() {} }), { statusCode: 200, complete: false, headers: { 'cache-control': 'max-age=60', 'transfer-encoding': 'chunked' } });
const end = (up) => { up.complete = true; up.push(null); };

const PUBLIC = { 'cache-control': 'public, max-age=60' };

test('awprox engine: files for everybody', async (t) => {
  const asked = [];
  const server = http.createServer(async (req, res) => {
    asked.push(req.url);
    const { wait = 0, status = 200, cut, js, repacked, unsaid, ...headers } = Object.fromEntries(new URL(req.url, 'http://x').searchParams);
    if (repacked && times(req.url) > 1) headers['content-encoding'] = 'br'; // another one of the site's servers
    if (unsaid) res.removeHeader('transfer-encoding'); // nothing says how long it is: it ends when the connection does
    const body = js ? zlib[headers['content-encoding'] === 'br' ? 'brotliCompressSync' : 'gzipSync']('location.host;') : `answer ${times(req.url)} `.padEnd(3000, '.');
    await sleep(Number(wait));
    if (headers.etag && req.headers['if-none-match'] === headers.etag) { res.writeHead(304, { etag: headers.etag }); res.end(); return; }
    res.writeHead(Number(status), { 'content-type': 'image/png', ...(!unsaid && { 'content-length': body.length }), ...headers });
    if (cut && times(req.url) === 1) { res.write(body.slice(0, 1000)); setTimeout(() => res.destroy(), 30); } else res.end(body);
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const srv = await startTestServer({ PROXY_ALLOW_LOOPBACK: 'true' });
  t.after(async () => { await srv.stop(); server.closeAllConnections(); server.close(); });
  const site = `http://127.0.0.1:${server.address().port}`;
  const times = (url) => asked.filter((u) => u === url).length;
  let n = 0;
  const file = (headers) => `/${n += 1}.png?${new URLSearchParams({ 'x-n': n, ...headers })}`;
  /** Asks as the engine's worker in the browser does. */
  const get = (path, headers = {}, on = () => {}, mark = '') => new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port: srv.port, path: `/ax/${mark}${Buffer.from(site).toString('base64url')}${path}`, headers: { 'user-agent': 'Browser A', 'x-awx-dest': 'image', 'x-awx-from': 'https://page.test', ...headers } }, (res) => {
      const parts = [];
      res.on('data', (c) => parts.push(c)).on('end', () => { const raw = Buffer.concat(parts); resolve({ status: res.statusCode, headers: res.headers, raw, body: raw.toString().slice(0, 9).trim(), size: raw.length }); }).on('error', () => resolve({ status: 'cut' }));
    }).on('error', () => resolve({ status: 'cut' }));
    on(req);
    req.end();
  });

  await t.test('the site is asked once, and whoever has the file already is told so', async () => {
    const path = file({ ...PUBLIC, etag: '"v1"', age: '7' });
    const [first, second] = [await get(path), await get(path)];
    assert.deepEqual([first.body, second.body, first.size, second.size, second.headers['content-type']], ['answer 1', 'answer 1', 3000, 3000, 'image/png']);
    assert.match(second.headers.age, /^[78]$/, 'the browser hears how old it is');
    const known = await get(path, { 'if-none-match': '"v1"' });
    assert.deepEqual([known.status, known.size, known.headers.etag], [304, 0, '"v1"']);
    assert.equal(times(path), 1);
  });

  await t.test('what is for one visitor only is never shared', async () => {
    const mine = (await get(file({ 'set-cookie': 'me=1; Path=/' }))).headers['set-cookie'].map((c) => c.split(';')[0]).join('; ');
    for (const [why, headers, one = {}, other = one] of [
      ['it says nothing', {}],
      ['private', { 'cache-control': 'private, max-age=60' }],
      ['no-store', { 'cache-control': 'public, no-store, max-age=60' }],
      ['no-cache', { 'cache-control': 'public, no-cache, max-age=60' }],
      ['private, for caches between the site and the browser', { ...PUBLIC, 'cdn-cache-control': 'private' }],
      ['no-store, for those', { ...PUBLIC, 'surrogate-control': 'no-store' }],
      ['old at once', { 'cache-control': 'public, max-age=0' }],
      ['it was too old already', { ...PUBLIC, age: '60' }],
      ['it sets a cookie', { ...PUBLIC, 'set-cookie': 'id=7' }],
      ['it depends on the cookies', { ...PUBLIC, vary: 'Accept-Encoding, Cookie' }],
      ['it depends on anything', { ...PUBLIC, vary: '*' }],
      ['an error', { ...PUBLIC, status: '404' }],
      ['the visitor is signed in there', PUBLIC, { cookie: mine }],
      ['it never changes, but may be for that visitor only', { 'cache-control': 'max-age=60, immutable' }, { cookie: mine }],
      ['only the first one is', PUBLIC, { cookie: mine }, {}],
      ['a script asks with headers of its own', PUBLIC, { 'x-user': 'ann' }],
      ['a part of it', PUBLIC, { range: 'bytes=0-9' }],
      ['another page asks', PUBLIC, {}, { 'x-awx-from': 'https://other.test' }],
      ['another browser asks', PUBLIC, {}, { 'user-agent': 'Browser B' }],
      ['another kind of device asks', PUBLIC, {}, { 'sec-ch-ua-mobile': '?1' }],
      ['somebody asks who does not want to be tracked', PUBLIC, {}, { 'sec-gpc': '1' }],
      ['a page is never shared', PUBLIC, { 'x-awx-dest': 'document' }],
    ]) {
      const path = file(headers);
      assert.deepEqual([(await get(path, one)).status, (await get(path, other)).status, times(path)], [Number(headers.status || 200), Number(headers.status || 200), 2], why);
    }
    const path = file({ 'cache-control': 'public, max-age=60, immutable' });
    assert.deepEqual([(await get(path, { cookie: mine })).body, (await get(path, { cookie: mine })).body], ['answer 1', 'answer 1'], 'the site says it is for everybody and never changes');
  });

  await t.test('a script and the same file read as data stay apart, and "not changed" says nothing of a body', async () => {
    const path = file({ ...PUBLIC, js: '1', etag: '"v1"', 'content-type': 'text/javascript', 'content-encoding': 'gzip' });
    const as = (dest, headers) => get(path, { 'x-awx-dest': dest, 'sec-fetch-dest': dest, 'accept-encoding': 'gzip', ...headers }, () => {}, '~');
    const read = (r) => zlib.gunzipSync(r.raw).toString();
    const script = await as('script');
    assert.match(read(script), /\$awxL\(location\)\.host;$/);
    const data = await as('empty', { 'if-none-match': script.headers.etag });
    assert.deepEqual([data.status, read(data), data.headers.etag], [200, 'location.host;', '"v1"']);
    const same = await as('script', { 'if-none-match': script.headers.etag });
    assert.deepEqual([same.status, same.size, same.headers.etag, Object.keys(same.headers).filter((k) => /^content-(?:encoding|length|type)$/.test(k))], [304, 0, script.headers.etag, []]);
    assert.equal(read(await as('script', { 'if-none-match': '"v1"' })), read(script), 'whoever has it as data gets the script');
    assert.equal(times(path), 1);
  });

  await t.test('it is kept as long as the site says, and a reload with Ctrl+Shift brings a new one for everybody', async () => {
    const [short, reloaded] = [file({ 'cache-control': 'public, max-age=1' }), file(PUBLIC)];
    const repacked = file({ 'cache-control': 'public, max-age=1', js: '1', repacked: '1', etag: 'W/"1"', 'content-encoding': 'gzip' });
    await Promise.all([get(short), get(reloaded), get(repacked)]);
    assert.equal((await get(reloaded, { 'cache-control': 'no-cache', pragma: 'no-cache' })).body, 'answer 2');
    assert.equal((await get(reloaded)).body, 'answer 2');
    await sleep(1100);
    assert.equal((await get(short)).body, 'answer 2');
    await get(repacked);
    const kept = await get(repacked);
    assert.deepEqual([times(repacked), kept.headers?.['content-encoding']], [2, 'br']);
    assert.equal(zlib.brotliDecompressSync(kept.raw).toString(), 'location.host;', 'packed as its headers say, though the mark is the one from before');
  });

  await t.test('a class that opens a page at the same moment asks the site once', async () => {
    const path = file({ ...PUBLIC, wait: '100' });
    const all = await Promise.all(Array.from({ length: 30 }, () => get(path)));
    assert.deepEqual([[...new Set(all.map((r) => `${r.status} ${r.body} ${r.size}`))], times(path)], [['200 answer 1 3000'], 1]);
    const known = file({ ...PUBLIC, etag: '"v1"', wait: '50' });
    assert.equal((await get(known, { 'if-none-match': '"v1"' })).status, 304, 'one whose browser has it already comes first');
    await Promise.all(Array.from({ length: 10 }, () => get(known)));
    assert.equal(times(known), 2);
  });

  await t.test('nobody waits long for a file that turns out not to be for everybody, or never comes', async () => {
    const own = file({ 'cache-control': 'private', wait: '100' });
    const t0 = performance.now();
    const all = await Promise.all(Array.from({ length: 30 }, () => get(own)));
    assert.equal(new Set(all.map((r) => r.body)).size, 30, 'everybody has their own');
    assert.ok(performance.now() - t0 < 1500, 'all at once, not one after the other (that would be 3 seconds)');
    const chat = file({ wait: '400' }); // a page's script that asks for news
    const t1 = performance.now();
    const script = { 'x-awx-dest': 'empty', 'sec-fetch-dest': 'empty' };
    await Promise.all([get(chat, script), get(chat, script)]);
    assert.ok(performance.now() - t1 < 700, 'side by side');
    // The first one goes away before the answer; its answer breaks off in the middle.
    const t2 = performance.now();
    for (const path of [file({ ...PUBLIC, wait: '100' }), file({ ...PUBLIC, cut: '1' })]) {
      const left = path.includes('wait') ? get(path, {}, (req) => setTimeout(() => req.destroy(), 40)) : get(path);
      await sleep(15);
      const others = await Promise.all(Array.from({ length: 5 }, () => get(path)));
      assert.deepEqual([(await left).status, ...others.map((r) => `${r.status} ${r.size}`)], ['cut', ...Array(5).fill('200 3000')], path);
    }
    assert.ok(performance.now() - t2 < 2500, 'they hear of it at once');
    for (const how of [{}, { 'transfer-encoding': 'identity', connection: 'close' }]) {
      const unsaid = file({ ...PUBLIC, cut: '1', unsaid: '1', ...how });
      assert.deepEqual([(await get(unsaid)).size, (await get(unsaid)).size], [1000, 3000], 'nobody can tell whether a file is all there when its length was never said');
    }
  });

  await t.test('someone who goes away while maintenance mode looks up who they are keeps nobody waiting', async () => {
    const { site: controls, auth } = srv.app.ctx; const { effective } = controls; const { fromCookieHeader } = auth;
    controls.effective = (k) => k === 'maintenance' || effective(k);
    auth.fromCookieHeader = async () => { await sleep(80); return { user: { role: 'owner' } }; };
    try {
      const path = file(PUBLIC);
      assert.equal((await get(path, {}, (req) => setTimeout(() => req.destroy(), 30))).status, 'cut');
      await sleep(100);
      const start = performance.now();
      assert.equal((await get(path)).status, 200);
      assert.ok(performance.now() - start < 2500, 'at once');
    } finally { controls.effective = effective; auth.fromCookieHeader = fromCookieHeader; }
  });
});

test('awprox engine: the memory for shared files has an end', async () => {
  const shared = createShared(100_000);
  const load = (name, bytes) => new Promise((resolve) => {
    shared.ask(name, {}, (up) => { up.resume(); resolve('kept'); }, (keep) => {
      const up = coming();
      keep(up);
      up.resume(); up.push(Buffer.alloc(bytes));
      end(up);
      resolve('fetched');
    });
  });
  const say = [];
  for (const name of ['a', 'b', 'a', 'c', 'a', 'b']) say.push(`${name} ${await load(name, 40_000)}`); // room for two
  assert.deepEqual(say, ['a fetched', 'b fetched', 'a kept', 'c fetched', 'a kept', 'b fetched'], 'the one that was not used for the longest time goes first');
  assert.deepEqual([await load('huge', 5_000_000), await load('huge', 5_000_000), await load('b', 1)], ['fetched', 'fetched', 'kept'], 'a huge file is not kept and pushes nothing out');
  // Files that are not all here yet take room too: a visitor can ask for two thousand at once.
  const start = (name) => { const up = coming(); shared.ask(name, {}, () => {}, (keep) => { keep(up); up.resume(); up.push(Buffer.alloc(40_000)); }); return up; };
  ['c', 'd', 'e', 'f'].map(start).forEach(end);
  assert.deepEqual([await load('c', 1), await load('d', 1), await load('e', 1), await load('f', 1)], ['kept', 'kept', 'fetched', 'fetched'], 'two of the four had room');
  for (const up of ['g', 'h', 'i'].map(start)) up.destroy(); // their visitors went away
  await sleep(10);
  start('j');
  assert.deepEqual([await load('k', 40_000), await load('k', 1)], ['fetched', 'kept'], 'and the room is there again');
});

test('awprox engine: nobody waits longer than three seconds for a file that another one is fetching', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const shared = createShared(); const went = [];
  for (const who of ['first', 'second']) shared.ask('a', {}, () => {}, () => went.push(who));
  t.mock.timers.tick(2999);
  assert.deepEqual(went, ['first']);
  t.mock.timers.tick(1);
  assert.deepEqual(went, ['first', 'second'], 'then they ask the site themselves');
});
