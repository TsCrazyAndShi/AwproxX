'use strict';
/** Password hashing with Node's built-in scrypt (memory hard, no native dependency). */
const crypto = require('node:crypto');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);
const KEYLEN = 64;

function maxmemFor(N, r) {
  return 128 * N * r * 2 + 4 * 1024 * 1024;
}

async function hashPassword(password, { N = 32768, r = 8, p = 1 } = {}) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(password).normalize('NFKC'), salt, KEYLEN, { N, r, p, maxmem: maxmemFor(N, r) });
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

function parse(stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null;
  const [, N, r, p, salt, key] = parts;
  const params = { N: Number(N), r: Number(r), p: Number(p) };
  if (![params.N, params.r, params.p].every(Number.isInteger) || params.N < 1024 || params.N > 1 << 20) return null;
  return { ...params, salt: Buffer.from(salt, 'base64'), key: Buffer.from(key, 'base64') };
}

async function verifyPassword(password, stored) {
  const parsed = parse(stored);
  if (!parsed) return false;
  const key = await scrypt(String(password).normalize('NFKC'), parsed.salt, parsed.key.length, { N: parsed.N, r: parsed.r, p: parsed.p, maxmem: maxmemFor(parsed.N, parsed.r) });
  return key.length === parsed.key.length && crypto.timingSafeEqual(key, parsed.key);
}

function needsRehash(stored, { N = 32768, r = 8, p = 1 } = {}) {
  const parsed = parse(stored);
  return !parsed || parsed.N < N || parsed.r < r || parsed.p < p;
}

let dummy = null;
/** Burn the same CPU as a real check so unknown accounts cannot be told apart by timing. */
async function dummyVerify(password, params) {
  if (!dummy) dummy = await hashPassword('awprox-dummy-password', params);
  await verifyPassword(password, dummy);
}

module.exports = { hashPassword, verifyPassword, needsRehash, dummyVerify };
