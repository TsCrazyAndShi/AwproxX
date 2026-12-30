#!/usr/bin/env node
'use strict';
/*
 * The server console: AWprox's settings, network, Tor, I2P, packages, database and nginx, in the server's own terminal.
 * Everything it does is real. The startup console in the browser (public/js/os/console.js) looks alike, but changes only
 * the browser it runs in and never the server; whoever may change the server has a terminal on it.
 *
 *   npm run cli                              asks for commands (Tab completes, arrow up brings earlier ones back)
 *   npm run cli -- config set PORT 9000      does one thing and ends
 */
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const root = path.join(__dirname, '..');
const ENV = process.env.AWX_ENV_FILE || path.join(root, '.env'); // another file: tests
const envFile = require('../server/env-file');
const settings = require('../server/settings');
const packages = require('../server/packages');

const text = () => envFile.open(ENV);
const env = () => envFile.read(text());
const say = (...lines) => console.log(lines.join('\n'));
const table = (rows) => { const w = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length))); say(...rows.map((r) => r.map((c, i) => (i === r.length - 1 ? c : String(c).padEnd(w[i]))).join('  '))); };
const wrong = (message) => Object.assign(new Error(message), { plain: true });
const name = (s) => { const n = String(s || '').toUpperCase(); if (!settings.KNOWN.has(n)) throw wrong(`${s || 'That'} is not a setting. "config" lists them.`); return n; };
const shown = (n, value) => (settings.KNOWN.get(n).secret ? (value ? '(set, not shown)' : '(not set)') : value || `(empty${settings.KNOWN.get(n).def !== '' && settings.KNOWN.get(n).def !== undefined ? `: ${settings.KNOWN.get(n).def}` : ''})`);

/** Writes one setting into .env. The file as it was stays next to it as .env.bak. */
function write(n, value) {
  const before = text();
  const after = envFile.set(before, n, settings.clean(n, value));
  if (after === before) { say(`${n} is that already.`); return; }
  envFile.save(ENV, after);
  say(`${n} = ${shown(n, env()[n])}`, 'Restart AWprox to use it.');
}

/** The value .env.example has, or nothing: then AWprox uses its default. */
const original = (n) => { try { return envFile.read(fs.readFileSync(path.join(root, '.env.example'), 'utf8'))[n] || ''; } catch { return ''; } };

const config = (e = env()) => require('../server/config').loadConfig(e);
const answers = (host, port) => new Promise((resolve) => { const s = net.connect({ host, port, timeout: 3000 }, () => { s.destroy(); resolve(true); }).on('error', () => resolve(false)).on('timeout', () => { s.destroy(); resolve(false); }); });

/** Whether AWprox answers on this computer. Its certificate is for its public name, so here nobody checks it. */
const healthy = (c) => new Promise((resolve) => {
  const req = require(c.tls ? 'node:https' : 'node:http').get({ host: '127.0.0.1', port: c.port, path: '/api/health', timeout: 3000, rejectUnauthorized: false }, (res) => { res.resume(); resolve(res.statusCode === 200); });
  req.on('error', () => resolve(false)).on('timeout', () => req.destroy());
});

