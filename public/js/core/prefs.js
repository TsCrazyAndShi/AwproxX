/* Preferences store: schema-validated, persisted locally, synced across tabs and to the account (core/sync-data.js). */
import { Emitter } from './emitter.js';
import { local } from './storage.js';
import { SETTINGS_BY_ID, defaults } from './settings-schema.js';

const KEY = 'prefs.v1';
const CHANGED = 'prefs.changed'; // setting id -> when it last changed, here or on the device the change came from

/** Older versions had a plain "Show admin events" switch: anyone who turned it off keeps events off, now as Epilepsy
 * mode. And a "Sync settings to my account" switch: off stays off, now as the Settings row of account sync. */
function upgrade(stored) {
  let s = stored;
  if (s && s['events.enabled'] === false && !('events.epilepsy' in s)) s = { ...s, 'events.epilepsy': true };
  const off = s?.['account.syncData']?.disabled || [];
  if (s?.['account.syncSettings'] === false && !off.includes('settings')) s = { ...s, 'account.syncData': { ...s['account.syncData'], disabled: [...off, 'settings'] } };
  return s;
}

function coerce(item, value) {
  if (!item) return { ok: false };
  switch (item.type) {
    case 'toggle':
      return { ok: true, value: Boolean(value) };
    case 'select': {
      const v = String(value);
      const allowed = item.options.some((o) => String(o.value ?? o) === v);
      // Region lists are filled dynamically, so selects flagged `requires` may hold a not-yet-known value.
      return allowed || item.requires ? { ok: true, value: v } : { ok: false };
    }
    case 'range': {
      const n = Number(value);
      if (!Number.isFinite(n)) return { ok: false };
      return { ok: true, value: Math.min(item.max, Math.max(item.min, n)) };
    }
    case 'text':
      return { ok: true, value: String(value ?? '').slice(0, 600) };
    case 'custom':
      return { ok: true, value };
    default:
      return { ok: false };
  }
}

class Prefs extends Emitter {
  constructor() {
    super();
    this.values = { ...defaults() };
    this._load(local.get(KEY, {}));
    window.addEventListener('storage', (e) => {
      if (e.key !== 'awx.' + KEY || e.newValue === null) return;
      try {
        this._load(JSON.parse(e.newValue), { emit: true });
      } catch { /* ignore corrupt data */ }
    });
  }

  _load(stored, { emit = false } = {}) {
    for (const [id, raw] of Object.entries(upgrade(stored) || {})) {
      const item = SETTINGS_BY_ID.get(id);
      const res = coerce(item, raw);
      if (!res.ok) continue;
      if (emit && JSON.stringify(this.values[id]) !== JSON.stringify(res.value)) {
        this.values[id] = res.value;
        this.emit('change', { id, value: res.value, external: true });
        this.emit(`change:${id}`, res.value, { external: true });
      } else {
        this.values[id] = res.value;
      }
    }
  }

  get(id) {
    return this.values[id];
  }

  /** `at`: when the change was made. Account sync passes the other device's time; 0 means the app did it by itself,
   * so it never beats a choice made on another device. */
  set(id, value, { silent = false, at = Date.now() } = {}) {
    const item = SETTINGS_BY_ID.get(id);
    const res = coerce(item, value);
    if (!res.ok) return false;
    if (JSON.stringify(this.values[id]) === JSON.stringify(res.value)) return false;
    this.values[id] = res.value;
    local.set(KEY, this.values);
    if (!item.device) local.set(CHANGED, { ...local.get(CHANGED, {}), [id]: at }); // read fresh: frames change settings too
    if (!silent) {
      this.emit('change', { id, value: res.value });
      this.emit(`change:${id}`, res.value);
    }
    return true;
  }

  setMany(obj, opts) {
    for (const [id, value] of Object.entries(obj)) this.set(id, value, opts);
  }

  /** Call fn now and whenever any of the given ids change. */
  watch(ids, fn) {
    const list = Array.isArray(ids) ? ids : [ids];
    const run = () => fn(...list.map((id) => this.values[id]));
    const offs = list.map((id) => this.on(`change:${id}`, run));
    run();
    return () => offs.forEach((off) => off());
  }

  reset(ids) {
    const base = defaults();
    const list = ids || Object.keys(base);
    for (const id of list) this.set(id, base[id]);
    this.emit('reset', list);
  }

  export() {
    return JSON.stringify({ app: 'awprox-x', version: 1, exportedAt: new Date().toISOString(), prefs: this.values }, null, 2);
  }

  import(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('That file is not valid JSON.');
    }
    if (!data || data.app !== 'awprox-x' || typeof data.prefs !== 'object') throw new Error('That file is not an AWprox X settings export.');
    let n = 0;
    for (const [id, value] of Object.entries(data.prefs)) if (this.set(id, value)) n++;
    return n;
  }

  /** What follows the account (core/sync-data.js): every setting not kept to this device, and when each last changed. What the region
   * decided is no choice, so it does not go along, and is not taken from another device either. */
  syncable() {
    const values = {};
    const at = local.get(CHANGED, {});
    for (const [id, value] of Object.entries(this.values)) {
      const item = SETTINGS_BY_ID.get(id);
      if (item && !item.device && item.type !== 'action' && !(item.regional && !at[id])) values[id] = value;
    }
    return { values, at };
  }

  /** Settings from the account, each with when it last changed. */
  applySynced({ values, at }) {
    for (const [id, value] of Object.entries(upgrade(values))) {
      const item = SETTINGS_BY_ID.get(id);
      if (!item?.device && !(item?.regional && !at[id])) this.set(id, value, { at: at[id] || 0 });
    }
  }
}

export const prefs = new Prefs();
