'use strict';
/**
 * I2P_SAM=npm: AWprox runs its own I2P router (i2pd), as TOR_SOCKS=npm runs Tor. No npm package holds an I2P router,
 * so the official i2pd build is downloaded once from its GitHub release, checked against the SHA-512 the i2pd team
 * publishes in SHA512SUMS, and unpacked into DATA_DIR/i2pd/bin. i2pd has a ready-made build for 64-bit Windows only:
 * elsewhere install i2pd (sudo apt install i2pd) and set I2P_SAM=127.0.0.1:7656 instead.
 * It keeps its state in DATA_DIR/i2pd/data and opens only its SAM bridge, on free local ports: no web console, HTTP or
 * SOCKS proxy, UPnP port forwarding or transit traffic for others. It is restarted if it stops and stopped by close().
 */
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const dgram = require('node:dgram');
const crypto = require('node:crypto');
const readline = require('node:readline');
const { spawn, spawnSync, execFileSync } = require('node:child_process');

const RELEASE = {
  version: '3.0.0',
  url: 'https://github.com/PurpleI2P/i2pd/releases/download/3.0.0/i2pd_3.0.0_win64_mingw.zip',
  sha512: '433ad508e85c7d8babee4fed81f2a55fc31f47ad261089d0a796ba5fed8f5bc5f78ff945ec7d5ada4a9d1d584d28181fe958b172fe64cc5100886d536794ed11',
};
const SYSTEM32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32'); // by full path: Git Bash puts other tools first
const START_TIMEOUT_MS = 60_000;
const RESTART_DELAY_MS = 5_000;

/** Windows Defender has flagged the official i2pd.exe and deleted it once unpacked; Windows then reports "spawn UNKNOWN". */
const removed = (exe) => new Error(`${exe} is gone, most likely removed by Windows Defender or another antivirus (see Windows Security > Virus & threat protection > Protection history). Restore or allow it there and restart AWprox, or set I2P_SAM to an I2P router you run yourself. To download it again, delete ${path.dirname(exe)}.`);

