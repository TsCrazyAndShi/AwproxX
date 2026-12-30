/* How this browser reaches AWprox, for Settings and the consoles: as the server sees it, or as Cloudflare does when it stands in front. */
import { get } from './api.js';

/** What Cloudflare says about the visitor's own connection to it: https://<site>/cdn-cgi/trace */
async function cloudflare() {
  try {
    const text = await (await fetch('/cdn-cgi/trace', { cache: 'no-store', signal: AbortSignal.timeout(4000) })).text();
    const [protocol, group] = ['tls', 'kex'].map((name) => new RegExp(`^${name}=(\\S+)$`, 'm').exec(text)?.[1] || '');
    return protocol && protocol !== 'off' ? { protocol, group: group === 'none' ? '' : group, pq: group ? /mlkem|kyber/i.test(group) : null } : null;
  } catch { return null; }
}

/** @returns {Promise<{address: string, family: number, https: boolean, forwarded: boolean, tls: null | {protocol: string, group: string, pq: boolean | null}, by: string}>} tls.pq: null when nobody can tell */
export async function connection() {
  const c = await get('/api/connection', { timeout: 8000 });
  const edge = c.cloudflare ? await cloudflare() : null;
  return { ...c, tls: edge || c.tls, by: edge ? 'Cloudflare' : 'this server' };
}

/** The key exchange in plain words. */
export function keyExchange(tls) {
  if (!tls) return 'not known: the proxy in front of AWprox does not pass it on';
  const group = tls.group || 'key exchange not known';
  return `${tls.protocol}, ${group}${tls.pq === true ? ' (safe against quantum computers)' : tls.pq === false ? ' (classical)' : ''}`;
}
