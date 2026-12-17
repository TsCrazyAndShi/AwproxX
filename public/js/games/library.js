/* Favourites, personal library, recently played, and games added to the AWprox OS desktop as apps. Stored on this device and synced with the account (core/sync-data.js). */
import { Emitter } from '../core/emitter.js';
import { local } from '../core/storage.js';

const MAX_RECENT = 40;

class Library extends Emitter {
  constructor() {
    super();
    this.favorites = new Set(local.get('cloud.favorites', []));
    this.library = new Set(local.get('cloud.library', []));
    this.recent = local.get('cloud.recent', []).filter((r) => r && r.id);
    this.apps = local.get('cloud.apps', []).filter((a) => a && a.id); // { id, name, icon }: shown on the AWprox OS desktop
    window.addEventListener('storage', (e) => {
      if (!e.key?.startsWith('awx.cloud.')) return;
      this.favorites = new Set(local.get('cloud.favorites', []));
      this.library = new Set(local.get('cloud.library', []));
      this.recent = local.get('cloud.recent', []);
      this.apps = local.get('cloud.apps', []).filter((a) => a && a.id);
      this.emit('change');
    });
  }

  _save() {
    local.set('cloud.favorites', [...this.favorites]);
    local.set('cloud.library', [...this.library]);
    local.set('cloud.recent', this.recent);
    local.set('cloud.apps', this.apps);
    this.emit('change');
  }

  isFavorite(id) { return this.favorites.has(id); }
  inLibrary(id) { return this.library.has(id); }
  hasApp(id) { return this.apps.some((a) => a.id === id); }

  /** Adds the game to the AWprox OS desktop as an app, or takes it off. */
  toggleApp(g) {
    this.apps = this.hasApp(g.id) ? this.apps.filter((a) => a.id !== g.id) : [...this.apps, { id: g.id, name: g.name, icon: g.icon || '' }];
    this._save();
    return this.hasApp(g.id);
  }

  toggleFavorite(id) {
    if (!this.favorites.delete(id)) this.favorites.add(id);
    this._save();
    return this.favorites.has(id);
  }

  toggleLibrary(id) {
    if (!this.library.delete(id)) this.library.add(id);
    this._save();
    return this.library.has(id);
  }

  /** Record that a game was actually played (a browser game was opened). */
  played(id, via) {
    this.recent = [{ id, at: Date.now(), via }, ...this.recent.filter((r) => r.id !== id)].slice(0, MAX_RECENT);
    this.library.add(id);
    this._save();
  }

  removeRecent(id) {
    this.recent = this.recent.filter((r) => r.id !== id);
    this._save();
  }

  clearRecent() {
    this.recent = [];
    this._save();
  }

  /** Saved games that were folded into another game (catalog.moved: old id -> game) become that game, once each. */
  replace(moved) {
    if (![...this.favorites, ...this.library, ...this.recent.map((r) => r.id), ...this.apps.map((a) => a.id)].some((id) => moved.has(id))) return;
    const to = (id) => moved.get(id)?.id || id;
    const once = (list) => list.filter((x, i) => list.findIndex((y) => y.id === x.id) === i); // the first (newest) one stays
    this.favorites = new Set([...this.favorites].map(to));
    this.library = new Set([...this.library].map(to));
    this.recent = once(this.recent.map((r) => ({ ...r, id: to(r.id) })));
    this.apps = once(this.apps.map((a) => { const g = moved.get(a.id); return g ? { id: g.id, name: g.name, icon: g.icon || '' } : a; }));
    this._save();
  }
}

export const lib = new Library();
