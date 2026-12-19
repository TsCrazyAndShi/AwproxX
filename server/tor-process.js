'use strict';
/**
 * TOR_SOCKS=npm: runs the Tor that npm installed instead of a system tor service. The kmp-tor.resource-exec-tor packages
 * (pinned in package.json) hold Tor builds for Linux (glibc) and Windows; the right one is unpacked once into
 * DATA_DIR/tor/bin and started with its own empty torrc, its state in DATA_DIR/tor/data and a SOCKS port on 127.0.0.1
 * that Tor picks. Tor exits by itself if this server dies (__OwningControllerProcess), and is restarted if it stops.
 */
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const readline = require('node:readline');
const { spawn } = require('node:child_process');

// [package, program, library]: the program is a small loader for the library next to it.
const BUILDS = {
  linux: ['kmp-tor.resource-exec-tor.linux-libc', 'tor', 'libtor.so'],
  win32: ['kmp-tor.resource-exec-tor.mingw', 'tor.exe', 'tor.dll'],
};
const ARCH = { x64: 'x86_64', arm64: 'aarch64', arm: 'armv7', ia32: 'x86' };
const START_TIMEOUT_MS = 60_000;
const BOOTSTRAP_WAIT_MS = 120_000;
const RESTART_DELAY_MS = 5_000;

/** Unpacks this platform's Tor into binDir (again only when the package version changes) and returns the program path. */
function unpack(binDir) {
  const [pkg, program, library] = BUILDS[process.platform] || [];
  if (!pkg) throw new Error(`Tor from npm runs on Linux and Windows, not ${process.platform}. Set TOR_SOCKS to a tor you run yourself.`);
  const root = path.dirname(require.resolve(`${pkg}/package.json`));
  const src = path.join(root, ARCH[process.arch] || process.arch);
  if (!fs.existsSync(src)) throw new Error(`${pkg} has no Tor build for ${process.arch}. Set TOR_SOCKS to a tor you run yourself.`);
  const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const stamp = path.join(binDir, 'version');
  const exe = path.join(binDir, program);
  if (fs.existsSync(exe) && fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === version) return exe;
  fs.mkdirSync(binDir, { recursive: true });
  for (const name of [program, library]) {
    const out = path.join(binDir, name);
    fs.rmSync(out, { force: true });
    fs.writeFileSync(out, zlib.gunzipSync(fs.readFileSync(path.join(src, `${name}.gz`))), { mode: 0o755 });
  }
  // Windows: makes tor.exe load tor.dll from its own folder only.
  if (process.platform === 'win32') fs.copyFileSync(path.join(root, 'tor.exe.local'), path.join(binDir, 'tor.exe.local'));
  fs.writeFileSync(stamp, version);
  return exe;
}

/**
 * Starts Tor. Resolves once its SOCKS port is open, with { socks: { host, port }, bootstrapped, close }. `socks` keeps
 * the current port when Tor is restarted; `bootstrapped` settles when Tor has reached the network (or after 2 minutes).
 */
async function startNpmTor(dataDir, log, extraArgs = []) { // extraArgs: tests keep Tor off the network
  const base = path.join(dataDir, 'tor');
  const exe = unpack(path.join(base, 'bin'));
  const data = path.join(base, 'data');
  fs.mkdirSync(data, { recursive: true, mode: 0o700 });
  const torrc = path.join(base, 'torrc');
  if (!fs.existsSync(torrc)) fs.writeFileSync(torrc, '# Empty on purpose: AWprox passes every setting on the command line.\n');
  const socks = { host: '127.0.0.1', port: 0 };
  let child = null;
  let closed = false;
  let started = false; // restarts only follow a first start that worked
  let onBootstrapped;
  const bootstrapped = new Promise((resolve) => { onBootstrapped = resolve; });
  setTimeout(onBootstrapped, BOOTSTRAP_WAIT_MS).unref();

  const run = () => new Promise((resolve, reject) => {
    // -f and --defaults-torrc point at our own file, so a system /etc/tor/torrc is never read. This build has no GeoIP
    // files, and a client does not need them: empty paths stop a warning on every start.
    // PathBiasDropGuards: a guard that kills most circuits it carries ("Guard X is failing an extremely large amount of
    // circuits") is dropped for the next one, where Tor's default only warns and keeps using it. Tor also judges each
    // saved guard as it starts, so one with a single failed circuit is dropped too; it keeps about 20 others.
    child = spawn(exe, ['-f', torrc, '--defaults-torrc', torrc, '--DataDirectory', data, '--SocksPort', '127.0.0.1:auto',
      '--__OwningControllerProcess', String(process.pid), '--Log', 'notice stdout', '--GeoIPFile', '', '--GeoIPv6File', '',
      '--PathBiasDropGuards', '1', ...extraArgs], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const me = child;
    let last = '';
    const timer = setTimeout(() => { me.kill(); reject(new Error('Tor did not open its SOCKS port within a minute')); }, START_TIMEOUT_MS);
    const onLine = (line) => {
      last = line;
      const port = /Opened Socks listener.* on [\d.]+:(\d+)/.exec(line);
      if (port) { socks.port = Number(port[1]); clearTimeout(timer); resolve(); }
      if (/Bootstrapped 100%/.test(line)) { log.info?.('[tor] Tor from npm reached the Tor network'); onBootstrapped(); }
      else if (/\[(warn|err)\]/.test(line)) log.warn?.(`[tor] ${line.replace(/^.*?\[(warn|err)\] /, '')}`);
    };
    readline.createInterface({ input: me.stdout }).on('line', onLine);
    readline.createInterface({ input: me.stderr }).on('line', onLine);
    me.on('error', (err) => { clearTimeout(timer); reject(err); });
    me.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Tor stopped (exit code ${code}): ${last}`)); // no effect once the port was open
      if (closed || !started || child !== me) return;
      log.warn?.(`[tor] Tor from npm stopped (exit code ${code}); starting it again in ${RESTART_DELAY_MS / 1000} s`);
      setTimeout(() => { if (!closed) run().catch((err) => log.error?.(`[tor] ${err.message}`)); }, RESTART_DELAY_MS).unref();
    });
  });

  await run();
  started = true;
  return { socks, bootstrapped, close() { closed = true; child?.kill(); } };
}

module.exports = { startNpmTor };