/** npm itself, without a shell in between: nothing in a name can become a command. */
function npm(args) {
  const cli = [process.env.npm_execpath, path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'), path.join(path.dirname(process.execPath), '../lib/node_modules/npm/bin/npm-cli.js')].find((f) => f && f.endsWith('.js') && fs.existsSync(f));
  if (!cli) throw wrong('npm was not found next to Node.js. Start this console with: npm run cli');
  return new Promise((resolve, reject) => spawn(process.execPath, [cli, ...args], { cwd: root, stdio: 'inherit' }).on('error', reject).on('exit', (code) => (code ? reject(wrong(`npm ended with an error (${code}).`)) : resolve())));
}
/** express, @scope/name, express@5 or express@^5.3.0. Options are refused: they could point npm somewhere else. */
function packageSpec(s) {
  const m = /^(@?[^@]+)(?:@([\w.^~<>=*-]{1,40}))?$/.exec(s || '');
  if (!m || !packages.NAME.test(m[1])) throw wrong(`"${s || ''}" is not a package name. Examples: express, express@5.3.0`);
  return m[0];
}
let confirm = async () => { throw wrong('This changes the server. Add --yes at the end to do it.'); };

/** A network (Tor, I2P): how it is set, and whether it answers. */
async function network(key, value) {
  if (value !== undefined) return write(key, value === 'off' ? '' : value);
  const now = env()[key] || '';
  const [host, port] = now.split(':');
  return say(`${key} = ${now || '(empty: off)'}`, !now ? '' : now === 'npm' ? 'AWprox starts it by itself; the server log says when it is ready.' : `${now} ${(await answers(host, Number(port))) ? 'answers' : 'does not answer'}`);
}

const COMMANDS = {
  help: { about: 'help [command]: this list, or more about one', run: ([c]) => (COMMANDS[c] ? say(COMMANDS[c].about, ...(COMMANDS[c].more || [])) : table(Object.entries(COMMANDS).map(([k, v]) => [k, v.about.split(': ').slice(1).join(': ')]))) },
  status: {
    about: 'status: the server at a glance',
    async run() {
      const e = env();
      const bad = settings.problems(e);
      const rows = [['Settings', `${ENV.replace(root + path.sep, '')}, ${bad.length ? `${bad.length} to look at (config check)` : 'nothing wrong'}`]];
      let c = null;
      try { c = config(e); } catch (err) { rows.push(['', err.message]); }
      if (c) {
        const t0 = Date.now();
        const up = await healthy(c);
        rows.push(['AWprox', up ? `running on port ${c.port} (answered in ${Date.now() - t0} ms)` : `not running on port ${c.port}`]);
        const { ok, place, steps } = await require('../server/db/check').checkDatabase({ ...c, data: { ...c.data, waitMs: 0 } }, null);
        rows.push(['Database', `${place}: ${ok ? steps[0].detail : steps.find((s) => !s.ok).detail}`]);
        rows.push(['Tor', c.tor.npm ? 'from npm' : c.tor.socks ? `${c.tor.socks.host}:${c.tor.socks.port}` : 'off'], ['I2P', c.i2p.npm ? 'from npm' : c.i2p.sam ? `${c.i2p.sam.host}:${c.i2p.sam.port}` : 'off']);
        const pqc = (() => { try { return require('../server/pqc').createPqc(c.pqc.mode).info(); } catch (err) { return { active: 'no', reason: err.message }; } })();
        rows.push(['Key exchange', `${pqc.active}${pqc.reason ? ` (${pqc.reason})` : ''}`]);
      }
      const nginx = require('./nginx').installed();
      rows.push(['nginx', nginx ? `${nginx.version}, OpenSSL ${nginx.openssl || 'unknown'}` : 'not on this computer'], ['Node.js', `${process.version}, OpenSSL ${process.versions.openssl}`]);
      const disk = fs.statfsSync(root);
      rows.push(['Free disk', `${((disk.bavail * disk.bsize) / 1e9).toFixed(1)} GB`]);
      table(rows);
    },
  },
  config: {
    about: 'config [group | NAME | set | reset | check | new-secret]: the settings in .env',
    more: [`config                      every setting (groups: ${Object.keys(settings.GROUPS).join(', ')})`, 'config proxy                one group', 'config PORT                 one setting', 'config set PORT 9000        change it (checked first; .env.bak keeps the file as it was)', 'config reset PORT           back to what .env.example has', 'config check                look for mistakes', 'config new-secret SESSION_SECRET   a new random value, written but not shown'],
    async run([what, n, ...rest]) {
      if (what === 'set') return write(name(n), rest.join(' '));
      if (what === 'reset') return write(name(n), original(name(n)));
      if (what === 'check') { const bad = settings.problems(env()); return bad.length ? table(bad.map((p) => [p.name, p.problem])) : say('Nothing is wrong.'); }
      if (what === 'new-secret') {
        if (!['SESSION_SECRET', 'TURN_SECRET', 'ADMIN_API_KEY'].includes(name(n))) throw wrong('Only SESSION_SECRET, TURN_SECRET and ADMIN_API_KEY are random values.');
        if (env()[name(n)]) await confirm(`${name(n)} has a value. A new one ${name(n) === 'SESSION_SECRET' ? 'signs everybody out' : 'has to be changed wherever the old one is used'}.`);
        return write(name(n), crypto.randomBytes(48).toString('base64url'));
      }
      const e = env();
      if (what && !settings.GROUPS[what]) { const k = name(what); return say(`${k} = ${shown(k, e[k])}`, settings.KNOWN.get(k).help); }
      return table(settings.list(e, what).map((s) => [s.name, shown(s.name, e[s.name]), s.help]));
    },
  },
  net: {
    about: 'net: this computer\'s addresses, and where AWprox listens',
    async run() {
      const c = config();
      table([['Address', 'Kind', 'Network'], ...Object.entries(os.networkInterfaces()).flatMap(([k, list]) => list.map((a) => [a.address, a.internal ? 'this computer only' : a.family, k]))]);
      say('', `AWprox listens on ${c.host}:${c.port}${(await answers('127.0.0.1', c.port)) ? ' (something answers there)' : ' (nothing answers there now)'}`, `People use ${env().PUBLIC_URL || '(PUBLIC_URL is empty)'}${c.proxy.subdomain ? `, websites open at ${c.proxy.subdomain}.<your domain>` : ''}`, `TRUST_PROXY = ${c.trustProxy}`);
    },
  },
  proxy: { about: 'proxy [on | off]: the proxy browser as a whole', run: ([v]) => (v ? write('PROXY_ENABLED', v) : table(settings.list(env(), 'proxy').map((s) => [s.name, shown(s.name, env()[s.name]), s.help]))) },
  tor: { about: 'tor [npm | off | host:port]: browsing through Tor', run: ([v]) => network('TOR_SOCKS', v) },
  i2p: { about: 'i2p [npm | off | host:port]: browsing through I2P', run: ([v]) => network('I2P_SAM', v) },
  pqc: { about: 'pqc [hybrid | classical | pq]: post-quantum key exchange', run: ([v]) => (v ? write('PQC_MODE', v) : say(`PQC_MODE = ${env().PQC_MODE || 'hybrid'}`, `This Node.js ${require('../server/pqc').createPqc('hybrid').info().reason ? 'has no ML-KEM' : 'has ML-KEM'} (OpenSSL ${process.versions.openssl}). docs/PQC.md explains the modes.`)) },
  npm: {
    about: 'npm [list | newer | audit | about | install | remove | update | rebuild]: packages',
    more: ['npm list                  what AWprox asks for and what is installed', 'npm newer                 what has a newer version', 'npm audit                 known security problems', 'npm about express         what npm says about a package', 'npm install express@5     installs it and writes it into package.json', 'npm remove express', 'npm update [express]      within the versions package.json allows', 'npm rebuild better-sqlite3   after a new Node.js version'],
    async run([what = 'list', spec, ...rest]) {
      if (rest.length || /^-/.test(spec || '')) throw wrong('One package at a time, and no options.');
      if (what === 'list') return table(packages.installed(root).map((p) => [p.name, p.version || 'not installed', `asks for ${p.wanted}${p.dev ? ', development only' : ''}`]));
      if (what === 'newer') { const list = (await packages.newer(root)).filter((p) => p.latest && p.latest !== p.version); return list.length ? table(list.map((p) => [p.name, p.version || 'not installed', `newest ${p.latest}${/-/.test(p.latest) ? ' (a test version)' : ''}`])) : say('Everything is at its newest version.'); }
      if (what === 'audit') { const { packages: n, problems } = await packages.audit(root); return problems.length ? table(problems.map((p) => [p.severity, p.name, `${p.title} (${p.affected}) ${p.url}`])) : say(`No known security problems in ${n} packages.`); }
      if (what === 'about') { const p = await packages.about(spec); return say(`${p.name} ${p.version}`, p.description, `License ${p.license || 'unknown'}, needs Node.js ${p.node || '(not said)'}, ${(p.size / 1e6).toFixed(1)} MB`); }
      if (!['install', 'remove', 'update', 'rebuild'].includes(what)) throw wrong(`npm ${what} is not one of these. "help npm" shows them.`);
      const target = spec || what === 'install' || what === 'remove' ? packageSpec(spec) : '';
      await confirm(`npm ${what} ${target || '(all packages)'} changes the server's packages${what === 'install' ? ' and runs what the package does at its installation' : ''}.`);
      return npm([what, ...(target ? [target] : []), '--no-fund']);
    },
  },
  db: {
    about: 'db [address]: try the database in .env, or another one before you use it',
    async run([url]) {
      const c = config(url ? { ...env(), DATABASE_URL: settings.clean('DATABASE_URL', url) } : env());
      const { ok, place, steps } = await require('../server/db/check').checkDatabase({ ...c, data: { ...c.data, waitMs: 0 } }, null);
      say(place, ...steps.map((s) => `  [${s.ok ? ' ok ' : 'FAIL'}] ${s.label}: ${s.detail}`));
      if (!ok) process.exitCode = 1;
    },
  },
  nginx: {
    about: 'nginx [check]: the nginx configuration for this server, and what nginx says about it',
    run([what]) {
      const { render, installed, tryOut } = require('./nginx');
      const c = config();
      const here = installed();
      const domain = (() => { try { return new URL(c.publicUrl).hostname; } catch { return ''; } })();
      const out = render({ ...(domain.includes('.') && !net.isIP(domain) ? { domain } : {}), port: c.port, pqc: c.pqc.mode, ...(c.proxy.subdomain ? { web: c.proxy.subdomain } : {}), ...(here ? { version: here.version } : {}) });
      if (what !== 'check') return say(out);
      if (!here) throw wrong('nginx is not on this computer.');
      const { ok, said } = tryOut(out);
      if (!ok) process.exitCode = 1;
      return say(ok ? 'nginx accepts the configuration.' : 'nginx does not accept it:', said);
    },
  },
};

/** Splits a line into words; "double" and 'single' quotes keep a word together. */
const words = (line) => (line.match(/"[^"]*"|'[^']*'|\S+/g) || []).map((w) => w.replace(/^(["'])(.*)\1$/, '$2'));

async function run(line) {
  const [command, ...args] = words(line);
  if (!command) return;
  if (!Object.hasOwn(COMMANDS, command)) throw wrong(`${command} is not a command here. Type help.`);
  await COMMANDS[command].run(args);
}

function complete(line) {
  const parts = line.split(/\s+/);
  const last = parts.at(-1);
  const names = [...settings.KNOWN.keys()];
  const next = { config: [...Object.keys(settings.GROUPS), 'set', 'reset', 'check', 'new-secret', ...names], npm: ['list', 'newer', 'audit', 'about', 'install', 'remove', 'update', 'rebuild'], tor: ['npm', 'off'], i2p: ['npm', 'off'], pqc: ['hybrid', 'classical', 'pq'], proxy: ['on', 'off'], nginx: ['check'], help: Object.keys(COMMANDS) };
  const from = parts.length === 1 ? [...Object.keys(COMMANDS), 'exit'] : parts.length === 2 ? next[parts[0]] || [] : parts[0] === 'config' && parts.length === 3 ? names : [];
  return [from.filter((w) => w.startsWith(parts.length === 3 ? last.toUpperCase() : last)), last];
}

/** Whether a line may be remembered, for the arrow keys and in the file: only one that cannot hold a secret, not even with a mistake in it. */
function keeps(line) {
  const [command, ...rest] = words(line);
  if (!Object.hasOwn(COMMANDS, command || '') || (command === 'db' && rest.length) || /:\S*@/.test(line)) return false;
  if (command !== 'config') return true;
  const about = (w) => settings.KNOWN.get(String(w).toUpperCase());
  if (rest[0] === 'set') return Boolean(about(rest[1])) && !about(rest[1]).secret;
  return rest.every((w) => ['reset', 'check', 'new-secret'].includes(w) || Object.hasOwn(settings.GROUPS, w) || about(w)); // "config SESSION_SECRET abc" is a mistake with a secret in it
}

async function talk() {
  const file = path.join((() => { try { return config().dataDir; } catch { return path.join(root, 'data'); } })(), 'cli-history');
  let earlier = [];
  try { earlier = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean); } catch { /* the first time */ }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, completer: complete, history: earlier.reverse(), historySize: 200, removeHistoryDuplicates: true });
  confirm = (what) => new Promise((resolve, reject) => rl.question(`${what}\nType yes to do it: `, (a) => (a.trim() === 'yes' ? resolve() : reject(wrong('Nothing was changed.')))));
  rl.on('history', (list) => { for (let i = list.length - 1; i >= 0; i--) if (!keeps(list[i])) list.splice(i, 1); });
  say('AWprox server console. Everything here is real: it reads and changes this server.', 'help lists the commands, exit leaves.');
  rl.setPrompt('awprox> ');
  rl.prompt();
  for await (const line of rl) {
    if (/^\s*(?:exit|quit)\s*$/.test(line)) break;
    try { await run(line); } catch (err) { say(err.plain ? err.message : `That did not work: ${err.message}`); }
    rl.prompt();
  }
  if (rl.terminal) try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `${[...rl.history].reverse().join('\n')}\n`, { mode: 0o600 }); } catch { /* no history then */ }
  rl.close();
}

async function main() {
  const args = process.argv.slice(2);
  const yes = args.at(-1) === '--yes';
  if (yes) { args.pop(); confirm = async () => {}; }
  if (!args.length) return talk();
  if (!Object.hasOwn(COMMANDS, args[0])) throw wrong(`${args[0]} is not a command here. Try: npm run cli -- help`);
  return COMMANDS[args[0]].run(args.slice(1));
}

if (require.main === module) main().catch((err) => { console.error(err.message); process.exitCode = 1; });

module.exports = { COMMANDS, complete, words, keeps };
