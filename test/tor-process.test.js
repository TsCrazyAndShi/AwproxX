'use strict';
/**
 * TOR_SOCKS=npm: the Tor build from npm is unpacked, starts on a local SOCKS port and stops with close(). Its only bridge
 * is a closed port on this machine, so this never contacts the Tor network (DisableNetwork would close the SOCKS port too). Linux and Windows only (the platforms with a build).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { startNpmTor } = require('../server/tor-process');
const { loadConfig } = require('../server/config');

const socksGreeting = (port) => new Promise((resolve, reject) => {
  const s = net.connect(port, '127.0.0.1', () => s.write(Buffer.from([5, 1, 0]))); // SOCKS5, one method: no auth
  s.once('data', (d) => { s.destroy(); resolve([...d]); });
  s.once('error', reject);
});
/** Tor's answer to one control-port command (the test's Tor has no control password). */
const control = (port, command) => new Promise((resolve, reject) => {
  const s = net.connect(port, '127.0.0.1', () => s.write(`AUTHENTICATE\r\n${command}\r\nQUIT\r\n`));
  let out = '';
  s.on('data', (d) => { out += d; });
  s.once('end', () => resolve(out));
  s.once('error', reject);
});

test('TOR_SOCKS=npm selects the Tor from npm', () => {
  const c = loadConfig({ TOR_SOCKS: 'npm' });
  assert.equal(c.tor.npm, true);
  assert.equal(c.tor.socks, null);
  const own = loadConfig({ TOR_SOCKS: '127.0.0.1:9050' }).tor;
  assert.equal(own.npm, false);
  assert.deepEqual(own.socks, { host: '127.0.0.1', port: 9050 });
});

test('the Tor from npm answers SOCKS on a local port and stops on close', { skip: ['linux', 'win32'].includes(process.platform) ? false : 'no npm Tor build for this platform', timeout: 90000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awx-tor-'));
  const said = [];
  const log = { info: (m) => said.push(m), warn: (m) => said.push(m), error: (m) => said.push(m) };
  const portFile = path.join(dir, 'control-port');
  const tor = await startNpmTor(dir, log, ['--UseBridges', '1', '--Bridge', '127.0.0.1:9', '--ControlPort', 'auto', '--ControlPortWriteToFile', portFile]);
  try {
    assert.ok(tor.socks.port > 0, `port ${tor.socks.port}`);
    assert.equal(tor.socks.host, '127.0.0.1');
    assert.deepEqual(await socksGreeting(tor.socks.port), [5, 0], 'a SOCKS5 server answered');
    assert.ok(fs.existsSync(path.join(dir, 'tor', 'bin', 'version')), 'unpacked once, with its version');
    for (let i = 0; i < 50 && !fs.existsSync(portFile); i++) await new Promise((r) => setTimeout(r, 100));
    const controlPort = /:(\d+)/.exec(fs.readFileSync(portFile, 'utf8'))[1];
    assert.match(await control(controlPort, 'GETCONF PathBiasDropGuards'), /250 PathBiasDropGuards=1\r\n/, 'stops using a guard that kills most of its circuits');
  } finally {
    tor.close();
  }
  let refused = false;
  for (let i = 0; i < 50 && !refused; i++) {
    refused = await socksGreeting(tor.socks.port).then(() => false, () => true);
    if (!refused) await new Promise((r) => setTimeout(r, 200));
  }
  assert.ok(refused, 'the port closed after close()');
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
});
