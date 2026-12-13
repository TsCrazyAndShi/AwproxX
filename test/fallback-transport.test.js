'use strict';
/**
 * The Epoxy-first transport (public/js/proxy/fallback-transport.js): a site Epoxy's HTTP/2 client fails on (YouTube's
 * servers reset it every time) is asked again with libcurl, and stays on libcurl; everything else keeps Epoxy.
 * Fake transports stand in for Epoxy and libcurl.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const FAKE = `
export const calls = globalThis.__fakeCalls ||= { epoxy: [], libcurl: [], libcurlStarts: 0 };
export default class Fake {
  constructor(opts) { this.opts = opts; this.kind = opts.buffer_size ? 'epoxy' : 'libcurl'; if (this.kind === 'libcurl') calls.libcurlStarts++; }
  async init() { this.ready = true; }
  async request(remote, method, body) {
    calls[this.kind].push(remote.host);
    if (this.kind === 'epoxy' && remote.host === 'tube.test') throw new Error('Hyper client: hyper_util::client::legacy::Error(SendRequest, hyper::Error(Http2, Error { kind: Reset(StreamId(1), PROTOCOL_ERROR, Library) }))');
    if (this.kind === 'epoxy' && remote.host === 'down.test') throw new Error('Connection refused');
    return { status: 200, body: this.kind, headers: [], statusText: 'OK' };
  }
  connect() { return ['send', 'close']; }
}
`;

test('Epoxy first; a site its HTTP/2 client fails on goes to libcurl, once and from then on', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awx-fallback-'));
  const fake = path.join(dir, 'fake.mjs');
  fs.writeFileSync(fake, FAKE);
  const { default: Transport } = await import(pathToFileURL(path.join(__dirname, '..', 'public', 'js', 'proxy', 'fallback-transport.js')).href);
  const { calls } = await import(pathToFileURL(fake).href);
  const t = new Transport({ primary: pathToFileURL(fake).href, secondary: `${pathToFileURL(fake).href}?2`, wisp: 'ws://x/wisp/', buffer_size: 65536 });
  await t.init();
  const get = (host, body = null) => t.request(new URL(`https://${host}/`), 'GET', body, [], undefined);

  assert.equal((await get('fast.test')).body, 'epoxy', 'a site Epoxy handles stays on Epoxy');
  assert.equal(calls.libcurlStarts, 0, 'libcurl is not loaded until a site needs it');
  assert.equal((await get('tube.test')).body, 'libcurl', 'the HTTP/2 failure is asked again with libcurl');
  assert.equal((await get('tube.test')).body, 'libcurl');
  assert.deepEqual(calls.epoxy.filter((h) => h === 'tube.test'), ['tube.test'], 'Epoxy is not asked again for that site');
  assert.equal(calls.libcurlStarts, 1, 'one libcurl for every site that needs it');
  await assert.rejects(get('down.test'), /Connection refused/, 'other failures are not hidden or doubled');
  assert.equal((await get('tube.test', new ReadableStream())).body, 'libcurl', 'a site already on libcurl takes any body');
  const fresh = new Transport({ primary: pathToFileURL(fake).href, secondary: `${pathToFileURL(fake).href}?3`, wisp: 'ws://x/wisp/', buffer_size: 65536 });
  await fresh.init();
  await assert.rejects(fresh.request(new URL('https://tube.test/'), 'POST', new ReadableStream(), [], undefined), /Http2/, 'a body that was already read cannot be sent twice');
  assert.deepEqual(t.connect('wss://a.test/'), ['send', 'close'], 'WebSockets stay on Epoxy');
});

test('the old libcurl build (Ultraviolet) is waited for while its wasm loads', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awx-fallback-'));
  const fake = path.join(dir, 'fake.mjs');
  const slow = path.join(dir, 'slow.mjs');
  fs.writeFileSync(fake, FAKE);
  // As libcurl-transport 1.5: init() makes its session before the wasm has loaded, and throws until it has.
  fs.writeFileSync(slow, 'let starts = 0;\nexport default class Slow {\n  async init() { if (++starts < 3) throw new Error("wasm not loaded yet, please call libcurl.load_wasm first"); this.ready = true; }\n  async request() { return { status: 200, body: "slow libcurl", headers: [], statusText: "OK" }; }\n}\n');
  const { default: Transport } = await import(pathToFileURL(path.join(__dirname, '..', 'public', 'js', 'proxy', 'fallback-transport.js')).href);
  const t = new Transport({ primary: pathToFileURL(fake).href, secondary: pathToFileURL(slow).href, wisp: 'ws://x/wisp/', buffer_size: 65536 });
  await t.init();
  assert.equal((await t.request(new URL('https://tube.test/'), 'GET', null, [], undefined)).body, 'slow libcurl');
});
