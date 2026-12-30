/* Bookmarks, history, downloads and the saved tab session. All data stays on this device. */
import { Emitter } from '../core/emitter.js';
import { local, createIdbStore } from '../core/storage.js';
import { prefs } from '../core/prefs.js';
import { uid } from '../core/dom.js';

const MAX_HISTORY = 4000;
const MAX_DOWNLOADS = 300;

// ------------------------------------------------------------------ bookmarks
class Bookmarks extends Emitter {
  constructor() {
    super();
    this.items = local.get('bookmarks', null);
    if (!this.items) {
      this.items = [];
      local.set('bookmarks', this.items);
    }
    window.addEventListener('storage', (e) => {
      if (e.key === 'awx.bookmarks') {
        this.items = local.get('bookmarks', []);
        this.emit('change');
      }
    });
  }

  all() { return this.items; }
  find(url) { return this.items.find((b) => b.url === url) || null; }
  has(url) { return Boolean(this.find(url)); }

  add({ url, title, icon }) {
    if (!url || this.has(url)) return this.find(url);
    const item = { id: uid('b_'), url, title: (title || url).slice(0, 200), icon: icon || '', createdAt: Date.now() };
    this.items.push(item);
    this._save();
    return item;
  }

  remove(id) {
    this.items = this.items.filter((b) => b.id !== id);
    this._save();
  }

  toggle({ url, title, icon }) {
    const existing = this.find(url);
    if (existing) { this.remove(existing.id); return false; }
    this.add({ url, title, icon });
    return true;
  }

  rename(id, title) {
    const b = this.items.find((x) => x.id === id);
    if (b) { b.title = String(title).slice(0, 200) || b.title; this._save(); }
  }

  move(id, delta) {
    const i = this.items.findIndex((b) => b.id === id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= this.items.length) return;
    [this.items[i], this.items[j]] = [this.items[j], this.items[i]];
    this._save();
  }

  _save() {
    local.set('bookmarks', this.items);
    this.emit('change');
  }
}

// ------------------------------------------------------------------ history
class History extends Emitter {
  constructor() {
    super();
    this.store = createIdbStore('history');
    this.cache = [];
    this.ready = this._load();
    try { // cleared in Settings while the browser is open in another window or tab: it forgets too
      this.others = new BroadcastChannel('awx-history');
      this.others.onmessage = () => this._forget();
    } catch { /* BroadcastChannel unavailable: it forgets when it is opened again */ }
  }

  _forget() {
    this.cache = [];
    this.emit('clear');
    this.emit('change');
  }

  async _load() {
    try {
      const entries = await this.store.entries();
      this.cache = entries.map(([, v]) => v).sort((a, b) => b.visitedAt - a.visitedAt);
    } catch {
      this.cache = [];
    }
    this.emit('change');
  }

  get persistent() { return this.store.persistent; }

  /** Saves an entry. Without room for it, it is listed until the page closes. */
  _keep(entry) { this.store.set(entry.id, entry).catch(() => {}); }

  /** Record a visit unless history is off or the tab is incognito. */
  async record({ url, title, icon, incognito }) {
    if (incognito || !prefs.get('browser.saveHistory') || !/^https?:/i.test(url)) return;
    await this.ready;
    const now = Date.now();
    const recent = this.cache[0];
    if (recent && recent.url === url) {
      recent.visitedAt = now;
      if (title) recent.title = title;
      if (icon) recent.icon = icon;
      this._keep(recent);
      this.emit('change');
      return;
    }
    const entry = { id: uid('h_'), url, title: (title || url).slice(0, 200), icon: icon || '', visitedAt: now };
    this.cache.unshift(entry);
    this._keep(entry);
    if (this.cache.length > MAX_HISTORY) {
      for (const old of this.cache.splice(MAX_HISTORY)) this.store.delete(old.id);
    }
    this.emit('change');
  }

  async updateTitle(url, title, icon) {
    await this.ready;
    const e = this.cache.find((x) => x.url === url);
    if (!e) return;
    if (title) e.title = title.slice(0, 200);
    if (icon) e.icon = icon;
    this._keep(e);
    this.emit('change');
  }

  recent(limit = 50) { return this.cache.slice(0, limit); }

  search(query, limit = 8) {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const seen = new Set();
    const out = [];
    for (const e of this.cache) {
      if (seen.has(e.url)) continue;
      if (e.url.toLowerCase().includes(q) || e.title.toLowerCase().includes(q)) {
        seen.add(e.url);
        out.push(e);
        if (out.length >= limit) break;
      }
    }
    return out;
  }

  /** Most visited sites, by number of history entries per origin. */
  topSites(limit = 8) {
    const map = new Map();
    for (const e of this.cache) {
      let origin;
      try { origin = new URL(e.url).origin; } catch { continue; }
      const cur = map.get(origin) || { origin, url: origin + '/', title: e.title, icon: e.icon, count: 0 };
      cur.count++;
      if (!cur.icon && e.icon) cur.icon = e.icon;
      map.set(origin, cur);
    }
    return [...map.values()].sort((a, b) => b.count - a.count).slice(0, limit);
  }

  async remove(id) {
    await this.ready;
    this.cache = this.cache.filter((e) => e.id !== id);
    await this.store.delete(id);
    this.emit('change');
  }

  async clear() {
    await this.ready;
    await this.store.clear();
    this._forget();
    this.others?.postMessage('');
  }
}

// ------------------------------------------------------------------ downloads log
class Downloads extends Emitter {
  constructor() {
    super();
    this.items = local.get('downloads', []);
    try {
      this.channel = new BroadcastChannel('awx-downloads');
      this.channel.onmessage = (e) => {
        if (e.data?.type === 'download') this.record(e.data.item, { fromChannel: true });
      };
    } catch { /* BroadcastChannel unavailable */ }
  }

  all() { return this.items; }

  record(item, { fromChannel = false } = {}) {
    const entry = { id: uid('d_'), startedAt: Date.now(), state: 'started', ...item };
    if (this.items.some((d) => d.url === entry.url && Math.abs(d.startedAt - entry.startedAt) < 4000)) return;
    this.items.unshift(entry);
    this.items.length = Math.min(this.items.length, MAX_DOWNLOADS);
    local.set('downloads', this.items);
    this.emit('change');
    if (!fromChannel) this.channel?.postMessage({ type: 'download', item });
  }

  remove(id) {
    this.items = this.items.filter((d) => d.id !== id);
    local.set('downloads', this.items);
    this.emit('change');
  }

  clear() {
    this.items = [];
    local.set('downloads', this.items);
    this.emit('change');
  }
}

// ------------------------------------------------------------------ session
export const sessionStore = {
  save(data) { local.set('browser.session', data); },
  load() { return local.get('browser.session', null); },
  clear() { local.remove('browser.session'); },
};

export const bookmarks = new Bookmarks();
export const history = new History();
export const downloads = new Downloads();
