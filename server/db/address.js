'use strict';
/** DATABASE_URL: which database it names, and its parts. Errors never repeat the address, because it holds the password. */

const KINDS = { 'postgres:': 'postgres', 'postgresql:': 'postgres', 'mysql:': 'mysql', 'mariadb:': 'mysql' };

/** The address as a URL. PostgreSQL also has addresses without a host (a socket file on the same computer). */
const parse = (url) => new URL(url.replace('@/', '@localhost/'));

/** 'sqlite' (an empty address), 'postgres' or 'mysql'. Anything else stops the server: it must never quietly use another database. */
function kindOf(url) {
  if (!url) return 'sqlite';
  const kind = KINDS[/^[a-z0-9+.-]+:/i.exec(url)?.[0].toLowerCase()];
  if (!kind) throw new Error('DATABASE_URL must begin with postgres:// or mysql:// (leave it empty to use SQLite).');
  let parts;
  try { parts = parse(url); } catch { throw new Error(`DATABASE_URL cannot be read. Write it as ${kind}://user:password@host/database, and in the password write @ as %40, : as %3A, / as %2F and # as %23.`); }
  if (kind === 'mysql') { // pg looks through its addresses itself, mysql2 does not
    if (parts.pathname.length < 2) throw new Error('DATABASE_URL has no database name at its end. Example: mysql://user:password@localhost:3306/awprox');
    const odd = [...parts.searchParams.keys()].find((k) => k !== 'sslmode');
    if (odd) throw new Error(`DATABASE_URL has "${odd}" at its end, which AWprox does not know. For an encrypted connection write ?sslmode=require.`);
  }
  return kind;
}

module.exports = { kindOf, parse };
