/* Virtual file system for AWprox OS, stored in IndexedDB on this device.
 * Nodes (folders and file metadata) and file contents live in separate stores so listings stay fast. */
import { Emitter } from '../core/emitter.js';
import { createIdbStore } from '../core/storage.js';
import { uid } from '../core/dom.js';
import { tr } from '../core/i18n.js';

export const ROOT = 'root';
const DEFAULT_DIRS = ['Desktop', 'Documents', 'Pictures', 'Music', 'Videos', 'Downloads', 'Notes'];

const nodes = createIdbStore('vfs-nodes');
const blobs = createIdbStore('vfs-blobs');

class Vfs extends Emitter {
  constructor() {
    super();
    this.ready = null;
    this.cache = new Map();
    this.unsaved = new Set(); // default folders the browser had no room for: they are only in memory
    this.looking = Promise.resolve(); // refresh(): the look under way, and the one after it
    this.next = null;
    try { // the other tabs of this browser: what one changes, all take in
      const tabs = new BroadcastChannel('awx-files');
      this.on('change', (e) => { if (!e.elsewhere) tabs.postMessage(''); });
      tabs.onmessage = () => { if (this.ready) this.refresh().catch(() => {}); };
    } catch { /* BroadcastChannel unavailable: they look again when the account syncs */ }
  }

  get persistent() { return nodes.persistent && blobs.persistent && !this.unsaved.size; }

  /** Opens storage and creates the default folders on first run; without room for them they stay in memory. Throws if storage cannot be read. */
  init() {
    if (!this.ready) {
      this.ready = (async () => {
        for (const [id, n] of await nodes.entries()) this.cache.set(id, n);
        const first = !this.get(ROOT);
        const now = Date.now();
        for (const name of DEFAULT_DIRS) { // also when one is missing later: apps look for them by name, and earlier versions let people rename and move them
          if (!this.dir(name)) this.unsaved.add({ id: `n_${name}`, parent: ROOT, name, type: 'dir', created: now, modified: now, system: true }); // not a random id: two tabs that start at once would make two of each
        }
        if (first) this.unsaved.add({ id: ROOT, parent: null, name: 'This device', type: 'dir', created: now, modified: now }); // last: when only some of them had room, the next start makes the rest
        for (const n of this.unsaved) this.cache.set(n.id, n);
        await this._saveFolders().catch(() => { /* no room: `persistent` says so */ });
      })();
    }
    return this.ready;
  }

  /** Takes in what other tabs changed: they share the storage, but each has a list of its own. One look at a time; each call gets
   * one that begins after it, and calls that wait for the same one share it. */
  refresh() {
    this.next ||= this.looking.catch(() => {}).then(() => { this.looking = this.next; this.next = null; return this._look(); });
    return this.next;
  }

  async _look() {
    await this.init();
    const was = this.cache;
    this.cache = new Map([...await nodes.entries(), ...[...this.unsaved].map((n) => [n.id, n])]);
    if (this.cache.size !== was.size || [...this.cache].some(([id, n]) => JSON.stringify(n) !== JSON.stringify(was.get(id)))) this.emit('change', { elsewhere: true });
  }

  /** Saves a node, and lists it only once the browser has kept it: what shows is there after a reload. */
  async _put(node) {
    await this._saveFolders();
    await nodes.set(node.id, node);
    this.cache.set(node.id, node);
  }

  async _saveFolders() {
    for (const n of this.unsaved) { await nodes.set(n.id, n); this.unsaved.delete(n); }
  }

