/* Connections ("profiles") for the AWprox engine: "builtin" goes out straight from this server, "tor" and "i2p" through Tor
 * and I2P on this server (the engine's /axt/ and /axi/ addresses; `route` names a profile's address space). Each says whether it can work right now (`available`) and, if not, why
 * (`unavailableReason`), from /api/proxy/info; nothing is assumed. */
import { Emitter } from '../core/emitter.js';
import { prefs } from '../core/prefs.js';
import { get, post } from '../core/api.js';
import { auth } from '../core/auth.js';

export const BUILTIN_ID = 'builtin';
export const TOR_ID = 'tor';
export const I2P_ID = 'i2p';

class Profiles extends Emitter {
  constructor() {
    super();
    this.info = null; // /api/proxy/info result
    this.infoError = null;
    auth.on('change', () => this.emit('change')); // Tor and I2P depend on being signed in
  }

  async loadInfo() {
    try {
      // Who is signed in is asked alongside (no extra wait): whether Tor and I2P may be used depends on it.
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
      route: 'ax',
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
    return { id: TOR_ID, name: 'Through Tor', builtIn: true, tor: true, route: 'axt', available: !why, unavailableReason: why };
  }

  /** "Through I2P": like Tor, never falls back to the direct connection. `out`: what leads from there to ordinary websites now ('' for nothing). */
  i2p() {
    const info = this.info;
    const why = !auth.isAccount ? 'Sign in to use I2P.' : !info?.i2p ? 'I2P is not set up on this server.' : info.i2p.ok === null ? 'I2P is still starting on the server. That can take a few minutes.' : !info.i2p.ok ? 'I2P is not reachable on the server right now.' : '';
    return { id: I2P_ID, name: 'Through I2P', builtIn: true, i2p: true, route: 'axi', available: !why, unavailableReason: why, out: info?.i2p?.out || '' };
  }

  all() {
    return [this.builtin(), this.tor(), this.i2p()];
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

  /** The network that was chosen: 'Tor', 'I2P' or ''. Also while it is not there: nothing may go around it then either. */
  get network() {
    return { [TOR_ID]: 'Tor', [I2P_ID]: 'I2P' }[prefs.get('proxy.profile')] || '';
  }

  /** Whether a website offers post-quantum key exchange. The server asks the website directly, so not while Tor or I2P is chosen. */
  async askSecurity(url) {
    if (this.network) throw new Error(`Not checked: asking would go around ${this.network}.`);
    return post('/api/proxy/security', { url }, { timeout: 20000 });
  }

  setActive(id) {
    if (!this.get(id)) return;
    prefs.set('proxy.profile', id);
    this.emit('change');
  }
}

export const profiles = new Profiles();
