/* Game catalog: now.gg games (Android games that stream, and web games), plus any now.gg game a visitor adds by its link.
 * The list ships with the page (nowgg-data.js), so there is nothing to download before the hub can draw. */
import { Emitter } from '../core/emitter.js';
import { local } from '../core/storage.js';
import { hueFrom } from '../core/dom.js';
import { GAMES, BUILT_AT } from './nowgg-data.js';

const CUSTOM_KEY = 'cloud.custom';
const MAX_CUSTOM = 60;
export const MY_GENRE = 'Added by you';

/** Reads a now.gg game address (an /apps/... page or a /play/... link). Returns { id, url, name } or null. */
export function parseNowggLink(text) {
  let u;
  try { u = new URL(String(text || '').trim().replace(/^(?!https?:)/i, 'https://')); } catch { return null; }
  if (!/^(www\.)?now\.gg$/i.test(u.hostname)) return null;
  const m = u.pathname.match(/^\/(?:apps|play)\/([a-z0-9-]+)\/(\d{1,9})\/([a-z0-9._-]+?)(?:\.html)?\/?$/i);
  if (!m) return null;
  const [, dev, id, slug] = m;
  const name = slug.replace(/[-_.]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).trim().slice(0, 60);
  return { id, url: `https://now.gg/play/${dev.toLowerCase()}/${id}/${slug}`, name };
}

const prepare = (g) => Object.assign(g, { hue: hueFrom(g.name), _search: `${g.name} ${g.dev} ${g.genre}`.toLowerCase() });

class Catalog extends Emitter {
  constructor() {
    super();
    this.builtAt = BUILT_AT;
    this.base = GAMES.map((g) => prepare({ ...g }));
    this.load();
    window.addEventListener('storage', (e) => { if (e.key === `awx.${CUSTOM_KEY}`) { this.load(); this.emit('change'); } });
  }

  load() {
    const known = new Set(this.base.map((g) => g.id));
    this.custom = (local.get(CUSTOM_KEY, []) || []).filter((g) => g && /^\d+$/.test(g.id) && parseNowggLink(g.url) && !known.has(g.id))
      .map((g) => prepare({ id: g.id, name: String(g.name || 'now.gg game').slice(0, 60), dev: '', genre: MY_GENRE, rating: 0, url: parseNowggLink(g.url).url, rank: 9999, icon: '', custom: true, addedAt: g.addedAt || 0 }));
    this.games = [...this.base, ...this.custom];
    this.byId = new Map(this.games.map((g) => [g.id, g]));
    // Games folded into another (`was`, such as the single Roblox games into Roblox): old links and saved games find it.
    this.moved = new Map(this.base.flatMap((g) => (g.was || []).filter((id) => !this.byId.has(id)).map((id) => [id, g])));
  }

  get(id) { return this.byId.get(String(id)) || this.moved.get(String(id)) || null; }

  /** Adds a now.gg game from its link. Throws an Error with a readable message. */
  addCustom(link, name = '') {
    const parsed = parseNowggLink(link);
    if (!parsed) throw new Error('Paste a now.gg game link, such as https://now.gg/apps/.../1234/game-name.html');
    if (this.byId.has(parsed.id)) throw new Error(`${this.byId.get(parsed.id).name} is already in the list.`);
    const list = local.get(CUSTOM_KEY, []) || [];
    if (list.length >= MAX_CUSTOM) throw new Error(`You can add up to ${MAX_CUSTOM} games.`);
    list.push({ id: parsed.id, name: String(name).trim().slice(0, 60) || parsed.name, url: parsed.url, addedAt: Date.now() });
    local.set(CUSTOM_KEY, list);
    this.load();
    this.emit('change');
    return this.get(parsed.id);
  }

  removeCustom(id) {
    local.set(CUSTOM_KEY, (local.get(CUSTOM_KEY, []) || []).filter((g) => g?.id !== id));
    this.load();
    this.emit('change');
  }

  genreList() {
    const m = new Map();
    for (const g of this.games) m.set(g.genre, (m.get(g.genre) || 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name, count]) => ({ name, count }));
  }

  tagged(tag) { return this.base.filter((g) => g.tag === tag); }

  /** @param {{search?:string, genre?:string, sort?:string}} q */
  query({ search = '', genre = '', sort = 'popular' } = {}) {
    const terms = search.toLowerCase().split(/\s+/).filter(Boolean);
    const list = this.games.filter((g) => (!genre || g.genre === genre) && terms.every((t) => g._search.includes(t)));
    const first = terms[0];
    if (first) return list.map((g) => ({ g, s: (g.name.toLowerCase().startsWith(first) ? 2 : 0) + (g.name.toLowerCase().includes(first) ? 1 : 0) })).sort((a, b) => b.s - a.s || a.g.rank - b.g.rank).map((x) => x.g);
    if (sort === 'name') return list.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'rating') return list.sort((a, b) => b.rating - a.rating || a.rank - b.rank);
    return list.sort((a, b) => a.rank - b.rank);
  }
}

export const catalog = new Catalog();
