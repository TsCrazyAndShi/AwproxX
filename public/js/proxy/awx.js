/* The AWprox engine's addresses (server/awx-engine.js): /ax/<base64url of the site's origin>/<path>, or /axt/... and /axi/... through
 * Tor and I2P, and a latency check. A page's own address has "~" before the origin: its scripts then read the site's address
 * instead of AWprox's. Files AWprox shows itself (icons, films) have none. */
const enc = (s) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const dec = (s) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));

/** `route`: "ax" straight from this server, "axt" through Tor, "axi" through I2P. `mark`: "~" for a page. */
export function awxEncode(url, route = 'ax', mark = '') {
  const u = new URL(url);
  return `/${route}/${mark}${enc(u.origin)}${u.pathname}${u.search}${u.hash}`;
}

/** The real address behind an engine address (direct, or through Tor or I2P), or null. */
export function awxDecode(href) {
  try {
    const u = new URL(href, location.href);
    const m = u.origin === location.origin && /^\/ax[ti]?\/~?([A-Za-z0-9_-]+)(\/[^?]*)?/.exec(u.pathname);
    return m ? new URL(dec(m[1]) + (m[2] || '/') + u.search + u.hash).href : null;
  } catch { return null; }
}

/** `web`: the address websites open at. When it is not this page's, the answer's status cannot be read, only that there is one. */
export async function pingAwx(web) {
  const t0 = performance.now();
  const r = await fetch(`${web}/ax/rt.js`, { method: 'HEAD', mode: web === location.origin ? 'cors' : 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(6000) });
  if (!r.ok && r.type !== 'opaque') throw new Error(`The AWprox engine answered HTTP ${r.status}.`);
  return { ms: Math.round(performance.now() - t0) };
}
