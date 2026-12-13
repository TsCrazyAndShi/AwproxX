/* Server profiles: where the proxy sends its traffic.
 * A profile is { id, name, kind: 'wisp' | 'bare', url, transport?: 'epoxy' | 'libcurl', mux?: boolean }.
 * `mux` chooses the connection: true = the shared BareMux worker, false = a direct connection for Scramjet,
 * missing = follow Settings > Proxy > Connection. Ultraviolet always uses BareMux.
 * The "builtin" profile points at the AWprox X server that served this page. It only counts as
 * available when /api/proxy/info says the backend is running; nothing is assumed. */
import { Emitter } from '../core/emitter.js';
import { local } from '../core/storage.js';
import { prefs } from '../core/prefs.js';
import { uid } from '../core/dom.js';
import { get } from '../core/api.js';
import { auth } from '../core/auth.js';

const KEY = 'proxy.profiles';
export const BUILTIN_ID = 'builtin';
export const TOR_ID = 'tor';

export function normalizeWispUrl(input) {
  let v = String(input || '').trim();
  if (!v) throw new Error('Enter a Wisp server address.');
  if (/^https?:\/\//i.test(v)) v = v.replace(/^http/i, 'ws');
  else if (!/^wss?:\/\//i.test(v)) v = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${v}`;
  let u;
  try {
    u = new URL(v);
  } catch {
    throw new Error('That does not look like a valid address.');
  }
  if (!['ws:', 'wss:'].includes(u.protocol)) throw new Error('Wisp addresses start with ws:// or wss://');
  if (location.protocol === 'https:' && u.protocol === 'ws:' && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) {
    throw new Error('This page is secure (https), so the Wisp server must use wss://');
  }
  if (!u.pathname.endsWith('/')) u.pathname += '/';
  return u.toString();
}

export function normalizeBareUrl(input) {
  let v = String(input || '').trim();
  if (!v) throw new Error('Enter a Bare server address.');
  if (!/^https?:\/\//i.test(v)) v = `https://${v}`;
  let u;
  try {
    u = new URL(v);
  } catch {
    throw new Error('That does not look like a valid address.');
  }
  if (location.protocol === 'https:' && u.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) {
    throw new Error('This page is secure (https), so the Bare server must use https://');
  }
  if (!u.pathname.endsWith('/')) u.pathname += '/';
  return u.toString();
}

/** 'baremux' -> true, 'direct' -> false, anything else -> undefined (follow the global setting). */
const muxValue = (v) => (v === 'baremux' || v === true ? true : v === 'direct' || v === false ? false : undefined);

class Profiles extends Emitter {
  constructor() {
    super();
    this.custom = local.get(KEY, []).filter((p) => p && p.id && p.url && (p.kind === 'wisp' || p.kind === 'bare'));
    this.info = null; // /api/proxy/info result
    this.infoError = null;
    auth.on('change', () => this.emit('change')); // Tor depends on being signed in
  }

  async loadInfo() {
    try {
      // Who is signed in is asked alongside (no extra wait): whether Tor may be used depends on it.
      [this.info] = await Promise.all([get('/api/proxy/info', { timeout: 6000 }), auth.ready ? null : auth.refresh()]);
      this.infoError = null;
    } catch (err) {
      this.info = null;
      this.infoError = err.message;
    }
    this.emit('change');
    return this.info;
  }

  builtin() {
    const info = this.info;
    const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wisp = info?.wisp?.path ? `${wsProto}//${location.host}${info.wisp.path}` : null;
    const bare = info?.bare?.path ? `${location.origin}${info.bare.path}` : null;
    const kind = wisp ? 'wisp' : bare ? 'bare' : null;
    return {
      id: BUILTIN_ID,
      name: 'This server (built-in)',
      builtIn: true,
      kind: kind || 'wisp',
      url: wisp || bare || '',
      wispUrl: wisp,
      bareUrl: bare,
      available: Boolean(info?.enabled && kind),
      unavailableReason: !info ? this.infoError || 'The AWprox X server did not answer.' : !info.enabled ? 'The built-in proxy is turned off on this server (PROXY_ENABLED=false).' : !kind ? 'The server has no Wisp or Bare backend loaded.' : '',
    };
  }

  /**
   * "Through Tor": this server's /tor/ address. The address is always there, so choosing Tor never falls back to the
   * direct server; `available` says whether it can work right now, and `unavailableReason` why not.
   */
  tor() {
    const info = this.info;
    const url = `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}${info?.tor?.path || '/tor/'}`;
    const why = !auth.isAccount ? 'Sign in to use Tor.' : !info?.tor ? 'Tor is not set up on this server.' : info.tor.ok !== true ? 'Tor is not reachable on the server right now.' : '';
    return { id: TOR_ID, name: 'Through Tor', builtIn: true, tor: true, kind: 'wisp', transport: 'epoxy', url, wispUrl: url, available: !why, unavailableReason: why };
  }

  all() {
    return [this.builtin(), this.tor(), ...this.custom.map((p) => ({ ...p, available: true }))];
  }

  get(id) {
    return this.all().find((p) => p.id === id) || null;
  }

  activeId() {
    const id = prefs.get('proxy.profile');
    return this.get(id) ? id : BUILTIN_ID;
  }

  active() {
    return this.get(this.activeId());
  }

  setActive(id) {
    if (!this.get(id)) return;
    prefs.set('proxy.profile', id);
    this.emit('change');
  }

  _save() {
    local.set(KEY, this.custom);
    this.emit('change');
  }

  /** Validate form input and return a profile object without saving it. Throws a readable Error. */
  build({ name, kind, url, transport, mux }) {
    const clean = kind === 'bare' ? normalizeBareUrl(url) : normalizeWispUrl(url);
    return {
      id: uid('p_'),
      name: String(name || '').trim().slice(0, 60) || new URL(clean).host,
      kind: kind === 'bare' ? 'bare' : 'wisp',
      url: clean,
      transport: kind === 'wisp' ? (transport === 'libcurl' ? 'libcurl' : 'epoxy') : 'bare',
      ...(muxValue(mux) === undefined ? {} : { mux: muxValue(mux) }),
      createdAt: Date.now(),
      available: true,
    };
  }

  add(form) {
    const profile = this.build(form);
    delete profile.available;
    this.custom.push(profile);
    this._save();
    return profile;
  }

  update(id, patch) {
    const p = this.custom.find((x) => x.id === id);
    if (!p) return null;
    if (patch.name !== undefined) p.name = String(patch.name).trim().slice(0, 60) || p.name;
    if (patch.url !== undefined) p.url = p.kind === 'bare' ? normalizeBareUrl(patch.url) : normalizeWispUrl(patch.url);
    if (patch.transport !== undefined && p.kind === 'wisp') p.transport = patch.transport === 'libcurl' ? 'libcurl' : 'epoxy';
    if (patch.mux !== undefined) { const m = muxValue(patch.mux); if (m === undefined) delete p.mux; else p.mux = m; }
    this._save();
    return p;
  }

  remove(id) {
    this.custom = this.custom.filter((x) => x.id !== id);
    if (prefs.get('proxy.profile') === id) prefs.set('proxy.profile', BUILTIN_ID);
    this._save();
  }
}

export const profiles = new Profiles();
