'use strict';
/**
 * Database access with one async API for SQLite (default, zero config), PostgreSQL and MySQL/MariaDB (DATABASE_URL).
 *
 *   await db.get('SELECT * FROM users WHERE id = ?', [id])
 *   await db.all(sql, params) / db.run(sql, params)
 *   await db.tx(async (t) => { await t.run(...); await t.get(...); })
 *   await db.upsert('site_settings', { key, value }, ['key'])
 *
 * SQL is written once, with ? placeholders; what differs between the servers is in their drivers (sqlite.js, postgres.js,
 * mysql.js). PostgreSQL and MySQL may run a transaction's function again after a deadlock, so it must only touch `t`.
 */
const { MIGRATIONS } = require('./schema');
const { explain, where } = require('./explain');
const { kindOf } = require('./address');

const DRIVERS = { sqlite: './sqlite', postgres: './postgres', mysql: './mysql' };
// A server that is still starting, for example when docker compose starts it together with AWprox.
const STARTING = new Set(['ECONNREFUSED', 'ECONNRESET', 'EAI_AGAIN', 'PROTOCOL_CONNECTION_LOST', '57P03']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The server's name and version once it answers. */
async function reach(driver, config, log) {
  const until = Date.now() + config.data.waitMs;
  for (let tries = 0; ; tries++) {
    try { return await driver.label(); } catch (err) {
      if (!STARTING.has(err.code) || Date.now() >= until) throw err;
      if (!tries) log?.warn?.(`[db] ${where(config)} does not answer yet (${err.code}). Waiting up to ${Math.round(config.data.waitMs / 1000)} s for it.`);
      await sleep(Math.min(1000, Math.max(0, until - Date.now())));
    }
  }
}

async function migrate(driver, log) {
  await driver.run(driver.ddl('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at BIGINT NOT NULL)'));
  for (const m of MIGRATIONS) {
    const applied = await driver.tx(async (t) => {
      if (await t.get('SELECT version FROM schema_version WHERE version = ?', [m.version])) return false;
      for (const statement of m.statements) await t.run(driver.ddl(statement)).catch((err) => { if (!driver.again?.(err)) throw err; });
      await t.run('INSERT INTO schema_version (version, name, applied_at) VALUES (?, ?, ?)', [m.version, m.name, Date.now()]);
      return true;
    });
    if (applied) log?.info?.(`[db] applied migration ${m.version} (${m.name})`);
  }
}

/** Opens the database and brings its tables up to date, or leaves them as they are (`look`). Throws an error that says in plain words what to do. */
async function openDatabase(settings, log, { look = false } = {}) {
  const config = { ...settings, data: { kind: kindOf(settings.data.databaseUrl), waitMs: 0, ...settings.data } };
  let driver;
  try {
    driver = require(DRIVERS[config.data.kind]).open(config.data, log);
    const label = await reach(driver, config, log);
    if (!look) await driver.exclusive(() => migrate(driver, log));
    log?.debug?.(`[db] ${label} at ${where(config)}`);
    const need = 2 * (config.sync?.maxItemBytes || 0); // quotes in a document take two characters in a statement
    const longest = (await driver.maxStatement?.()) ?? Infinity;
    if (longest < need) log?.warn?.(`[db] ${label} takes statements of ${(longest / 1048576).toFixed(1)} MB at most, so big synced notes will fail. Set max_allowed_packet=16M under [mysqld] in my.cnf (my.ini on Windows) and restart it.`);
    const { dialect, run, get, all, tx, isDuplicate } = driver;
    return {
      dialect, label, run, get, all, tx, isDuplicate,
      /** Writes a row, or replaces what the row with the same `keys` holds. Table and column names come from the code, never from a request. */
      upsert(table, row, keys) {
        const names = Object.keys(row);
        const rest = names.filter((n) => !keys.includes(n));
        const update = dialect === 'mysql' ? `ON DUPLICATE KEY UPDATE ${rest.map((n) => `${n} = VALUES(${n})`).join(', ')}` : `ON CONFLICT (${keys.join(', ')}) DO UPDATE SET ${rest.map((n) => `${n} = excluded.${n}`).join(', ')}`;
        return run(`INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')}) ${update}`, Object.values(row));
      },
      close: () => driver.close(),
    };
  } catch (err) {
    await driver?.close().catch(() => {});
    throw Object.assign(new Error(explain(err, config), { cause: err }), { code: err.code, plain: true });
  }
}

module.exports = { openDatabase };
