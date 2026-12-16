/* The AWprox engine in the AWprox browser: page addresses (/ax/<base64url of the site's origin>/<path>, the same form as
 * server/awx-engine.js and public/ax/) and a check that this server runs it. Its service worker is registered by runtime.js. */
const enc = (s) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const dec = (s) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));

export function awxEncode(url) {
  const u = new URL(url);
  return `/ax/${enc(u.origin)}${u.pathname}${u.search}${u.hash}`;
}

/** The real address behind an engine address, or null. */
export function awxDecode(href) {
  try {
    const u = new URL(href, location.href);
    const m = u.origin === location.origin && /^\/ax\/([A-Za-z0-9_-]+)(\/[^?]*)?/.exec(u.pathname);
    return m ? new URL((m[2] || '/') + u.search + u.hash, dec(m[1])).href : null;
  } catch { return null; }
}

export async function awxAvailable() {
  const info = await fetch('/api/proxy/info', { cache: 'no-store', signal: AbortSignal.timeout(6000) }).then((r) => r.json()).catch(() => null);
  if (!info?.awprox?.enabled) throw new Error('The AWprox engine is not running on this server.');
}

export async function pingAwx() {
  const t0 = performance.now();
  const r = await fetch('/ax/rt.js', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(`The AWprox engine answered HTTP ${r.status}.`);
  return { ms: Math.round(performance.now() - t0) };
}
