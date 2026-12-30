'use strict';
/** Database errors in plain words: what is wrong, and what to do about it. The password never appears in them. */
const { parse } = require('./address');

const USUAL = { postgres: ['PostgreSQL', 5432], mysql: ['MySQL', 3306] };

/** The database's address without the password. */
function where({ data }) {
  if (data.kind === 'sqlite') return data.sqlitePath;
  const u = parse(data.databaseUrl);
  return `${u.hostname}:${u.port || USUAL[data.kind][1]}${u.pathname}`;
}

function advice(err, { data }) {
  const code = err.code || '';
  const msg = String(err.message || '');
  if (/NODE_MODULE_VERSION|ERR_DLOPEN_FAILED/.test(code + msg)) return 'The SQLite module was built for another Node.js version. Run: npm rebuild better-sqlite3';
  if (code === 'MODULE_NOT_FOUND') return 'A package is missing. Run: npm install';
  if (data.kind === 'sqlite') {
    if (/CORRUPT|NOTADB/.test(code)) return 'The database file is damaged. Stop the server, keep a copy of the file, and put a backup in its place.';
    if (/READONLY|CANTOPEN|EACCES|EPERM/.test(code)) return 'The server may not write there. Give the account that runs it write access to that folder, or set DATA_DIR in .env.';
    if (/BUSY|LOCKED/.test(code)) return 'Another program has the file open. Close it (a second server, a database viewer) and start again.';
    if (/FULL|ENOSPC/.test(code)) return 'The disk is full.';
    return '';
  }
  const u = parse(data.databaseUrl);
  const user = decodeURIComponent(u.username);
  const db = decodeURIComponent(u.pathname.slice(1));
  const [name, port] = USUAL[data.kind];
  const mysql = data.kind === 'mysql';
  if (code === 'ECONNREFUSED') return `Nothing answers there. Is ${name} running? Its usual port is ${port}.`;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return `There is no computer called ${u.hostname}. Check the name in DATABASE_URL (inside Docker it is the service's name, outside it is usually localhost).`;
  if (/ETIMEDOUT|timeout/i.test(code + msg)) return `No answer. A firewall may be in the way, ${name} may only listen on its own computer, or something else has that port (the usual ones: PostgreSQL 5432, MySQL 3306).`;
  if (/HANDSHAKE_NO_SSL|does not support SSL/i.test(code + msg)) return 'The server has no encryption. Take sslmode out of DATABASE_URL.';
  if (/ALTNAME|altnames/.test(code + msg)) return `The connection is encrypted, but the server's certificate is for another name than ${u.hostname}. Put the name it is for into DATABASE_URL or, if you trust this server, ?sslmode=no-verify at the end.`;
  if (/SELF_SIGNED|self.signed|UNABLE_TO_(GET|VERIFY)|unable to (get|verify)|CERT_|certificate has expired|HANDSHAKE_SSL|ERR_TLS/.test(code + msg)) return 'The connection is encrypted, but the server\'s certificate is not from a known authority. If you trust this server, put ?sslmode=no-verify at the end of DATABASE_URL.';
  if (/no encryption|SSL (off|required)|SECURE_TRANSPORT|insecure transport/i.test(code + msg)) return 'The server only takes encrypted connections. Put ?sslmode=require at the end of DATABASE_URL.';
  if (code === 'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED') return 'From another computer MySQL 8 takes a password only over an encrypted connection. Put ?sslmode=require at the end of DATABASE_URL or, if its certificate is its own and you trust this server, ?sslmode=no-verify.';
  if (code === '28P01' || code === '28000' || err.errno === 1045) return `Wrong user name or password for "${user}". Characters such as @ : / # in the password must be written as %40 %3A %2F %23.${mysql ? ' An account made with REQUIRE SSL needs ?sslmode=require (or no-verify) at the end.' : ''}`;
  if (err.errno === 1698) return `"${user}" may only sign in from the server's own command line. Make an account for AWprox: CREATE USER 'awprox'@'localhost' IDENTIFIED BY '...'; GRANT ALL ON ${db}.* TO 'awprox'@'localhost';`;
  if (code === '3D000') return `That database does not exist yet. Make it once: CREATE DATABASE ${db} OWNER "${user}";`;
  if (err.errno === 1049) return `That database does not exist yet. Make it once: CREATE DATABASE ${db} CHARACTER SET utf8mb4;`;
  if (code === '42501') return `"${user}" may not create tables (since PostgreSQL 15 only the owner may). Run this once in that database as an administrator: GRANT ALL ON SCHEMA public TO "${user}";`;
  if (err.errno === 1044 || err.errno === 1142) return `"${user}" may not use that database, or it does not exist yet. Run once as root: CREATE DATABASE IF NOT EXISTS ${db} CHARACTER SET utf8mb4; GRANT ALL ON ${db}.* TO '${user}';`;
  if (err.errno === 1153) return 'The server refuses statements this long. Set max_allowed_packet=16M under [mysqld] in my.cnf (my.ini on Windows) and restart it.';
  if (/53300|ER_CON_COUNT_ERROR/.test(code)) return 'The server has no connection left. Close other programs that use it, or raise max_connections.';
  if (/PROTOCOL_CONNECTION_LOST|ECONNRESET|unexpected|HANDSHAKE/i.test(code + msg)) return `The other side is not ${name}, or it closed the connection. ${name}'s usual port is ${port}${mysql ? ', PostgreSQL\'s 5432' : ', MySQL\'s 3306'}.`;
  return '';
}

/** One message for the log: which database, what it said, and what to do. */
function explain(err, config) {
  const kind = config.data.kind === 'sqlite' ? 'SQLite' : USUAL[config.data.kind][0];
  const said = (err.code === 'PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED' ? err.message.split('. ')[0] : err.message) || (err.errors || []).map((e) => e.message).join('; ') || String(err); // Node reports two refused addresses as one error without a message
  const fix = advice(err, config);
  return `The database could not be opened (${kind}, ${where(config)}): ${said}${fix ? `\n  -> ${fix}` : ''}`;
}

module.exports = { explain, where };
