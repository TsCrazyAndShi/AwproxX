/* Storage helpers: namespaced localStorage JSON + tiny IndexedDB key/value stores.
 * Both fall back to memory when the browser blocks persistent storage, and report that honestly
 * through `storageStatus()` so the UI never pretends data is saved when it is not. */
import { Emitter } from './emitter.js';

const PREFIX = 'awx.';
const memory = new Map();
let lsOk = null;

function localStorageAvailable() {
  if (lsOk !== null) return lsOk;
  try {
    const k = `${PREFIX}__probe`;
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    lsOk = true;
  } catch {
    lsOk = false;
  }
  return lsOk;
}

export const local = {
  get(key, fallback = null) {
    try {
      const raw = localStorageAvailable() ? localStorage.getItem(PREFIX + key) : memory.get(PREFIX + key) ?? null;
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    const raw = JSON.stringify(value);
    let ok = true;
    try {
      if (localStorageAvailable()) localStorage.setItem(PREFIX + key, raw);
      else memory.set(PREFIX + key, raw);
    } catch {
      memory.set(PREFIX + key, raw);
      ok = false;
    }
    // Same-tab change notice (the browser's own storage event only reaches other tabs). Account sync listens for it.
    try { window.dispatchEvent(new CustomEvent('awx:local', { detail: { key } })); } catch { /* no window */ }
    return ok;
  },
  remove(key) {
    try {
      if (localStorageAvailable()) localStorage.removeItem(PREFIX + key);
    } catch { /* ignore */ }
    memory.delete(PREFIX + key);
  },
  keys(prefix = '') {
    const out = [];
    try {
      if (localStorageAvailable()) {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith(PREFIX + prefix)) out.push(k.slice(PREFIX.length));
        }
      }
    } catch { /* ignore */ }
    for (const k of memory.keys()) if (k.startsWith(PREFIX + prefix) && !out.includes(k.slice(PREFIX.length))) out.push(k.slice(PREFIX.length));
    return out;
  },
  clearAll() {
    for (const k of this.keys()) this.remove(k);
  },
  get persistent() {
    return localStorageAvailable();
  },
};

export const session = {
  get(key, fallback = null) {
    try {
      const raw = sessionStorage.getItem(PREFIX + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      sessionStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch { /* ignore */ }
  },
  remove(key) {
    try {
      sessionStorage.removeItem(PREFIX + key);
    } catch { /* ignore */ }
  },
};

// ---------------------------------------------------------------------------
// IndexedDB key/value store (one database per store name)
// ---------------------------------------------------------------------------
const idbState = { available: typeof indexedDB !== 'undefined', failed: new Set() };

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
  });
}

const NO_ROOM = 'This browser has no room left.';
const noRoom = (err) => err?.name === 'QuotaExceededError';

/** Waits until the browser has really kept what was written: a full one takes every put() and drops it afterwards. */
function kept(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(noRoom(transaction.error) ? new Error(NO_ROOM) : transaction.error || new Error('This browser could not save it.'));
  });
}

export function createIdbStore(name) {
  const dbName = `awx-${name}`;
  const fallback = new Map();
  const events = new Emitter();
  let dbPromise = null;
  let usingFallback = !idbState.available;
  let full = false; // the disk had no room even to open the database: nothing can be read now, and nothing saved

  function open() {
    if (usingFallback) return Promise.resolve(null);
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      let req;
      try {
        req = indexedDB.open(dbName, 1);
      } catch {
        usingFallback = true;
        idbState.failed.add(name);
        return resolve(null);
      }
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('s')) req.result.createObjectStore('s');
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      req.onerror = req.onblocked = (e) => {
        full = e.type === 'error' && noRoom(req.error);
        usingFallback = true;
        idbState.failed.add(name);
        resolve(null);
      };
    });
    return dbPromise;
  }

  async function tx(mode, fn) {
    const db = await open();
    if (!db) return fn(null);
    const store = db.transaction('s', mode).objectStore('s');
    return fn(store);
  }

  return {
    name,
    events,
    get persistent() {
      return !usingFallback;
    },
    async get(key) {
      return tx('readonly', (s) => (s ? reqToPromise(s.get(key)) : fallback.get(key)));
    },
    /** Settles once the browser has kept the value; rejects with a reason that can be shown when it did not. */
    async set(key, value) {
      await tx('readwrite', (s) => {
        if (!s && full) throw new Error(NO_ROOM);
        if (!s) { fallback.set(key, value); return undefined; }
        s.put(value, key);
        s.transaction.commit?.(); // now: a browser drops what is still open when its page goes away
        return kept(s.transaction);
      });
      events.emit('change', { key, type: 'set' });
    },
    async delete(key) {
      await tx('readwrite', (s) => (s ? reqToPromise(s.delete(key)) : void fallback.delete(key)));
      events.emit('change', { key, type: 'delete' });
    },
    async keys() {
      return tx('readonly', (s) => (s ? reqToPromise(s.getAllKeys()) : [...fallback.keys()]));
    },
    async entries() {
      return tx('readonly', async (s) => {
        if (!s) return [...fallback.entries()];
        const [keys, values] = await Promise.all([reqToPromise(s.getAllKeys()), reqToPromise(s.getAll())]);
        return keys.map((k, i) => [k, values[i]]);
      });
    },
    async count() {
      return tx('readonly', (s) => (s ? reqToPromise(s.count()) : fallback.size));
    },
    async clear() {
      await tx('readwrite', (s) => (s ? reqToPromise(s.clear()) : fallback.clear()));
      events.emit('change', { type: 'clear' });
    },
  };
}

export async function storageStatus() {
  const idb = createIdbStore('__probe');
  let idbOk = false;
  try {
    await idb.set('x', 1);
    idbOk = idb.persistent && (await idb.get('x')) === 1;
    await idb.delete('x');
  } catch {
    idbOk = false;
  }
  let estimate = null;
  try {
    estimate = (await navigator.storage?.estimate?.()) || null;
  } catch { /* ignore */ }
  return { localStorage: local.persistent, indexedDB: idbOk, estimate };
}
