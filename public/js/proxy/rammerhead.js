/* Rammerhead in the browser: this browser's session on the AWprox server and the addresses of proxied pages.
 * It speaks the same protocol as Ruby Network's @rubynetwork/rammerhead-browser (/newsession, /sessionexists,
 * /api/shuffleDict) and uses the address shuffling from binary-person/rammerhead (both MIT), but with timeouts and real
 * errors, so the browser only says "connected" once the server has answered, and with decoding for the address bar.
 * Rammerhead rewrites pages on the server, so it needs no service worker. */

const BASE = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz~-';
const MARK = '_rhs';
const KEY = 'awx.rh.session';
const ID = /^[a-z0-9]{32}$/;
const mod = (n, m) => ((n % m) + m) % m;

/** Rammerhead's reversible address scrambling (StrShuffler): each character moves by its position in a per-session alphabet. */
export class Shuffler {
  constructor(dictionary) { this.dictionary = dictionary; }

  shuffle(str) {
    if (str.startsWith(MARK)) return str;
    let out = '';
    for (let i = 0; i < str.length; i++) {
      const char = str.charAt(i);
      const idx = BASE.indexOf(char);
      if (char === '%' && str.length - i >= 3) out += char + str.charAt(++i) + str.charAt(++i);
      else out += idx === -1 ? char : this.dictionary.charAt(mod(idx + i, BASE.length));
    }
    return MARK + out;
  }

  unshuffle(str) {
    if (!str.startsWith(MARK)) return str;
    const s = str.slice(MARK.length);
    let out = '';
    for (let i = 0; i < s.length; i++) {
      const char = s.charAt(i);
      const idx = this.dictionary.indexOf(char);
      if (char === '%' && s.length - i >= 3) out += char + s.charAt(++i) + s.charAt(++i);
      else out += idx === -1 ? char : BASE.charAt(mod(idx - i, BASE.length));
    }
    return out;
  }
}

async function ask(url, { ms = 8000, ok = [200] } = {}) {
  let res;
  try {
    res = await fetch(url, { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(ms) });
  } catch (err) {
    throw new Error(err.name === 'TimeoutError' ? 'Rammerhead did not answer in time.' : 'Could not reach Rammerhead on this server.');
  }
  const text = (await res.text()).trim();
  if (!ok.includes(res.status)) throw Object.assign(new Error(text && text.length < 200 ? text : `Rammerhead answered HTTP ${res.status}.`), { status: res.status });
  return { status: res.status, text };
}

export class RammerheadSession {
  constructor(id, dictionary) {
    this.id = id;
    this.prefix = `/${id}/`;
    this.shuffler = dictionary ? new Shuffler(dictionary) : null;
  }

  /** The same-origin address that shows `url` through Rammerhead. */
  encode(url) { return this.prefix + (this.shuffler ? this.shuffler.shuffle(url) : url); }

  /** The real address behind a Rammerhead page address (path, query and hash), or null. */
  decode(href) {
    let u;
    try { u = new URL(href, location.href); } catch { return null; }
    if (u.origin !== location.origin) return null;
    const m = u.pathname.match(/^\/([a-z0-9]{32})(?:[*!][^/]*)?\/(.*)$/s);
    if (!m || m[1] !== this.id) return null;
    const rest = m[2] + u.search + u.hash;
    const real = this.shuffler ? this.shuffler.unshuffle(rest) : rest;
    return /^https?:\/\//i.test(real) ? real : null;
  }

  /** Ends this session on the server (its cookies and site data go with it). */
  async forget() {
    try { localStorage.removeItem(KEY); } catch { /* storage blocked */ }
    await fetch(`/deletesession?id=${this.id}`, { cache: 'no-store' }).catch(() => {});
  }
}

/** This browser's Rammerhead session: the saved one while it exists and works from this network, otherwise a new one. */
export async function connectRammerhead() {
  const info = await fetch('/api/proxy/info', { cache: 'no-store', signal: AbortSignal.timeout(6000) }).then((r) => r.json()).catch(() => null);
  if (!info?.rammerhead?.available) throw new Error(info?.rammerhead?.reason || 'Rammerhead is not available on this server.');
  let id = '';
  try { id = localStorage.getItem(KEY) || ''; } catch { /* storage blocked: a new session each time */ }
  if (ID.test(id) && (await ask(`/sessionexists?id=${id}`)).text === 'exists') {
    // Sessions are locked to the network that made them; an empty session address answers 403 from anywhere else.
    if ((await ask(`/${id}/`, { ok: [200, 403, 404] })).status === 403) id = '';
  } else id = '';
  if (!id) {
    id = (await ask('/newsession')).text;
    if (!ID.test(id)) throw new Error('Rammerhead did not create a session.');
    try { localStorage.setItem(KEY, id); } catch { /* storage blocked */ }
  }
  const raw = (await ask(`/api/shuffleDict?id=${id}`)).text;
  return new RammerheadSession(id, raw ? JSON.parse(raw) : null);
}

/** Round trip to Rammerhead itself, for the latency shown in the browser. */
export async function pingRammerhead() {
  const t0 = performance.now();
  await ask('/needpassword', { ms: 6000 });
  return { ms: Math.round(performance.now() - t0) };
}
