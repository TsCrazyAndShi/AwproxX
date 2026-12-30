'use strict';
/**
 * Real database servers for the tests. PostgreSQL and MySQL/MariaDB are never assumed to behave alike, so test/db.test.js
 * runs the same checks on each server it can get:
 *
 *   1. an address you give: TEST_POSTGRES_URL=postgres://user:pass@host:5432/postgres, TEST_MYSQL_URL=mysql://root:pass@host:3306/
 *   2. or the server program found on this computer (PG_BIN / MYSQL_BIN name its folder), started on an empty temporary
 *      folder and a free port. PostgreSQL without installing it: npm install --no-save @embedded-postgres/windows-x64@18
 *      (or linux-x64, darwin-arm64). XAMPP's MariaDB is found by itself.
 *
 * Whoever has neither gets the reason instead of a server, and the test says that it was skipped.
 */
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');

const EXE = process.platform === 'win32' ? '.exe' : '';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (file, args) => new Promise((resolve, reject) => execFile(file, args, { timeout: 120_000, windowsHide: true }, (err, out, errOut) => (err ? reject(new Error(`${path.basename(file)}: ${errOut || err.message}`)) : resolve(out))));
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
/** The first folder that holds `program`. */
const find = (program, folders) => folders.filter(Boolean).find((d) => fs.existsSync(path.join(d, program + EXE)));
const onPath = (process.env.PATH || '').split(path.delimiter);
const versions = (dir, rest) => { try { return fs.readdirSync(dir).sort().reverse().map((v) => path.join(dir, v, rest)); } catch { return []; } };

