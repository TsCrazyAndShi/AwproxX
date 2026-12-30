'use strict';
/**
 * SQLite (better-sqlite3): the default, one file, nothing to set up.
 * One transaction runs at a time and other statements wait for it, so keep transactions short and do not await network
 * calls inside them.
 */
const fs = require('node:fs');
const path = require('node:path');

function open({ sqlitePath: file }) {
  const Database = require('better-sqlite3');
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
  const direct = {
    run: async (sql, params = []) => ({ changes: prep(sql).run(...params).changes }),
    get: async (sql, params = []) => prep(sql).get(...params),
    all: async (sql, params = []) => prep(sql).all(...params),
  };

  let tail = Promise.resolve();
  const queued = (fn) => {
    const result = tail.then(fn, fn);
    tail = result.then(() => undefined, () => undefined);
    return result;
  };

  return {
    dialect: 'sqlite',
    label: async () => `SQLite ${prep('SELECT sqlite_version() AS v').get().v}`,
    run: (sql, params) => queued(() => direct.run(sql, params)),
    get: (sql, params) => queued(() => direct.get(sql, params)),
    all: (sql, params) => queued(() => direct.all(sql, params)),
    tx: (fn) => queued(async () => {
      raw.exec('BEGIN IMMEDIATE');
      try {
        const out = await fn(direct);
        raw.exec('COMMIT');
        return out;
      } catch (err) {
        try { raw.exec('ROLLBACK'); } catch { /* already rolled back */ }
        throw err;
      }
    }),
    ddl: (sql) => sql.replace(/\bID\b/g, 'TEXT'),
    exclusive: (fn) => fn(), // BEGIN IMMEDIATE already keeps a second program out of a transaction
    isDuplicate: (err) => /^SQLITE_CONSTRAINT_(UNIQUE|PRIMARYKEY)$/.test(err?.code),
    close: async () => raw.close(),
  };
}

module.exports = { open };