  list(parent) {
    const out = [];
    for (const n of this.cache.values()) if (n.parent === parent) out.push(n);
    return out.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) : a.type === 'dir' ? -1 : 1));
  }

  get(id) { return this.cache.get(id) || null; }
  byName(parent, name) { return this.list(parent).find((n) => n.name.toLowerCase() === name.toLowerCase()) || null; }
  dir(name, parent = ROOT) { return this.byName(parent, name); }

  path(id) {
    const out = [];
    let cur = this.get(id);
    while (cur) { out.unshift(cur); cur = cur.parent ? this.get(cur.parent) : null; }
    return out;
  }

  uniqueName(parent, name) {
    if (!this.byName(parent, name)) return name;
    const dot = name.lastIndexOf('.');
    const base = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    for (let i = 2; i < 1000; i++) { const c = `${base} (${i})${ext}`; if (!this.byName(parent, c)) return c; }
    return `${base}-${uid()}${ext}`;
  }

  static clean(name) {
    const n = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().replace(/^\.+$/, '_').slice(0, 120);
    if (!n) throw new Error('Enter a name.');
    return n;
  }

  async mkdir(parent, name) {
    const now = Date.now();
    const node = { id: uid('n_'), parent, name: this.uniqueName(parent, Vfs.clean(name)), type: 'dir', created: now, modified: now };
    await this._put(node);
    this.emit('change', { parent });
    return node;
  }

  async writeFile(parent, name, data, mime = '', meta = {}) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime || 'text/plain' });
    const now = Date.now();
    const node = { id: uid('n_'), parent, name: this.uniqueName(parent, Vfs.clean(name)), type: 'file', mime: blob.type || mime || 'application/octet-stream', size: blob.size, created: now, modified: now, ...meta };
    await blobs.set(node.id, blob);
    try { await this._put(node); } catch (err) { await blobs.delete(node.id).catch(() => {}); throw err; } // or its content would take up room that nobody sees
    this.emit('change', { parent });
    return node;
  }

  /** Replace the contents of an existing file. */
  async update(id, data, mime) {
    const node = this.get(id);
    if (!node || node.type !== 'file') throw new Error('File not found.');
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime || node.mime || 'text/plain' });
    await blobs.set(id, blob);
    await this._put({ ...node, size: blob.size, modified: Date.now(), mime: mime || node.mime, syncNewer: 0 }); // new content: no copy elsewhere is newer (os/notes-sync.js)
    this.emit('change', { parent: node.parent, id });
  }

  /** Sets extra fields on a node (such as `pinned`, a sync id, or `modified`) without touching its content. */
  async setMeta(id, patch) {
    const node = this.get(id);
    if (!node) return null;
    const next = { ...node, ...patch };
    await this._put(next);
    this.emit('change', { parent: node.parent, id });
    return next;
  }

  async readBlob(id) {
    const b = await blobs.get(id);
    if (!b) throw new Error('This file has no stored content.');
    return b;
  }

  async readText(id) {
    return (await this.readBlob(id)).text();
  }

  async rename(id, name) {
    const node = this.get(id);
    if (!node || node.id === ROOT) throw new Error('That item cannot be renamed.');
    if (node.system) throw new Error('This is a system folder and keeps its name.');
    const clean = Vfs.clean(name);
    if (clean.toLowerCase() !== node.name.toLowerCase() && this.byName(node.parent, clean)) throw new Error(`"${clean}" already exists here.`);
    await this._put({ ...node, name: clean, modified: Date.now() });
    this.emit('change', { parent: node.parent });
  }

  isInside(id, ancestorId) {
    let cur = this.get(id);
    while (cur) { if (cur.id === ancestorId) return true; cur = cur.parent ? this.get(cur.parent) : null; }
    return false;
  }

  async move(id, newParent) {
    const node = this.get(id);
    const dest = this.get(newParent);
    if (!node || !dest || dest.type !== 'dir' || node.id === ROOT) throw new Error('Cannot move there.');
    if (node.system && newParent !== ROOT) throw new Error('This is a system folder and stays where it is.');
    if (this.isInside(newParent, id)) throw new Error('A folder cannot be moved into itself.');
    const old = node.parent;
    await this._put({ ...node, parent: newParent, name: this.uniqueName(newParent, node.name), modified: Date.now() });
    this.emit('change', { parent: old });
    this.emit('change', { parent: newParent });
  }

  async remove(id) {
    const node = this.get(id);
    if (!node || node.id === ROOT) return;
    if (node.system) throw new Error('This is a system folder and cannot be deleted.');
    const doomed = [];
    const walk = (n) => { doomed.push(n); if (n.type === 'dir') for (const c of this.list(n.id)) walk(c); };
    walk(node);
    for (const n of doomed) {
      await nodes.delete(n.id);
      this.cache.delete(n.id); // after the storage, as in _put: refresh() may be reading it now
      if (n.type === 'file') await blobs.delete(n.id);
    }
    this.emit('change', { parent: node.parent });
  }

  stats() {
    let files = 0;
    let bytes = 0;
    for (const n of this.cache.values()) if (n.type === 'file') { files++; bytes += n.size || 0; }
    return { files, bytes };
  }

  /** Files and folders by a part of their name, as `name` gives it. */
  find(query, limit = 40, name = (n) => n.name) {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const out = [];
    for (const n of this.cache.values()) if (n.id !== ROOT && [n.name, name(n)].some((s) => s.toLowerCase().includes(q))) { out.push(n); if (out.length >= limit) break; }
    return out;
  }

  async wipe() {
    await nodes.clear();
    await blobs.clear();
    this.cache.clear();
    this.unsaved.clear();
    this.ready = null;
  }
}

export const vfs = new Vfs();

/** A file or folder's name on the screen: the system's own folders have one in every language. */
export const shownName = (n) => (n.system || n.id === ROOT ? tr(n.name) : n.name);
