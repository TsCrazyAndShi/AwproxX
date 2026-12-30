#!/usr/bin/env node
'use strict';
/* Creates .env from .env.example with fresh random keys. Never overwrites an existing .env. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.join(__dirname, '..');
const target = path.join(root, '.env');
if (fs.existsSync(target)) {
  console.log('.env already exists; leaving it alone.');
  process.exit(0);
}
const rand = (n = 32) => crypto.randomBytes(n).toString('base64url');
let text = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
const set = (key, value) => { text = text.replace(new RegExp(`^${key}=.*$`, 'm'), `${key}=${value}`); };
set('SESSION_SECRET', rand(48));
set('TURN_SECRET', rand(32));
fs.writeFileSync(target, text, { mode: 0o600 });
console.log('Wrote .env with a new random SESSION_SECRET and TURN_SECRET.');
