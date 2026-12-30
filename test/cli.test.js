'use strict';
/** The server console (scripts/cli.js): it changes .env only when the value is right, keeps the old file, and shows no secret. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { complete, keeps, words } = require('../scripts/cli');

const FIRST = '# my server\nPORT=8080\nSESSION_SECRET=sEcret-value\nMAIL_FROM=AWprox X <a@b.c>\n';

function bench(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'awx-cli-'));
  const file = path.join(dir, '.env');
  fs.writeFileSync(file, `${FIRST}DATA_DIR=${dir.replaceAll('\\', '/')}\n`);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const run = (args, input) => { const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'cli.js'), ...args], { encoding: 'utf8', input, env: { ...process.env, AWX_ENV_FILE: file } }); return { out: r.stdout, err: r.stderr, status: r.status }; };
  return { dir, file, run, text: () => fs.readFileSync(file, 'utf8') };
}

test('a right value is written, and the file as it was stays next to it', (t) => {
  const { file, run, text } = bench(t);
  const before = text();
  assert.match(run(['config', 'set', 'port', '9000']).out, /PORT = 9000\nRestart/);
  assert.equal(text(), before.replace('PORT=8080', 'PORT=9000'));
  assert.equal(fs.readFileSync(`${file}.bak`, 'utf8'), before);
  run(['config', 'reset', 'PORT']);
  assert.equal(text(), before);
  assert.match(run(['tor', 'off']).out, /TOR_SOCKS = \(empty\)/);
  assert.match(text(), /\nTOR_SOCKS=\n$/);
});

test('a settings file that is there but cannot be read is never taken for an empty one', (t) => {
  // A folder of that name: whoever runs the test, reading it fails with something else than "there is no such file".
  const { dir, file, run } = bench(t);
  const kept = path.join(dir, 'kept');
  fs.renameSync(file, kept);
  fs.mkdirSync(file);
  for (const args of [['config', 'set', 'PORT', '9000'], ['config', 'check'], ['config'], ['status']]) {
    const r = run(args);
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.err, /is there but cannot be read \(E\w+\)/, args.join(' '));
  }
  assert.ok(fs.statSync(file).isDirectory(), 'it is still what it was');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['.env', 'kept'], 'and nothing was written next to it');
  // Nor do AWprox and its tools start without their settings: they would open another database and answer in development mode.
  for (const script of ['cloud-server.js', 'scripts/db-check.js', 'scripts/set-role.js']) {
    const r = spawnSync(process.execPath, [path.join(__dirname, '..', script), 'olive', 'owner'], { cwd: dir, encoding: 'utf8', timeout: 20_000, env: { ...process.env, DATA_DIR: path.join(dir, 'data'), PORT: '0' } });
    assert.equal(r.status, 1, script);
    assert.match(r.stderr, /is there but cannot be read/, script);
    assert.doesNotMatch(r.stderr, /\n\s+at /, script);
  }
  assert.equal(fs.existsSync(path.join(dir, 'data')), false, 'no database was made');
});

test('without a settings file one is made, and an existing one keeps its rights', (t) => {
  const { file, run, text } = bench(t);
  if (process.platform !== 'win32') fs.chmodSync(file, 0o640);
  run(['config', 'set', 'PORT', '9000']);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(file).mode & 0o777, 0o640, 'the group may still read it');
    fs.renameSync(file, `${file}.real`); fs.symlinkSync(`${file}.real`, file);
    run(['config', 'set', 'PORT', '9001']);
    assert.ok(fs.lstatSync(file).isSymbolicLink(), 'a link stays a link');
    assert.match(fs.readFileSync(`${file}.real`, 'utf8'), /^PORT=9001$/m);
  }
  fs.rmSync(file);
  run(['config', 'set', 'PORT', '9000']);
  assert.equal(text(), 'PORT=9000\n');
});

test('npm run init-env fills in the keys, and leaves an existing file alone', (t) => {
  const { dir, file } = bench(t);
  const root = path.join(__dirname, '..');
  fs.rmSync(file);
  fs.mkdirSync(path.join(dir, 'scripts'));
  for (const f of ['scripts/init-env.js', '.env.example']) fs.copyFileSync(path.join(root, f), path.join(dir, f));
  const make = () => { assert.equal(spawnSync(process.execPath, [path.join(dir, 'scripts', 'init-env.js')], { encoding: 'utf8' }).status, 0); return fs.readFileSync(file, 'utf8'); };
  const text = make();
  const env = require('../server/env-file').read(text);
  for (const name of ['SESSION_SECRET', 'TURN_SECRET']) assert.ok(env[name].length >= 40, name);
  assert.deepEqual(require('../server/settings').problems({ ...env, NODE_ENV: 'production', PUBLIC_URL: 'https://example.com' }), []);
  assert.equal(make(), text);
});

test('git and Docker leave the copies of the settings alone too', () => {
  const root = path.join(__dirname, '..');
  const ignored = (name) => spawnSync('git', ['check-ignore', '-q', name], { cwd: root }).status === 0;
  if (spawnSync('git', ['rev-parse'], { cwd: root }).status === 0) assert.deepEqual(['.env', '.env.bak', '.env.new', '.env.example'].map(ignored), [true, true, true, false]);
  assert.match(fs.readFileSync(path.join(root, '.dockerignore'), 'utf8'), /^\.env\*$/m);
});

test('both Docker files start the same app, need a password and name no setting that is not one', () => {
  const [pg, my] = ['docker-compose.yml', 'docker-compose.mysql.yml'].map((f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replaceAll('\r', ''));
  const app = (text) => /\n {2}app:\n[\s\S]*?\n\n/.exec(text)[0].split('\n').filter((l) => !/DATABASE_URL|depends_on/.test(l)).join('\n');
  assert.equal(app(pg), app(my));
  assert.match(pg, /DATABASE_URL: postgres:\/\/awprox:\$\{POSTGRES_PASSWORD:\?[^}]+\}@postgres:5432\/awprox/);
  assert.match(my, /DATABASE_URL: mysql:\/\/awprox:\$\{MYSQL_PASSWORD:\?[^}]+\}@mysql:3306\/awprox\?sslmode=no-verify /, 'MySQL 8 wants encryption from another computer, and a container is one');
  assert.doesNotMatch(my, /POSTGRES|postgres/);
  assert.deepEqual(require('../server/settings').problems({ POSTGRES_PASSWORD: 'x', MYSQL_PASSWORD: 'x' }), []);
});

test('a wrong value changes nothing', (t) => {
  const { run, text, file } = bench(t);
  const before = text();
  for (const args of [['config', 'set', 'PORT', '99999'], ['config', 'set', 'PROT', '1'], ['tor', 'somewhere'], ['pqc', 'max'], ['proxy', 'perhaps'], ['config', 'set', 'PATH', '/tmp'], ['config', 'set', 'SCRYPT_N', '50000'], ['constructor']]) {
    const r = run(args);
    assert.equal(r.status, 1, args.join(' '));
    assert.ok(r.err.length > 10 && !/\n\s+at /.test(r.err), `${args.join(' ')} is explained: ${r.err}`);
  }
  assert.equal(text(), before);
  assert.equal(fs.existsSync(`${file}.bak`), false);
});

test('secrets are made and used, never shown', (t) => {
  const { run, text } = bench(t);
  for (const args of [['config'], ['config', 'accounts'], ['config', 'SESSION_SECRET'], ['config', 'check'], ['status']]) assert.doesNotMatch(Object.values(run(args)).join('\n'), /sEcret/, args.join(' '));
  const made = run(['config', 'new-secret', 'TURN_SECRET']);
  const value = /TURN_SECRET=(\S{40,})/.exec(text())[1];
  assert.ok(!made.out.includes(value));
  assert.match(run(['config', 'new-secret', 'SESSION_SECRET']).err, /--yes/, 'one that is in use only after a yes');
  assert.match(text(), /sEcret-value/);
  run(['config', 'new-secret', 'SESSION_SECRET', '--yes']);
  assert.doesNotMatch(text(), /sEcret-value/);
  for (const line of ['config set SESSION_SECRET abc', 'config set openrouter_api_key abc', 'db mysql://root:pw@localhost/x', 'config set SESSION_SECRET=abc', 'config set SESSION_SECERT abc', 'cofnig set SESSION_SECERT abc', 'db postgres://u:pa/ss@host/db', 'config set "SMTP_URL" smtp://u:p@h', 'config SESSION_SECRET=abc', 'config SESSION_SECRET abc', 'config new-secret TURN_SECRET abc', 'config set PUBLIC_URL https://u:p@h']) assert.equal(keeps(line), false, line);
  for (const line of ['config set PORT 1', 'npm about express', 'db', 'config set PUBLIC_URL https://example.com', 'config new-secret TURN_SECRET', 'config check', 'config proxy', 'config set MAIL_FROM "A <a@b.c>"', 'npm install express@5', 'help']) assert.equal(keeps(line), true, line);
});

test('npm gets one real package name, no options, and only after a yes', (t) => {
  const { run } = bench(t);
  for (const args of [['install'], ['install', '--registry=http://evil.example'], ['install', 'express', '--force'], ['install', '../x'], ['install', 'a;b'], ['install', 'https://evil.example/x.tgz'], ['install', 'express@http://evil.example'], ['run', 'x'], ['exec', 'x']]) assert.equal(run(['npm', ...args]).status, 1, args.join(' '));
  assert.match(run(['npm', 'install', 'express@5.3.0']).err, /--yes/);
  assert.match(run(['npm']).out, /^express +\d/m);
});

test('status only looks: no database is made, and AWprox with a certificate of its own counts as running', async (t) => {
  const { dir, file, run } = bench(t);
  assert.match(run(['status']).out, /Database +sqlite at .*there is no file yet/);
  assert.equal(fs.existsSync(path.join(dir, 'awprox.db')), false);
  const { selfSigned } = require('../scripts/self-signed');
  const { key, cert } = selfSigned();
  fs.writeFileSync(path.join(dir, 'key.pem'), key); fs.writeFileSync(path.join(dir, 'cert.pem'), cert);
  const { spawn } = require('node:child_process');
  // In a process of its own: run() blocks this one.
  const child = spawn(process.execPath, ['-e', `const fs=require('fs');const s=require('https').createServer({key:fs.readFileSync('key.pem'),cert:fs.readFileSync('cert.pem')},(q,r)=>r.end('{"ok":true}')).listen(0,'127.0.0.1',()=>console.log(s.address().port))`], { cwd: dir, stdio: ['ignore', 'pipe', 'inherit'] });
  const gone = new Promise((r) => { child.once('exit', r); });
  try {
    const port = await new Promise((r) => { child.stdout.once('data', (d) => r(String(d).trim())); });
    const here = dir.replaceAll('\\', '/');
    fs.writeFileSync(file, `PORT=${port}\nDATA_DIR=${here}\nTLS_KEY_FILE=${here}/key.pem\nTLS_CERT_FILE=${here}/cert.pem\n`);
    assert.match(run(['status']).out, new RegExp(`AWprox +running on port ${port}`));
  } finally { child.kill(); await gone; } // before its folder goes
});

test('it also talks: several lines, a mistake does not end it', (t) => {
  const { run, text } = bench(t);
  const { out, status } = run([], 'config PORT\nnonsense\nconfig set PORT 7000\nexit\n');
  assert.equal(status, 0);
  assert.match(out, /PORT = 8080/);
  assert.match(out, /nonsense is not a command/);
  assert.match(text(), /PORT=7000/);
});

test('Tab completes commands, their words and setting names', () => {
  assert.deepEqual(complete('conf')[0], ['config']);
  assert.deepEqual(complete('npm in')[0], ['install']);
  assert.deepEqual(complete('config set tor_')[0], ['TOR_SOCKS']);
  assert.deepEqual(words('config set MAIL_FROM "A b <c>"'), ['config', 'set', 'MAIL_FROM', 'A b <c>']);
});
