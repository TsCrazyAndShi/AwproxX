'use strict';
/**
 * I2P_SAM=npm (server/i2p-process.js): AWprox downloads the official i2pd build once, checked against its published
 * SHA-512, and runs it with its own data and only its SAM bridge open, on free local ports. A stand-in i2pd (a small
 * Node script) plays the router here: tests never download or run the real one.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');
const { loadConfig } = require('../server/config');
const { download, startNpmI2p } = require('../server/i2p-process');

const WINDOWS = { skip: process.platform !== 'win32' && 'the i2pd build AWprox downloads, and its clean-up, are for Windows' };
const quiet = { info() {}, warn() {}, error() {} };
const FAKE_I2PD = `
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const arg = (k) => process.argv.find((a) => a.startsWith('--' + k + '='))?.slice(k.length + 3);
fs.writeFileSync(path.join(arg('datadir'), 'args.json'), JSON.stringify(process.argv.slice(2)));
net.createServer((s) => s.on('data', (d) => { if (/^HELLO VERSION/.test(String(d))) s.write('HELLO REPLY RESULT=OK VERSION=3.1\\n'); }))
  .listen(Number(arg('sam.port')), arg('sam.address'));
`;

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awx-i2p-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** What a SAM bridge on 127.0.0.1:port answers to HELLO; rejects when nothing listens there. */
const hello = (port) => new Promise((resolve, reject) => {
  const s = net.connect(port, '127.0.0.1', () => s.write('HELLO VERSION MIN=3.0 MAX=3.3\n'));
  s.once('data', (d) => { s.destroy(); resolve(String(d)); });
  s.once('error', reject);
  s.setTimeout(3000, () => { s.destroy(); reject(new Error('no answer')); });
});

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

async function until(check, what, ms = 10_000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (await check()) return;
  assert.fail(what);
}

test('I2P_SAM=npm selects the I2P router AWprox runs itself', () => {
  const npm = loadConfig({ I2P_SAM: 'npm' }).i2p;
  assert.deepEqual([npm.npm, npm.sam], [true, null]);
  const own = loadConfig({ I2P_SAM: '127.0.0.1:7656' }).i2p;
  assert.deepEqual([own.npm, own.sam], [false, { host: '127.0.0.1', port: 7656 }]);
  assert.equal(loadConfig({}).i2p.npm, false, 'empty is still off');
});

