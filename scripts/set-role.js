#!/usr/bin/env node
'use strict';
/*
 * Give an account a staff role from the server, no email needed.
 *   npm run set-role -- <username> <owner|coowner|admin|user> [--password <password>]
 * If the username does not exist yet, the account is created. Without --password a random one is generated
 * and printed once, so write it down. Running this needs access to the server's files, which is why owners
 * can only be made here and never through sign-up.
 */
require('../server/env-file').load();
const crypto = require('node:crypto');
const { loadConfig } = require('../server/config');
const { createLogger } = require('../server/util/log');
const { openDatabase } = require('../server/db');
const { hashPassword } = require('../server/auth/passwords');
const { timeId } = require('../server/util/ids');
const { ROLES, LABELS, OG_NOW } = require('../server/roles');
const v = require('../server/util/validate');

const PASSCODE = (name) => `For the IDE an owner also needs a passcode: npm run passcode -- ${name}`;

async function main() {
  const args = process.argv.slice(2);
  const pw = args.indexOf('--password');
  const given = pw >= 0 ? args.splice(pw, 2)[1] : '';
  const [rawName, role] = args;
  if (!rawName || !ROLES.includes(role)) {
    console.error(`Usage: npm run set-role -- <username> <${ROLES.slice().reverse().join('|')}> [--password <password>]`);
    process.exit(1);
  }
  const config = loadConfig(process.env);
  const db = await openDatabase(config, createLogger('warn'));
  try {
    const name = v.username(rawName);
    const existing = await db.get('SELECT id, is_guest FROM users WHERE username_lc = ?', [name.toLowerCase()]);
    if (existing && existing.is_guest) throw new Error('That name belongs to a temporary guest session. Pick another username.');
    if (existing) {
      await db.run('UPDATE users SET role = ? WHERE id = ?', [role, existing.id]);
      console.log(`${name} is now ${LABELS[role]}. They may need to reload the page.`);
      if (role === 'owner') console.log(PASSCODE(name));
      return;
    }
    const password = given || crypto.randomBytes(12).toString('base64url');
    v.password(password, { min: config.auth.minPasswordLength, userHints: [name] });
    const hash = await hashPassword(password, { N: config.auth.scryptN });
    const now = Date.now();
    await db.run('INSERT INTO users (id, username, username_lc, email, email_lc, password_hash, role, display_name, avatar_color, created_at, last_seen_at, og) VALUES (?, ?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?)', [timeId(), name, name.toLowerCase(), hash, role, name, Math.floor(Math.random() * 360), now, now, OG_NOW]);
    console.log(`Created ${LABELS[role]} account "${name}" with no email.`);
    if (!given) console.log(`Password (shown once): ${password}`);
    if (role === 'owner') console.log(PASSCODE(name));
  } finally {
    await db.close();
  }
}

main().catch((err) => { console.error(`Could not set the role: ${err.message}`); process.exit(1); });
