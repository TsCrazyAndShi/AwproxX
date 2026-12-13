/* Preferences store: schema-validated, persisted locally, synced across tabs and (optionally) to the account. */
import { Emitter } from './emitter.js';
import { local } from './storage.js';
import { SETTINGS_BY_ID, defaults } from './settings-schema.js';

const KEY = 'prefs.v1';
const META_KEY = 'prefs.meta';

/** Older versions had a plain "Show admin events" switch. Anyone who turned it off keeps events off, now as Epilepsy mode. */
const upgrade = (stored) => (stored && stored['events.enabled'] === false && !('events.epilepsy' in stored) ? { ...stored, 'events.epilepsy': true } : stored);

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
    this.meta = local.get(META_KEY, { updatedAt: 0 });
    this.remote = null;
    this._load(local.get(KEY, {}));
    this._remoteTimer = null;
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

  set(id, value, { silent = false, fromRemote = false } = {}) {
    const item = SETTINGS_BY_ID.get(id);
    const res = coerce(item, value);
    if (!res.ok) return false;
    if (JSON.stringify(this.values[id]) === JSON.stringify(res.value)) return false;
    this.values[id] = res.value;
    this._persist(fromRemote);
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

  _persist(fromRemote) {
    local.set(KEY, this.values);
    if (!fromRemote) {
      this.meta.updatedAt = Date.now();
      local.set(META_KEY, this.meta);
      this._scheduleRemote();
    }
  }

  reset(ids) {
    const base = defaults();
    for (const id of ids || Object.keys(base)) this.set(id, base[id]);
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

  /** Portable subset (excludes device-only settings) for account sync. */
  syncable() {
    const out = {};
    for (const [id, value] of Object.entries(this.values)) {
      const item = SETTINGS_BY_ID.get(id);
      if (item && !item.device && item.type !== 'action') out[id] = value;
    }
    return out;
  }

  attachRemote(remote) {
    this.remote = remote;
  }

  detachRemote() {
    this.remote = null;
    clearTimeout(this._remoteTimer);
  }

  _scheduleRemote() {
    if (!this.remote || !this.get('account.syncSettings')) return;
    clearTimeout(this._remoteTimer);
    this._remoteTimer = setTimeout(() => {
      this.remote?.save?.(this.syncable(), this.meta.updatedAt).catch(() => {});
    }, 1500);
  }

  /** Merge server values. Server wins when it is newer than the last local change. */
  applyRemote(values, updatedAt) {
    if (!values || typeof values !== 'object') return;
    if (updatedAt && updatedAt < (this.meta.updatedAt || 0)) {
      this._scheduleRemote();
      return;
    }
    for (const [id, value] of Object.entries(upgrade(values))) {
      const item = SETTINGS_BY_ID.get(id);
      if (item && !item.device) this.set(id, value, { fromRemote: true });
    }
    this.meta.updatedAt = updatedAt || Date.now();
    local.set(META_KEY, this.meta);
  }
}

export const prefs = new Prefs();