test('the i2pd download is checked against its SHA-512 before it is unpacked, and fetched only once', WINDOWS, async (t) => {
  const dir = tempDir(t);
  const src = path.join(dir, 'src'); // shaped like the real zip: i2pd.exe and contrib/certificates
  fs.mkdirSync(path.join(src, 'contrib', 'certificates', 'reseed'), { recursive: true });
  fs.writeFileSync(path.join(src, 'i2pd.exe'), 'not really i2pd');
  fs.writeFileSync(path.join(src, 'contrib', 'certificates', 'reseed', 'a.crt'), 'a certificate');
  const zip = path.join(dir, 'i2pd.zip');
  execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-cf', zip, '-C', src, 'i2pd.exe', 'contrib']);
  const body = fs.readFileSync(zip);
  let hits = 0;
  const server = http.createServer((req, res) => {
    if (req.url !== '/i2pd.zip') { res.statusCode = 404; return res.end(); }
    hits++;
    return res.end(body);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const release = { version: 'test-1', url: `http://127.0.0.1:${server.address().port}/i2pd.zip`, sha512: crypto.createHash('sha512').update(body).digest('hex') };

  await assert.rejects(download(path.join(dir, 'missing'), { ...release, url: release.url.replace('i2pd.zip', 'missing.zip') }), /HTTP 404/);
  await assert.rejects(download(path.join(dir, 'bad'), { ...release, sha512: '0'.repeat(128) }), /SHA-512/);
  assert.equal(fs.existsSync(path.join(dir, 'bad', 'i2pd.exe')), false, 'nothing is unpacked from a file that does not match');

  const bin = path.join(dir, 'bin');
  const exe = await download(bin, release);
  assert.equal(exe, path.join(bin, 'i2pd.exe'));
  assert.equal(fs.readFileSync(exe, 'utf8'), 'not really i2pd');
  assert.ok(fs.existsSync(path.join(bin, 'contrib', 'certificates', 'reseed', 'a.crt')), 'the reseed certificates i2pd needs come along');
  assert.equal(fs.existsSync(path.join(bin, 'i2pd.zip')), false, 'the zip is not kept');
  assert.equal(await download(bin, release), exe);
  assert.equal(hits, 2, 'the next start uses the copy it has');

  // An antivirus (Windows Defender) deletes i2pd.exe after it is unpacked: say so, and do not download it again.
  fs.rmSync(exe);
  await assert.rejects(download(bin, release), /antivirus[\s\S]*Protection history[\s\S]*delete .*bin/);
  assert.equal(hits, 2, 'no new download for the antivirus to delete again');
  // Windows cannot start a program that is gone: the start says why instead of "spawn UNKNOWN".
  await assert.rejects(startNpmI2p(dir, quiet, [exe]), /antivirus/);
});

test('i2pd runs with its own data and only its SAM bridge open, on free local ports, and close() stops it', async (t) => {
  const dir = tempDir(t);
  const fake = path.join(dir, 'fake-i2pd.js');
  fs.writeFileSync(fake, FAKE_I2PD);
  const i2p = await startNpmI2p(dir, quiet, [process.execPath, fake]);
  t.after(() => i2p.close());
  assert.equal(i2p.sam.host, '127.0.0.1');
  assert.match(await hello(i2p.sam.port), /^HELLO REPLY RESULT=OK/);
  const args = JSON.parse(fs.readFileSync(path.join(dir, 'i2pd', 'data', 'args.json'), 'utf8'));
  for (const a of ['--sam.enabled=true', '--sam.address=127.0.0.1', `--sam.port=${i2p.sam.port}`, '--http.enabled=false', '--httpproxy.enabled=false',
    '--socksproxy.enabled=false', '--upnp.enabled=false', '--notransit=true', `--datadir=${path.join(dir, 'i2pd', 'data')}`]) assert.ok(args.includes(a), a);
  assert.ok(args.some((a) => /^--sam\.portudp=\d+$/.test(a) && a !== '--sam.portudp=7655'), 'a free UDP port, not the one another router may hold');
  i2p.close();
  await until(() => hello(i2p.sam.port).then(() => false, () => true), 'the SAM bridge closed');
});

test('an i2pd that stops before its SAM bridge opens fails the start with its exit code and last line', async (t) => {
  const dir = tempDir(t);
  const broken = path.join(dir, 'broken-i2pd.js');
  fs.writeFileSync(broken, "console.log('12:00:00@1/error - SAM: cannot bind the port'); process.exit(3);");
  await assert.rejects(startNpmI2p(dir, quiet, [process.execPath, broken]), /exit code 3\): SAM: cannot bind the port/);
});

test('an i2pd left running by a server that was killed is stopped on the next start, and only that program', WINDOWS, async (t) => {
  const dir = tempDir(t);
  const fake = path.join(dir, 'fake-i2pd.js');
  fs.writeFileSync(fake, FAKE_I2PD);
  const pidFile = path.join(dir, 'i2pd', 'pid');
  fs.mkdirSync(path.dirname(pidFile), { recursive: true });

  const other = spawn('ping', ['-n', '60', '127.0.0.1'], { stdio: 'ignore', windowsHide: true }); // another program
  t.after(() => other.kill());
  fs.writeFileSync(pidFile, String(other.pid));
  (await startNpmI2p(dir, quiet, [process.execPath, fake])).close();
  assert.ok(alive(other.pid), 'a number that now belongs to another program is left alone');

  const left = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true }); // the same program
  t.after(() => left.kill());
  fs.writeFileSync(pidFile, String(left.pid));
  const i2p = await startNpmI2p(dir, quiet, [process.execPath, fake]);
  t.after(() => i2p.close());
  await until(() => !alive(left.pid), 'the one left running was stopped');
});
