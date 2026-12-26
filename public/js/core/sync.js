/* Account sync engine. Each synced "document" (notes, bookmarks, ...) has an adapter that knows how to read it,
 * write it, and merge two copies. The engine pushes local changes, pulls other devices' changes, and merges when
 * both changed. Only real accounts sync; the server keeps one copy per account, not per browser or address. */
import { Emitter } from './emitter.js';
import { get, put, del } from './api.js';
import { auth } from './auth.js';
import { local } from './storage.js';
import { prefs } from './prefs.js';
import { modal } from './ui.js';
import { h } from './dom.js';

export const SYNC_ITEMS = [
  { key: 'settings', label: 'Settings', desc: 'Theme, wallpaper, taskbar, site shortcuts and every other setting not kept to one device' },
  { key: 'notes', label: 'Notes and text files', desc: 'Notes and other text files in your folders, up to 64 KB each (pictures and other files stay on their device)' },
  { key: 'bookmarks', label: 'Bookmarks', desc: 'Browser bookmarks' },
  { key: 'aichats', label: 'AI chats', desc: 'Your saved AI conversations' },
  { key: 'games', label: 'Game library', desc: 'Favorites, recently played and games you added' },
  { key: 'calc', label: 'Calculator', desc: 'History and memory' },
  { key: 'cloak', label: 'Tab cloak and panic key', desc: 'Your cloak title, icon and panic key choices' },
];

const META = 'sync.meta';
const hashOf = (value) => { const s = JSON.stringify(value) ?? ''; let x = 0x811c9dc5; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 0x01000193); } return `${(x >>> 0).toString(16)}:${s.length}`; };
const disabled = () => (prefs.get('account.syncData')?.disabled || []);

class SyncEngine extends Emitter {
  constructor() {
    super();
    this.adapters = new Map();
    this.busy = false;
    this.started = false;
    this.timers = {};
    this.state = { phase: 'idle', error: '', usedBytes: 0, quotaBytes: 0 };
  }

  meta() { return local.get(META, { owner: '', choice: 'merge', keys: {} }); }
  saveMeta(m) { local.set(META, m); }
  enabled(key) { return !disabled().includes(key); }
  get active() { return auth.isAccount; }

  /** adapter: { key, read(), write(value), merge(local, remote), isEmpty?(value), watch?(cb) } */
  register(adapter) {
    this.adapters.set(adapter.key, adapter);
    adapter.watch?.(() => this.touch(adapter.key));
    this.start();
  }

