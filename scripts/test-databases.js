#!/usr/bin/env node
'use strict';
/*
 * Runs the server's tests on every database there is: SQLite, PostgreSQL and MySQL/MariaDB, on real servers
 * (test/db-servers.js says where they come from). All three run at the same time.
 *   npm run test:databases
 */
const { spawn } = require('node:child_process');
const path = require('node:path');
const servers = require('../test/db-servers');

const root = path.join(__dirname, '..');
// Every test file that stores something through the server and needs no browser.
const FILES = ['ai', 'api-keys', 'app', 'auth', 'behind-nginx', 'chat', 'home-messages', 'ide', 'live-events', 'roles', 'seasonal', 'staff-controls', 'staff-panel', 'staff-user-tools', 'sync', 'updates', 'user-tags'].map((f) => `test/${f}.test.js`);

function run(name, url) {
  return new Promise((resolve) => {
    let out = '';
    const child = spawn(process.execPath, ['--test', '--test-concurrency=2', '--test-reporter=tap', ...FILES], { cwd: root, env: { ...process.env, TEST_DATABASE_URL: url } });
    for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { out += d; });
    child.on('exit', (code) => {
      const n = (k) => Number(new RegExp(`^# ${k} (\\d+)`, 'm').exec(out)?.[1] || 0);
      console.log(`${code ? 'FAIL' : ' ok '} ${name}: ${n('pass')} of ${n('tests')} passed`);
      if (code) console.log(out.split('\n').filter((l) => /^\s*not ok /.test(l)).join('\n'));
      resolve(code || 0);
    });
  });
}

(async () => {
  const started = [];
  const jobs = [run('SQLite', '')];
  for (const [name, kind] of [['PostgreSQL', 'postgres'], ['MySQL or MariaDB', 'mysql']]) {
    const server = await servers[kind]();
    if (server.skip) { console.log(`skip ${name}: ${server.skip}`); continue; }
    started.push(server);
    jobs.push(run(name, server.url));
  }
  const failed = (await Promise.all(jobs)).filter(Boolean).length;
  await Promise.all(started.map((s) => s.stop()));
  process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
