'use strict';
/**
 * MySQL 8 and MariaDB (mysql2). They differ from SQLite and PostgreSQL in more than the address:
 *  - TEXT cannot be a key and has no plain default, so keys are VARCHAR and everything else LONGTEXT (TEXT ends at 64 KB)
 *  - `key` is a reserved word, a foreign key written behind a column is ignored without a word (MySQL 8), and there is no
 *    CREATE INDEX IF NOT EXISTS
 *  - every CREATE and ALTER saves by itself, so a change that was cut short is simply run again (see `again`)
 *  - without strict mode (XAMPP's default) text that is too long is cut off in silence
 */
const { parse } = require('./address');
const plain = require('./plain');

const TAKEN = 1062; // ER_DUP_ENTRY
const DEADLOCK = 1213; // ER_LOCK_DEADLOCK
const again = (err) => [1050, 1060, 1061].includes(err.errno); // the table, column or index is there already
// Both servers behave alike with these: nothing cut off in silence, backslash escapes on (the driver relies on them), and,
// as in PostgreSQL, a transaction sees what others have saved meanwhile.
const SESSION = ["SET SESSION sql_mode = 'STRICT_ALL_TABLES,NO_ENGINE_SUBSTITUTION'", 'SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED'];
const NEEDS = { MySQL: [8, 0, 13], MariaDB: [10, 2, 1] }; // the first with defaults for text columns

const quoteKey = (sql) => sql.replace(/\bkey\b/g, '`key`');
const ddl = (sql) => sql
  .replace(/\bTEXT\b((?: NOT NULL)?)(?: DEFAULT ('[^']*'))?/g, (_all, notNull, value) => `LONGTEXT${notNull}${value ? ` DEFAULT (${value})` : ''}`)
  .replace(/\bID\b/g, 'VARCHAR(255)')
  .replace(/^CREATE INDEX IF NOT EXISTS/, 'CREATE INDEX')
  .replace(/^(CREATE TABLE[\s\S]*\))\s*$/, '$1 ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin'); // _bin: "aB" and "ab" are two ids

/** `sslmode`, the same words as in a PostgreSQL address. The driver checks the name in the certificate only when asked to. */
const tlsFor = (sslmode) => (!sslmode || sslmode === 'disable' ? undefined : sslmode === 'no-verify' ? { rejectUnauthorized: false } : { rejectUnauthorized: true, verifyIdentity: true });

/**
 * MySQL 8 wants a password under a key it sends when somebody signs in. On this computer nobody can put another key in its place;
 * from any other computer the password goes over an encrypted connection (sslmode), or the driver refuses.
 */
const onThisComputer = (host) => /^(?:localhost|127(?:\.\d{1,3}){3}|::1)$/i.test(host);

function open({ databaseUrl }, log) {
  const mysql = require('mysql2/promise');
  const u = parse(databaseUrl);
  const database = decodeURIComponent(u.pathname.slice(1));
  const host = u.hostname.replace(/^\[|\]$/g, '') || 'localhost';
  const pool = mysql.createPool({
    host,
    port: Number(u.port) || 3306,
    user: decodeURIComponent(u.username),
    password: decodeURIComponent(u.password),
    database,
    charset: 'utf8mb4',
    decimalNumbers: true, // SUM() comes back as a number
    connectionLimit: 10,
    maxIdle: 2, // waiting connections are closed after half a minute, before a server that is short on them does it
    idleTimeout: 30_000,
    connectTimeout: 15_000,
    ssl: tlsFor(u.searchParams.get('sslmode')),
    allowPublicKeyRetrieval: onThisComputer(host),
  });
  pool.on('connection', (c) => { for (const sql of SESSION) c.query(sql, (err) => { if (err) { log?.error?.('[db] MySQL refused a session setting:', err.message); c.destroy(); } }); });

  const on = (conn) => {
    const query = async (sql, params) => {
      try { return (await conn.query(quoteKey(sql), plain(params)))[0]; } catch (err) { err.sql = sql; throw err; } // the driver puts the values into err.sql, and errors are logged
    };
    return {
      run: async (sql, params) => ({ changes: (await query(sql, params)).affectedRows }),
      get: async (sql, params) => (await query(sql, params))[0],
      all: query,
    };
  };

  return {
    dialect: 'mysql',
    async label() {
      const { v } = await on(pool).get('SELECT VERSION() AS v');
      const name = /mariadb/i.test(v) ? 'MariaDB' : 'MySQL';
      const have = v.match(/\d+/g).map(Number);
      const i = NEEDS[name].findIndex((n, k) => n !== have[k]);
      if (i >= 0 && have[i] < NEEDS[name][i]) throw Object.assign(new Error(`${name} ${v} is too old: AWprox needs MySQL 8.0.13 or MariaDB 10.2.1 or newer.`), { code: 'TOO_OLD' });
      return `${name} ${v.replace(/-mariadb.*/i, '')}`;
    },
    ...on(pool),
    async tx(fn) {
      for (let tries = 1; ; tries++) {
        const conn = await pool.getConnection();
        try {
          await conn.beginTransaction();
          const out = await fn(on(conn));
          await conn.commit();
          return out;
        } catch (err) {
          await conn.rollback().catch(() => {});
          if (tries >= 4 || err.errno !== DEADLOCK) throw err; // two that waited for each other: the server stopped this one, it may run again
        } finally {
          conn.release();
        }
      }
    },
    ddl,
    again,
    async exclusive(fn) {
      const conn = await pool.getConnection();
      const name = `awprox:${database}`.slice(0, 64);
      try {
        const [[{ got }]] = await conn.query('SELECT GET_LOCK(?, 60) AS got', [name]);
        if (got !== 1) throw new Error('Another AWprox server is still setting up this database. Try again in a minute.');
        return await fn();
      } finally {
        await conn.query('SELECT RELEASE_LOCK(?)', [name]).catch(() => {});
        conn.release();
      }
    },
    isDuplicate: (err) => err?.errno === TAKEN,
    /** The longest statement the server takes. Synced documents travel as one statement. */
    maxStatement: async () => (await on(pool).get('SELECT @@max_allowed_packet AS n')).n,
    close: () => pool.end(),
  };
}

module.exports = { open, ddl, tlsFor, onThisComputer };
