'use strict';
/**
 * Database access with one async API for SQLite (default, zero config) and PostgreSQL (DATABASE_URL).
 *
 *   await db.get('SELECT * FROM users WHERE id = ?', [id])
 *   await db.all(sql, params) / db.run(sql, params)
 *   await db.tx(async (t) => { await t.run(...); await t.get(...); })
 *
 * SQL is written with ? placeholders; the PostgreSQL driver rewrites them to $1, $2, ...
 * SQLite runs one transaction at a time and other statements wait for it, so keep transactions short
 * and do not await network calls inside them.
 */
const fs = require('node:fs');
const path = require('node:path');
const { MIGRATIONS } = require('./schema');

class Mutex {
  constructor() {
    this.tail = Promise.resolve();
  }

  run(fn) {
    const result = this.tail.then(fn, fn);
    this.tail = result.then(() => undefined, () => undefined);
    return result;
  }
}

function openSqlite(file, log) {
  let Database;
  try {
    Database = require('better-sqlite3');
  } catch (err) {
    throw new Error(`SQLite driver not installed (npm install better-sqlite3): ${err.message}`);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const raw = new Database(file);
  raw.pragma('journal_mode = WAL');
  raw.pragma('synchronous = NORMAL');
  raw.pragma('foreign_keys = ON');
  raw.pragma('busy_timeout = 5000');
  const cache = new Map();
  const prep = (sql) => {
    let s = cache.get(sql);
    if (!s) {
      s = raw.prepare(sql);
      if (cache.size > 300) cache.clear();
      cache.set(sql, s);
    }
    return s;
  };
  const driver = {
    dialect: 'sqlite',
    run: (sql, params = []) => ({ changes: prep(sql).run(...params).changes }),
    get: (sql, params = []) => prep(sql).get(...params),
    all: (sql, params = []) => prep(sql).all(...params),
    exec: (sql) => raw.exec(sql),
    begin: () => raw.exec('BEGIN IMMEDIATE'),
    commit: () => raw.exec('COMMIT'),
    rollback: () => { try { raw.exec('ROLLBACK'); } catch { /* already rolled back */ } },
    close: () => raw.close(),
  };
  log?.debug?.(`[db] SQLite at ${file}`);
  return driver;
}

function openPostgres(url, log) {
  let pg;
  try {
    pg = require('pg');
  } catch (err) {
    throw new Error(`PostgreSQL driver not installed (npm install pg): ${err.message}`);
  }
  // BIGINT comes back as string by default; our values are millisecond timestamps that fit in a double.
  pg.types.setTypeParser(20, (v) => Number(v));
  const pool = new pg.Pool({ connectionString: url, max: 10, idleTimeoutMillis: 30_000 });
  pool.on('error', (err) => log?.error?.('[db] idle client error', err.message));
  const convert = (sql) => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };
  const exec = (client) => ({
    run: async (sql, params = []) => ({ changes: (await client.query(convert(sql), params)).rowCount }),
    get: async (sql, params = []) => (await client.query(convert(sql), params)).rows[0],
    all: async (sql, params = []) => (await client.query(convert(sql), params)).rows,
    exec: async (sql) => { await client.query(sql); },
  });
  log?.debug?.('[db] PostgreSQL pool ready');
  return {
    dialect: 'postgres',
    pool,
    ...exec(pool),
    async withClient(fn) {
      const client = await pool.connect();
      try {
        return await fn(exec(client), client);
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

async function openDatabase(config, log) {
  const url = config.data.databaseUrl;
  const driver = url && /^postgres(ql)?:\/\//i.test(url) ? openPostgres(url, log) : openSqlite(config.data.sqlitePath, log);
  const lock = new Mutex();
  const isSqlite = driver.dialect === 'sqlite';

  const db = {
    dialect: driver.dialect,
    run: (sql, params) => (isSqlite ? lock.run(async () => driver.run(sql, params)) : driver.run(sql, params)),
    get: (sql, params) => (isSqlite ? lock.run(async () => driver.get(sql, params)) : driver.get(sql, params)),
    all: (sql, params) => (isSqlite ? lock.run(async () => driver.all(sql, params)) : driver.all(sql, params)),
    exec: (sql) => (isSqlite ? lock.run(async () => driver.exec(sql)) : driver.exec(sql)),
    async tx(fn) {
      if (isSqlite) {
        return lock.run(async () => {
          driver.begin();
          try {
            const t = {
              run: async (sql, params) => driver.run(sql, params),
              get: async (sql, params) => driver.get(sql, params),
              all: async (sql, params) => driver.all(sql, params),
            };
            const out = await fn(t);
            driver.commit();
            return out;
          } catch (err) {
            driver.rollback();
            throw err;
          }
        });
      }
      return driver.withClient(async (t, client) => {
        await client.query('BEGIN');
        try {
          const out = await fn(t);
          await client.query('COMMIT');
          return out;
        } catch (err) {
          await client.query('ROLLBACK').catch(() => {});
          throw err;
        }
      });
    },
    close: () => driver.close(),
  };

  await db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at BIGINT NOT NULL)');
  const applied = new Set((await db.all('SELECT version FROM schema_version')).map((r) => Number(r.version)));
  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    await db.tx(async (t) => {
      for (const stmt of m.statements) await t.run(stmt);
      await t.run('INSERT INTO schema_version (version, name, applied_at) VALUES (?, ?, ?)', [m.version, m.name, Date.now()]);
    });
    log?.info?.(`[db] applied migration ${m.version} (${m.name})`);
  }
  return db;
}

module.exports = { openDatabase };
