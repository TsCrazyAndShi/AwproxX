'use strict';
/**
 * Tries a database for real: connects, looks at the tables, writes and reads something and takes it back. Nothing of it
 * stays: tables are made and brought up to date only when AWprox starts. Used by `npm run db:check`, `npm run cli` and the
 * owner's `db` in the startup console.
 */
const fs = require('node:fs');
const path = require('node:path');
const { openDatabase } = require('./index');
const { explain, where } = require('./explain');
const { MIGRATIONS } = require('./schema');

const TABLES = ['users', 'sessions', 'conversations', 'messages', 'user_data', 'updates', 'audit_log'];
const NAME = 'awprox:db-check';
const noTable = (err) => err?.code === '42P01' || err?.errno === 1146 || /no such table/.test(err?.message);

/** The steps on an open database. `advice` turns an error into words that say what to do. */
async function tryOut(db, advice = (err) => err.message) {
  const steps = [];
  const step = async (label, fn) => {
    const t0 = performance.now();
    const add = (ok, detail) => steps.push({ ok, label, detail, ms: Math.round(performance.now() - t0) });
    try { add(true, await fn()); } catch (err) { add(false, advice(err)); }
  };
  let missing = [];
  await step('Answers', async () => { await db.get('SELECT 1 AS x'); return db.label; });
  await step('Tables', async () => {
    const have = (await db.all('SELECT version FROM schema_version').catch((err) => { if (noTable(err)) return []; throw err; })).map((r) => r.version);
    missing = MIGRATIONS.filter((m) => !have.includes(m.version));
    if (!have.length) return 'none yet, AWprox makes them at its first start';
    return missing.length ? `version ${Math.max(...have)}, ${missing.length} more change${missing.length === 1 ? '' : 's'} at the next start: ${missing.map((m) => m.name).join(', ')}` : `up to date (version ${Math.max(...have)})`;
  });
  if (missing.length) { // what the next start needs: the right to make tables. The rest needs all of them
    await step('May make tables', async () => { await db.run('CREATE TABLE awprox_db_check (x INTEGER)'); await db.run('DROP TABLE awprox_db_check'); return 'yes'; });
    return steps;
  }
  await step('Rows', async () => (await Promise.all(TABLES.map(async (t) => `${t} ${(await db.get(`SELECT COUNT(*) AS n FROM ${t}`)).n}`))).join(', '));
  await step('Writes and reads', async () => {
    const text = `"quotes", 'quotes', \\ and 👋 ${'x'.repeat(200_000)}`;
    const undo = new Error('undo');
    let same = false;
    await db.tx(async (t) => {
      await t.run('INSERT INTO site_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)', [NAME, text, Date.now(), 'check']);
      same = (await t.get('SELECT value FROM site_settings WHERE key = ?', [NAME])).value === text;
      throw undo; // nothing of the check stays
    }).catch((err) => { if (err !== undo) throw err; });
    if (!same) throw new Error('a text came back changed');
    if (await db.get('SELECT 1 AS x FROM site_settings WHERE key = ?', [NAME])) throw new Error('a cancelled change was saved');
    return '200 KB of text with emoji came back the same, and a cancelled change left nothing';
  });
  return steps;
}

/** A SQLite file that AWprox has not made yet: whether it could. */
function noFile(folder) {
  let up = folder;
  while (!fs.existsSync(up) && path.dirname(up) !== up) up = path.dirname(up);
  const step = { label: 'Opens', ms: 0 };
  try { fs.accessSync(up, fs.constants.W_OK); } catch (err) { return { ok: false, steps: [{ ...step, ok: false, detail: `there is no file yet, and this account may not make one in ${up} (${err.code})` }] }; }
  return { ok: true, steps: [{ ...step, ok: true, detail: 'there is no file yet, AWprox makes it at its first start' }] };
}

/** Opens the database of `config`, tries it and closes it. */
async function checkDatabase(config, log) {
  const place = `${config.data.kind} at ${where(config)}`;
  const t0 = performance.now();
  if (config.data.kind === 'sqlite' && !fs.existsSync(config.data.sqlitePath)) return { place, ...noFile(path.dirname(config.data.sqlitePath)) }; // opening it would make it
  let db;
  try { db = await openDatabase(config, log, { look: true }); } catch (err) { return { ok: false, place, steps: [{ ok: false, label: 'Opens', detail: err.message, ms: Math.round(performance.now() - t0) }] }; }
  try {
    const steps = await tryOut(db, (err) => (err.code || err.errno ? explain(err, config) : err.message));
    return { ok: steps.every((s) => s.ok), place, steps };
  } finally { await db.close(); }
}

module.exports = { checkDatabase, tryOut };