  start() {
    if (this.started) return;
    this.started = true;
    const kick = () => this.later('all', 400, () => this.syncAll());
    auth.on('change', kick);
    window.addEventListener('focus', kick);
    window.addEventListener('online', kick);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });
    setInterval(() => { if (!document.hidden) this.syncAll(); }, 60_000);
    // Not every page loads the signed-in account itself, so make sure it is known (this is a no-op if already loading).
    auth.refresh().catch(() => {}).finally(kick);
  }

  later(name, ms, fn) { clearTimeout(this.timers[name]); this.timers[name] = setTimeout(fn, ms); }
  touch(key) { if (this.active && this.enabled(key)) this.later(`k:${key}`, 2500, () => this.syncAll([key])); }
  async syncNow() { return this.syncAll(null, true); }

  async syncAll(only = null, manual = false) {
    if (!this.active || this.busy || (!manual && !navigator.onLine)) return;
    this.busy = true;
    this.setState({ phase: 'syncing', error: '' });
    try {
      if (!(await this.resolveOwner())) { this.setState({ phase: 'idle' }); return; }
      const manifest = await get('/api/sync');
      this.setState({ usedBytes: manifest.usedBytes, quotaBytes: manifest.quotaBytes });
      for (const [key, adapter] of this.adapters) {
        if ((only && !only.includes(key)) || !this.enabled(key) || !manifest.keys.includes(key)) continue;
        try { await this.one(adapter, manifest.items[key]); this.mark(key, { error: '' }); } catch (err) { this.mark(key, { error: err.message }); }
      }
      this.setState({ phase: 'idle' });
    } catch (err) {
      this.setState({ phase: 'error', error: err.status === 429 ? 'Syncing too often. It will retry.' : err.message });
    } finally { this.busy = false; }
  }

  mark(key, patch) { const m = this.meta(); m.keys[key] = { ...(m.keys[key] || {}), ...patch }; this.saveMeta(m); this.emit('change'); }
  setState(patch) { this.state = { ...this.state, ...patch }; this.emit('change'); }

  async one(adapter, remote) {
    const { key } = adapter;
    let mine = await adapter.read(); // may find that this device starts over (os/notes-sync.js)
    const k = this.meta().keys[key] || {};
    let changed = hashOf(mine) !== k.hash;
    if (!remote) { if (adapter.isEmpty?.(mine)) return; await this.push(adapter, 0); return; }
    if (remote.updatedAt > (k.at || 0)) {
      const r = await get(`/api/sync/${key}`);
      mine = await adapter.read(); // once more: it may have changed during that wait, here or in another tab
      changed = hashOf(mine) !== k.hash;
      const first = !k.at;
      const replace = first && this.meta().choice === 'replace';
      const value = (changed || first) && !replace ? adapter.merge(mine, r.value) : r.value;
      await adapter.write(value);
      this.mark(key, { at: r.updatedAt, hash: hashOf(await adapter.read()), last: Date.now() });
      if ((changed || first) && !replace && hashOf(value) !== hashOf(r.value)) await this.push(adapter, r.updatedAt);
      return;
    }
    if (changed) await this.push(adapter, k.at || 0);
    else this.mark(key, { last: Date.now() });
  }

  async push(adapter, base, retry = true) {
    const value = await adapter.read();
    try {
      const r = await put(`/api/sync/${adapter.key}`, { value, base });
      this.mark(adapter.key, { at: r.updatedAt, hash: hashOf(value), last: Date.now() });
      this.setState({ usedBytes: r.usedBytes ?? this.state.usedBytes });
    } catch (err) {
      if (err.status !== 409 || !retry) throw err;
      const cur = err.data?.current; // another device saved first: merge with its copy, and with what changed here during that wait, and try again
      await adapter.write(adapter.merge(await adapter.read(), cur.value));
      await this.push(adapter, cur.updatedAt, false);
    }
  }

  /** If a different account used this browser before, ask what to do with the data already here. */
  async resolveOwner() {
    const m = this.meta();
    const id = auth.user.id;
    if (m.owner === id) return m.choice !== 'skip';
    if (m.owner && window.top !== window) return false; // only the top window asks
    let choice = 'merge';
    if (m.owner && (await Promise.all([...this.adapters.values()].map(async (a) => !a.isEmpty?.(await a.read())))).some(Boolean)) choice = await this.ask();
    this.saveMeta({ owner: id, choice, keys: {} });
    return choice !== 'skip';
  }

  ask() {
    return new Promise((resolve) => {
      const pick = (v) => (api) => { resolve(v); api.close(); };
      const who = auth.user.displayName || auth.user.username;
      modal(h('p', { class: 'muted' }, `Another account used this browser before, and its notes, bookmarks and similar data are still here. What should happen with them for ${who}?`), {
        title: 'Sync this browser?',
        dismissible: false,
        actions: [{ label: 'Do not sync', onClick: pick('skip') }, { label: "Use this account's data", onClick: pick('replace') }, { label: "Add this browser's data", primary: true, onClick: pick('merge') }],
      });
    });
  }

  /** Removes everything synced for this account from the server. This device keeps its own copy. */
  async deleteServerCopy() {
    await del('/api/sync');
    this.saveMeta({ ...this.meta(), keys: {} });
    this.emit('change');
  }

  snapshot() {
    const m = this.meta();
    return SYNC_ITEMS.map((i) => ({ ...i, enabled: this.enabled(i.key), last: m.keys[i.key]?.last || 0, error: m.keys[i.key]?.error || '' }));
  }
}

export const sync = new SyncEngine();
