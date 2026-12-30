#!/usr/bin/env node
'use strict';
/*
 * Sets an owner's passcode for the IDE (server/ide.js), here in the server's own terminal and nowhere else: whoever got hold of the
 * owner's password still cannot make one.
 *   npm run passcode -- <username>
 * It asks twice and never shows what is typed. A new passcode closes every IDE the old one opened.
 */
require('../server/env-file').load();
const readline = require('node:readline');
const { loadConfig } = require('../server/config');
const { createLogger } = require('../server/util/log');
const { openDatabase } = require('../server/db');
const { hashPassword } = require('../server/auth/passwords');

const LEAST = 8;

/** Asks without showing the answer. */
function asker() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
  const lines = rl[Symbol.asyncIterator]();
  rl._writeToOutput = (s) => { if (!process.stdin.isTTY || /[:\n]/.test(s)) process.stdout.write(s.replace(/: .*$/s, ': ')); }; // only the question
  return { ask: async (q) => { rl.setPrompt(q); rl.prompt(); const { value } = await lines.next(); if (process.stdin.isTTY) process.stdout.write('\n'); return value ?? ''; }, close: () => rl.close() };
}

async function main() {
  const [name] = process.argv.slice(2);
  if (!name) throw new Error('Whose passcode? npm run passcode -- <username>');
  const config = loadConfig(process.env);
  const db = await openDatabase(config, createLogger('warn'));
  const { ask, close } = asker();
  try {
    const user = await db.get('SELECT id, username, role FROM users WHERE username_lc = ?', [name.toLowerCase()]);
    if (user?.role !== 'owner') throw new Error(`${name} is not an owner. The IDE is for owners only: npm run set-role -- ${name} owner`);
    const first = await ask(`New passcode for ${user.username} (at least ${LEAST} characters): `);
    if (first.trim().length < LEAST) throw new Error(`That is too short: at least ${LEAST} characters.`);
    if (await ask('Once more: ') !== first) throw new Error('The two were not the same. Nothing was changed.');
    await db.run('UPDATE users SET passcode_hash = ? WHERE id = ?', [await hashPassword(first, { N: config.auth.scryptN }), user.id]);
    console.log(`Done. ${user.username} opens the IDE in AWprox OS with it.`);
  } finally { close(); await db.close(); }
}

main().catch((err) => { console.error(err.message); process.exit(1); });
