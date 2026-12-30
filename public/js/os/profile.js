/* Local profile for this device: device name, who is signed in, setup progress and the lock-screen PIN.
 * The PIN is hashed with PBKDF2 (WebCrypto) and only protects this browser's desktop. It is not the account password. */
import { Emitter } from '../core/emitter.js';
import { local } from '../core/storage.js';
import { uid } from '../core/dom.js';

const KEY = 'os.profile';
const ITERATIONS = 150_000;
const MAX_FAILS = 5;
const LOCKOUT_MS = 30_000;

const defaults = () => ({
  deviceName: '',
  displayName: '', // empty shows as "Guest"
  avatarColor: Math.floor(Math.random() * 360),
  mode: 'guest', // guest (local only) | account
  setupDone: false,
  setupStep: 0,
  setupDraft: {},
  pin: null, // { salt, hash }
  fails: 0,
  lockedUntil: 0,
  createdAt: Date.now(),
});

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(pin, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, key, 256);
}

function equalBytes(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a[i] ^ b[i];
  return r === 0;
}

class Profile extends Emitter {
  constructor() {
    super();
    this.data = { ...defaults(), ...local.get(KEY, {}) };
    if (!this.data.deviceName) this.data.deviceName = `AWPROX-${uid().slice(0, 5).toUpperCase()}`;
    window.addEventListener('storage', (e) => { if (e.key === `awx.${KEY}`) { this.read(); this.emit('change'); } });
  }

  /** What is stored counts: another tab may have set a PIN or a name since this one started, and an old copy must not undo it. */
  read() { Object.assign(this.data, local.get(KEY, {})); }

  get exists() { return Boolean(local.get(KEY)); }
  get hasPin() { return Boolean(this.data.pin); }

  save() {
    local.set(KEY, this.data);
    this.emit('change');
  }

  patch(p) {
    this.read();
    Object.assign(this.data, p);
    this.save();
  }

  async setPin(pin) {
    this.read();
    if (!pin) { this.data.pin = null; this.data.fails = 0; this.save(); return; }
    if (!/^\d{4,12}$/.test(pin)) throw new Error('A PIN is 4 to 12 digits.');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    this.data.pin = { salt: b64(salt), hash: b64(await derive(pin, salt)) };
    this.data.fails = 0;
    this.save();
  }

  /** @returns {Promise<{ok: boolean, wait?: number}>} */
  async verifyPin(pin) {
    this.read();
    if (!this.data.pin) return { ok: true };
    const now = Date.now();
    if (this.data.lockedUntil > now) return { ok: false, wait: Math.ceil((this.data.lockedUntil - now) / 1000) };
    const hash = new Uint8Array(await derive(String(pin), unb64(this.data.pin.salt)));
    if (equalBytes(hash, unb64(this.data.pin.hash))) {
      this.data.fails = 0;
      this.data.lockedUntil = 0;
      this.save();
      return { ok: true };
    }
    this.data.fails++;
    if (this.data.fails >= MAX_FAILS) { this.data.fails = 0; this.data.lockedUntil = now + LOCKOUT_MS; }
    this.save();
    return { ok: false, wait: this.data.lockedUntil > now ? Math.ceil(LOCKOUT_MS / 1000) : 0 };
  }

  reset() {
    local.remove(KEY);
    this.data = { ...defaults(), deviceName: `AWPROX-${uid().slice(0, 5).toUpperCase()}` };
    this.emit('change');
  }
}

export const profile = new Profile();

/** For `translate` beside somebody's name: it stays as it is, unless it is only our stand-in. */
export const keep = (name) => (name === 'Guest' ? null : 'no');