/** Starts a server program and waits until something answers on its port. */
async function boot(file, args, port, dir) {
  const child = spawn(file, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  let said = '';
  child.stderr.on('data', (d) => { said = (said + d).slice(-2000); });
  const answers = () => new Promise((resolve) => { const s = net.connect(port, '127.0.0.1', () => { s.destroy(); resolve(true); }).on('error', () => resolve(false)); });
  for (let i = 0; !(await answers()); i++) {
    if (child.exitCode !== null || i > 240) { child.kill(); throw new Error(`${path.basename(file)} did not start: ${said}`); }
    await sleep(250);
  }
  return async () => {
    const gone = new Promise((r) => child.once('exit', r));
    child.kill();
    await gone;
    for (let i = 0; i < 20; i++) { try { fs.rmSync(dir, { recursive: true, force: true }); return; } catch { await sleep(250); } } // Windows lets go of the files a moment later
  };
}

async function postgres() {
  if (process.env.TEST_POSTGRES_URL) return { url: process.env.TEST_POSTGRES_URL, stop: async () => {} };
  const packaged = path.join(__dirname, '..', 'node_modules', '@embedded-postgres', `${process.platform === 'win32' ? 'windows' : process.platform}-${process.arch}`, 'native', 'bin');
  const bin = find('initdb', [process.env.PG_BIN, packaged, ...onPath, ...versions('/usr/lib/postgresql', 'bin'), ...versions('C:/Program Files/PostgreSQL', 'bin')]);
  if (!bin) return { skip: 'no PostgreSQL here (set TEST_POSTGRES_URL or PG_BIN, see test/db-servers.js)' };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awx-pg-'));
  const pw = path.join(dir, 'pw');
  fs.writeFileSync(pw, 'test-only');
  // --icu-locale: ordered as a normal English server orders text, not byte by byte, because that is what people run.
  await run(path.join(bin, `initdb${EXE}`), ['-D', path.join(dir, 'data'), '-U', 'postgres', `--pwfile=${pw}`, '-A', 'scram-sha-256', '-E', 'UTF8', '--locale-provider=icu', '--icu-locale=en-US', '--no-sync', '--no-instructions']);
  const port = await freePort();
  const stop = await boot(path.join(bin, `postgres${EXE}`), ['-D', path.join(dir, 'data'), '-p', String(port), '-c', 'listen_addresses=127.0.0.1', '-c', 'fsync=off'], port, dir);
  const url = `postgres://postgres:test-only@127.0.0.1:${port}/postgres`;
  for (let i = 0; i < 40; i++) { try { await statement(url, 'SELECT 1'); break; } catch (err) { if (err.code !== '57P03') throw err; await sleep(250); } } // its port is open a moment before it takes queries
  return { url, stop };
}

async function mysql() {
  if (process.env.TEST_MYSQL_URL) return { url: process.env.TEST_MYSQL_URL, stop: async () => {} };
  const folders = [process.env.MYSQL_BIN, ...onPath, 'C:/xampp/mysql/bin', '/usr/sbin', '/usr/local/mysql/bin', ...versions('C:/Program Files/MySQL', 'bin')];
  const bin = find('mysqld', folders) || find('mariadbd', folders);
  if (!bin) return { skip: 'no MySQL or MariaDB here (set TEST_MYSQL_URL or MYSQL_BIN, see test/db-servers.js)' };
  const server = path.join(bin, (fs.existsSync(path.join(bin, `mysqld${EXE}`)) ? 'mysqld' : 'mariadbd') + EXE);
  const maria = /mariadb/i.test(await run(server, ['--no-defaults', '--version']));
  const base = path.dirname(bin);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awx-my-'));
  const data = path.join(dir, 'data').replaceAll('\\', '/');
  if (!maria) await run(server, ['--no-defaults', '--initialize-insecure', `--datadir=${data}`]);
  else if (EXE) { fs.mkdirSync(data); await run(path.join(bin, 'mysql_install_db.exe'), [`--datadir=${data}`, '--silent']); }
  else await run(find('mariadb-install-db', [bin, '/usr/bin', path.join(base, 'scripts')]) + '/mariadb-install-db', ['--no-defaults', `--datadir=${data}`, '--auth-root-authentication-method=normal', '--skip-test-db']);
  const port = await freePort();
  const stop = await boot(server, ['--no-defaults', `--datadir=${data}`, `--port=${port}`, '--bind-address=127.0.0.1', ...(EXE ? ['--console'] : [`--socket=${dir}/s`]), ...(maria ? [] : ['--mysqlx=OFF', ...(EXE ? ['--no-monitor'] : [])])], port, dir); // for Windows MySQL starts a second process, which kill() would leave running
  // A normal account with a password, as people have: MySQL 8 signs those in differently from a root without one.
  const root = `mysql://root@127.0.0.1:${port}/`;
  for (const sql of ["CREATE USER 'tester'@'%' IDENTIFIED BY 'p@ss#w/rd'", "GRANT ALL ON *.* TO 'tester'@'%'"]) await statement(root, sql);
  return { url: root.replace('root', 'tester:p%40ss%23w%2Frd'), stop };
}

/** Runs one statement on the server itself, outside AWprox. */
async function statement(url, sql) {
  if (/^postgres/.test(url)) {
    const { Client } = require('pg');
    const c = new Client(url);
    await c.connect();
    try { return (await c.query(sql)).rows; } finally { await c.end(); }
  }
  const c = await require('mysql2/promise').createConnection({ uri: url, allowPublicKeyRetrieval: true });
  try { return (await c.query(sql))[0]; } finally { await c.end(); }
}

/** An empty database on that server: { url, drop() }. */
let made = 0;
async function freshDatabase(server) {
  const name = `awx_test_${process.pid}_${Date.now().toString(36)}_${++made}`;
  await statement(server, `CREATE DATABASE ${name}`);
  const url = new URL(server);
  url.pathname = `/${name}`;
  return { name, url: url.href, drop: () => statement(server, `DROP DATABASE IF EXISTS ${name}${/^postgres/.test(server) ? ' WITH (FORCE)' : ''}`) };
}

module.exports = { postgres, mysql, statement, freshDatabase, boot, freePort };
