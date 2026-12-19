/* The AWprox engine in the AWprox browser: page addresses (/ax/<base64url of the site's origin>/<path>, or /axt/... and
 * /axi/... through Tor and I2P; the same form as server/awx-engine.js and public/ax/) and a latency check. Its service workers are registered by
 * runtime.js. */
const enc = (s) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const dec = (s) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));

/** `route`: "ax" straight from this server, "axt" through Tor, "axi" through I2P. */
export function awxEncode(url, route = 'ax') {
  const u = new URL(url);
  return `/${route}/${enc(u.origin)}${u.pathname}${u.search}${u.hash}`;
}

/** The real address behind an engine address (direct, or through Tor or I2P), or null. */
export function awxDecode(href) {
  try {
    const u = new URL(href, location.href);
    const m = u.origin === location.origin && /^\/ax[ti]?\/([A-Za-z0-9_-]+)(\/[^?]*)?/.exec(u.pathname);
    return m ? new URL((m[2] || '/') + u.search + u.hash, dec(m[1])).href : null;
  } catch { return null; }
}

export async function pingAwx() {
  const t0 = performance.now();
  const r = await fetch('/ax/rt.js', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(`The AWprox engine answered HTTP ${r.status}.`);
  return { ms: Math.round(performance.now() - t0) };
}
