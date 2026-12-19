/* Adapters that connect small stores to account sync: settings, bookmarks, game library, calculator, tab cloak and
 * panic key. Merges never lose data: lists are combined. (When only one device changed, the other simply takes its
 * copy, so a deletion on one device does reach the others.) */
import { local } from './storage.js';
import { prefs } from './prefs.js';
import { SETTINGS_BY_ID } from './settings-schema.js';
import { sync } from './sync.js';

const watchLocal = (keys) => (cb) => window.addEventListener('awx:local', (e) => { if (keys.includes(e.detail?.key)) cb(); });
/** The data classes only reload on the browser's cross-tab storage event, so we raise one for them. */
const poke = (keys) => { for (const k of keys) window.dispatchEvent(new StorageEvent('storage', { key: `awx.${k}` })); };
const union = (a, b) => [...new Set([...(a || []), ...(b || [])])];
const byId = (a, b) => { const m = new Map(); for (const g of [...(a || []), ...(b || [])]) if (g?.id && !m.has(g.id)) m.set(g.id, g); return [...m.values()]; };

export function mergeBookmarks(mine, theirs) {
  const seen = new Set();
  return [...(mine || []), ...(theirs || [])].filter((b) => b && b.url && !seen.has(b.url) && seen.add(b.url));
}

export function mergeGames(mine, theirs) {
  const recent = new Map();
  for (const r of [...(mine?.recent || []), ...(theirs?.recent || [])]) if (r?.id && (!recent.has(r.id) || (r.at || 0) > (recent.get(r.id).at || 0))) recent.set(r.id, r);
  return { favorites: union(mine?.favorites, theirs?.favorites), library: union(mine?.library, theirs?.library), recent: [...recent.values()].sort((x, y) => (y.at || 0) - (x.at || 0)).slice(0, 40), custom: byId(mine?.custom, theirs?.custom).slice(0, 60), apps: byId(mine?.apps, theirs?.apps).slice(0, 60) };
}

export function mergeCalc(mine, theirs) {
  const seen = new Set();
  const history = [...(mine?.history || []), ...(theirs?.history || [])].filter((x) => x && !seen.has(`${x.e}=${x.r}`) && seen.add(`${x.e}=${x.r}`)).slice(0, 25);
  return { history, mem: Number(mine?.mem) || Number(theirs?.mem) || 0 };
}

const CLOAK_OFF = { on: false, title: '', icon: 'default', href: '' };
const PANIC_OFF = { on: false, combo: 'Alt+Shift+KeyX', action: 'hide', url: '', silence: true, backup: false, backupCombo: 'Alt+Shift+KeyC' };
const isDefault = (v, base) => !v || JSON.stringify({ ...base, ...v }) === JSON.stringify(base);
/** The device with real choices wins; a fresh device (all defaults) takes the account's. */
export function mergeCloak(mine, theirs) {
  return {
    cloak: isDefault(mine?.cloak, CLOAK_OFF) ? theirs?.cloak ?? mine?.cloak : mine.cloak,
    panic: isDefault(mine?.panic, PANIC_OFF) ? theirs?.panic ?? mine?.panic : mine.panic,
  };
}

/** Settings: the latest change of each setting wins, so a new device never overwrites the account's settings with its
 * own defaults. A copy saved before per-setting times existed is a plain map and counts as the account's. */
export function mergeSettings(mine, theirs) {
  const plain = (v) => (v?.values ? { values: v.values, at: v.at || {} } : { values: v || {}, at: {} });
  const a = plain(mine);
  const b = plain(theirs);
  const out = { values: { ...a.values }, at: { ...a.at } };
  for (const [id, value] of Object.entries(b.values)) if ((b.at[id] || 0) >= (a.at[id] || 0)) { out.values[id] = value; out.at[id] = b.at[id] || 0; }
  return out;
}

export function registerSettingsSync() {
  sync.register({
    key: 'settings',
    read: () => prefs.syncable(),
    write: (v) => prefs.applySynced(mergeSettings(null, v)),
    merge: mergeSettings,
    isEmpty: (v) => !Object.keys(v.at).length,
    watch: (cb) => prefs.on('change', ({ id }) => { if (!SETTINGS_BY_ID.get(id)?.device) cb(); }),
  });
}

export function registerBookmarksSync() {
  sync.register({ key: 'bookmarks', read: () => local.get('bookmarks', []), write: (v) => { local.set('bookmarks', Array.isArray(v) ? v : []); poke(['bookmarks']); }, merge: mergeBookmarks, isEmpty: (v) => !v?.length, watch: watchLocal(['bookmarks']) });
}

const GAME_KEYS = ['cloud.favorites', 'cloud.library', 'cloud.recent', 'cloud.custom', 'cloud.apps'];
export function registerGamesSync() {
  sync.register({
    key: 'games',
    read: () => ({ favorites: local.get('cloud.favorites', []), library: local.get('cloud.library', []), recent: local.get('cloud.recent', []), custom: local.get('cloud.custom', []), apps: local.get('cloud.apps', []) }),
    write: (v) => { local.set('cloud.favorites', v?.favorites || []); local.set('cloud.library', v?.library || []); local.set('cloud.recent', v?.recent || []); local.set('cloud.custom', v?.custom || []); local.set('cloud.apps', v?.apps || []); poke(GAME_KEYS); },
    merge: mergeGames,
    isEmpty: (v) => !v.favorites.length && !v.library.length && !v.recent.length && !v.custom?.length && !v.apps?.length,
    watch: watchLocal(GAME_KEYS),
  });
}

export function registerCalcSync() {
  sync.register({
    key: 'calc',
    read: () => ({ history: local.get('calc.history', []), mem: Number(local.get('calc.mem', 0)) || 0 }),
    write: (v) => { local.set('calc.history', v?.history || []); local.set('calc.mem', Number(v?.mem) || 0); window.dispatchEvent(new Event('awx:calc-synced')); },
    merge: mergeCalc,
    isEmpty: (v) => !v.history.length && !v.mem,
    watch: watchLocal(['calc.history', 'calc.mem']),
  });
}

export function registerCloakSync() {
  sync.register({
    key: 'cloak',
    read: () => ({ cloak: prefs.get('cloak.config'), panic: prefs.get('panic.config') }),
    write: (v) => { if (v?.cloak) prefs.set('cloak.config', v.cloak); if (v?.panic) prefs.set('panic.config', v.panic); },
    merge: mergeCloak,
    isEmpty: (v) => isDefault(v.cloak, CLOAK_OFF) && isDefault(v.panic, PANIC_OFF),
    watch: (cb) => { prefs.on('change:cloak.config', cb); prefs.on('change:panic.config', cb); },
  });
}
