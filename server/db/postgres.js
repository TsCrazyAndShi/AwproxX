'use strict';
/** PostgreSQL (pg). SQL is written with ? placeholders; this driver turns them into $1, $2, ... */

const plain = require('./plain');

const RETRY = new Set(['40P01', '40001']); // deadlock, serialization failure: the same transaction may simply run again
const LOCK = 0x61777078; // "awpx": two servers starting on one database set it up one after the other

function open({ databaseUrl }, log) {
  const pg = require('pg');
  // COUNT (BIGINT) and SUM of BIGINT (NUMERIC) come back as text by default; ours are times and sizes, which fit a number.
  for (const type of [20, 1700]) pg.types.setTypeParser(type, Number);
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 10, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 15_000 });
  pool.on('error', (err) => log?.error?.('[db] a waiting PostgreSQL connection broke:', err.message));
  pool.on('connect', (client) => client.on('error', () => {})); // one that breaks inside a transaction: its next statement fails. Without a listener Node would end the server

  const numbered = new Map();
  const convert = (sql) => {
    let out = numbered.get(sql);
    if (!out) {
      let i = 0;
      out = sql.replace(/\?/g, () => `$${++i}`);
      if (numbered.size > 500) numbered.clear();
      numbered.set(sql, out);
    }
    return out;
  };
  const on = (client) => {
    const query = async (sql, params) => {
      try { return await client.query(convert(sql), plain(params)); } catch (err) { err.sql = sql; throw err; }
    };
    return {
      run: async (sql, params) => ({ changes: (await query(sql, params)).rowCount }),
      get: async (sql, params) => (await query(sql, params)).rows[0],
      all: async (sql, params) => (await query(sql, params)).rows,
    };
  };

  async function tx(fn) {
    for (let tries = 1; ; tries++) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const out = await fn(on(client));
        await client.query('COMMIT');
        return out;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        if (tries >= 4 || !RETRY.has(err.code)) throw err;
      } finally {
        client.release();
      }
    }
  }

  // "C": ids sort by their characters' codes, as in JavaScript; a language's own order puts "a-b", "ab" and "aB" elsewhere.
  // A database made before this keeps its own order for tables that come later: PostgreSQL refuses to join two orders.
  let idType = 'TEXT COLLATE "C"';
  return {
    dialect: 'postgres',
    label: async () => `PostgreSQL ${(await pool.query('SHOW server_version')).rows[0].server_version}`,
    ...on(pool),
    tx,
    ddl: (sql) => sql.replace(/\bID\b/g, idType),
    exclusive: (fn) => tx(async (t) => {
      await t.all('SELECT pg_advisory_xact_lock(?)', [LOCK]);
      const made = await t.get("SELECT collation_name AS c FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'users' AND column_name = 'id'");
      if (made && made.c !== 'C') idType = 'TEXT';
      return fn();
    }),
    isDuplicate: (err) => err?.code === '23505',
    close: () => pool.end(),
  };
}

module.exports = { open };
