/* Connections ("profiles") for the AWprox engine: "builtin" goes out straight from this server, "tor" through Tor on this
 * server (the engine's /axt/ addresses). Each says whether it can work right now (`available`) and, if not, why
 * (`unavailableReason`), from /api/proxy/info; nothing is assumed. */
import { Emitter } from '../core/emitter.js';
import { prefs } from '../core/prefs.js';
import { get } from '../core/api.js';
import { auth } from '../core/auth.js';

export const BUILTIN_ID = 'builtin';
export const TOR_ID = 'tor';

class Profiles extends Emitter {
  constructor() {
    super();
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
    const on = Boolean(info?.awprox?.enabled);
    return {
      id: BUILTIN_ID,
      name: 'This server (built-in)',
      builtIn: true,
      available: on,
      unavailableReason: !info ? this.infoError || 'The AWprox X server did not answer.' : on ? '' : 'The proxy is turned off on this server (PROXY_ENABLED=false).',
    };
  }

  /**
   * "Through Tor". Choosing it never falls back to the direct connection: `available` says whether it can work right now,
   * and `unavailableReason` why not.
   */
  tor() {
    const info = this.info;
    const why = !auth.isAccount ? 'Sign in to use Tor.' : !info?.tor ? 'Tor is not set up on this server.' : info.tor.ok !== true ? 'Tor is not reachable on the server right now.' : '';
    return { id: TOR_ID, name: 'Through Tor', builtIn: true, tor: true, available: !why, unavailableReason: why };
  }

  all() {
    return [this.builtin(), this.tor()];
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
}

export const profiles = new Profiles();
