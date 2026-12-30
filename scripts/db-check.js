#!/usr/bin/env node
'use strict';
/*
 * Tries the database AWprox is set to use, and says in plain words what is wrong.
 *   npm run db:check                                            the one in .env (SQLite when DATABASE_URL is empty)
 *   npm run db:check -- mysql://user:pass@localhost:3306/awprox  any other address, before you put it in .env
 */
require('../server/env-file').load();
const { loadConfig } = require('../server/config');
const { createLogger } = require('../server/util/log');
const { checkDatabase } = require('../server/db/check');

async function main() {
  const given = process.argv.slice(2);
  let bad = 0;
  for (const url of given.length ? given : [process.env.DATABASE_URL || '']) {
    let config;
    try { config = loadConfig({ ...process.env, DATABASE_URL: url, DATABASE_WAIT_SECONDS: '0' }); } catch (err) { console.log(`[FAIL] ${err.message}`); bad++; continue; }
    const { ok, place, steps } = await checkDatabase(config, createLogger('warn'));
    console.log(place);
    for (const s of steps) console.log(`  [${s.ok ? ' ok ' : 'FAIL'}] ${s.label}: ${s.detail} (${s.ms} ms)`);
    if (!ok) bad++;
  }
  process.exitCode = bad ? 1 : 0;
}

main().catch((err) => { console.error(`The check itself failed: ${err.message}`); process.exit(1); });