/** Downloads and unpacks i2pd into binDir (again only when the version changes) and returns the program path. */
async function download(binDir, release = RELEASE) {
  if (process.platform !== 'win32' || process.arch !== 'x64') {
    throw new Error(`I2P from npm runs on 64-bit Windows only: i2pd has no ready-made build for ${process.platform} ${process.arch}. Install i2pd and set I2P_SAM to its SAM bridge, for example 127.0.0.1:7656.`);
  }
  const exe = path.join(binDir, 'i2pd.exe');
  const stamp = path.join(binDir, 'version');
  if (fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === release.version) {
    if (fs.existsSync(exe)) return exe;
    throw removed(exe); // downloading it again only gives the antivirus the same file to delete
  }
  const res = await fetch(release.url, { signal: AbortSignal.timeout(START_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`could not download i2pd ${release.version}: HTTP ${res.status}`);
  const zip = Buffer.from(await res.arrayBuffer());
  if (crypto.createHash('sha512').update(zip).digest('hex') !== release.sha512) throw new Error(`the i2pd ${release.version} download does not match its published SHA-512, so it was not used`);
  fs.mkdirSync(binDir, { recursive: true });
  const file = path.join(binDir, 'i2pd.zip');
  fs.writeFileSync(file, zip);
  try {
    execFileSync(path.join(SYSTEM32, 'tar.exe'), ['-xf', file, '-C', binDir], { stdio: 'ignore', windowsHide: true }); // Windows' tar unpacks zip files
  } finally {
    fs.rmSync(file, { force: true });
  }
  fs.writeFileSync(stamp, release.version);
  if (!fs.existsSync(exe)) throw removed(exe);
  return exe;
}

/**
 * Stops the i2pd a server that was killed left running: it would hold the data folder. Only if that process is still the
 * same program (image), because the number may belong to another program by now.
 */
function stopLeftover(pidFile, image) {
  let pid = 0;
  try { pid = Number.parseInt(fs.readFileSync(pidFile, 'utf8'), 10); } catch { return; }
  // shortcut: Windows only, the one system the downloaded build runs on; a Linux port needs its own same-program check.
  if (pid > 0 && process.platform === 'win32') spawnSync(path.join(SYSTEM32, 'taskkill.exe'), ['/F', '/PID', String(pid), '/FI', `IMAGENAME eq ${image}`], { stdio: 'ignore', windowsHide: true });
  fs.rmSync(pidFile, { force: true });
}

/** A port nothing on 127.0.0.1 uses right now, for TCP or UDP. */
const freePort = (udp) => new Promise((resolve, reject) => {
  const s = udp ? dgram.createSocket('udp4') : net.createServer();
  s.once('error', reject);
  const opened = () => { const { port } = s.address(); s.close(() => resolve(port)); };
  if (udp) s.bind(0, '127.0.0.1', opened); else s.listen(0, '127.0.0.1', opened);
});

/** Whether a SAM bridge answers HELLO on 127.0.0.1:port. */
const samAnswers = (port) => new Promise((resolve) => {
  const s = net.connect(port, '127.0.0.1', () => s.write('HELLO VERSION MIN=3.0 MAX=3.3\n'));
  const end = (ok) => { s.destroy(); resolve(ok); };
  s.once('data', (d) => end(/^HELLO REPLY RESULT=OK/.test(String(d))));
  s.once('error', () => end(false));
  s.setTimeout(2000, () => end(false));
});

/**
 * Starts i2pd. Resolves once its SAM bridge answers, with { sam: { host, port }, close }. `sam` gets the new port when
 * i2pd is restarted. `program` ([path, ...args]) runs instead of the downloaded i2pd: tests use a stand-in.
 */
async function startNpmI2p(dataDir, log, program = null) {
  const base = path.join(dataDir, 'i2pd');
  const pidFile = path.join(base, 'pid');
  fs.mkdirSync(base, { recursive: true });
  stopLeftover(pidFile, path.basename(program?.[0] || 'i2pd.exe'));
  const binDir = path.join(base, 'bin');
  const [exe, ...pre] = program || [await download(binDir)];
  const data = path.join(base, 'data');
  fs.mkdirSync(data, { recursive: true, mode: 0o700 });
  const sam = { host: '127.0.0.1', port: 0 };
  let child = null;
  let closed = false;
  let started = false; // restarts only follow a first start that worked
  const stop = () => child?.kill();
  process.on('exit', stop); // a crash ends i2pd too; a server that is killed leaves it for stopLeftover()

  const run = async () => {
    const tcp = await freePort(false);
    const udp = await freePort(true); // i2pd's default 7655 may belong to another router, and a busy port stops its SAM bridge
    const me = spawn(exe, [...pre, `--datadir=${data}`, `--certsdir=${path.join(binDir, 'contrib', 'certificates')}`,
      '--log=stdout', '--loglevel=error', '--notransit=true', '--upnp.enabled=false', '--http.enabled=false',
      '--httpproxy.enabled=false', '--socksproxy.enabled=false', '--sam.enabled=true', '--sam.address=127.0.0.1',
      `--sam.port=${tcp}`, `--sam.portudp=${udp}`], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    child = me;
    if (me.pid) fs.writeFileSync(pidFile, String(me.pid));
    let ended = null;
    let last = '';
    const onLine = (line) => { last = line.replace(/^\S*\/(critical|error|warn) - /, ''); log.warn?.(`[i2p] ${last}`); };
    readline.createInterface({ input: me.stdout }).on('line', onLine);
    readline.createInterface({ input: me.stderr }).on('line', onLine);
    me.on('error', (err) => { ended = fs.existsSync(exe) ? err : removed(exe); });
    me.on('exit', (code) => {
      ended ??= new Error(`i2pd stopped (exit code ${code})${last ? `: ${last}` : ''}`);
      if (closed || !started || child !== me) return;
      log.warn?.(`[i2p] I2P from npm stopped (exit code ${code}); starting it again in ${RESTART_DELAY_MS / 1000} s`);
      setTimeout(() => { if (!closed) run().catch((err) => log.error?.(`[i2p] ${err.message}`)); }, RESTART_DELAY_MS).unref();
    });
    for (const end = Date.now() + START_TIMEOUT_MS; !(await samAnswers(tcp));) {
      if (ended) throw ended;
      if (Date.now() > end) { me.kill(); throw new Error('i2pd did not open its SAM bridge within a minute'); }
      await new Promise((r) => setTimeout(r, 250));
    }
    sam.port = tcp;
  };

  try {
    await run();
  } catch (err) {
    process.off('exit', stop);
    throw err;
  }
  started = true;
  log.info?.(`[i2p] I2P from npm (i2pd) started; joining the I2P network takes a few minutes`);
  return {
    sam,
    close() {
      closed = true;
      process.off('exit', stop);
      stop();
      fs.rmSync(pidFile, { force: true });
    },
  };
}

module.exports = { download, startNpmI2p };
