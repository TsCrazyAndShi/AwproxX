/**
 * What makes Rammerhead pages themselves load faster and more completely (runs in its process, rammerhead-child.mjs):
 *
 *  - Its page script is served with its storage sync switched off. That sync opens with a *synchronous* request, made by
 *    every page and every frame in it, which froze the page for a full round trip each time (the sync itself is off).
 *  - Ad and tracker blocking, as the service worker does for Scramjet and Ultraviolet (public/sw-block.js, same list).
 *    It follows the visitor's Settings > Proxy switch, which their browser passes along (awx_rh_ads cookie). Blocked
 *    requests are answered at once and never contact the ad server; ad frames, which each load Rammerhead's scripts
 *    again, never start. This is the biggest saving on ad-funded sites.
 *  - Requests that escaped Rammerhead's rewriting (a page asking this server for its own /static/... file) are sent on
 *    to the real site in the same session instead of failing with this server's 404, so those files load.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const PROXIED = /^\/([a-z0-9]{32})((?:[*!][^/]*)?)\/(.*)$/s;

export async function installPageSpeedups({ proxyServer, sessionStore, rhRoot }) {
  const { blockedUrl } = createRequire(import.meta.url)('../public/sw-block.js');
  const StrShuffler = (await import(pathToFileURL(path.join(rhRoot, 'src', 'util', 'StrShuffler.js')).href)).default;
  const shufflers = new Map();
  const shufflerFor = (session) => {
    if (!session?.shuffleDict) return null;
    let s = shufflers.get(session.shuffleDict);
    if (!s) { if (shufflers.size > 500) shufflers.clear(); s = new StrShuffler(session.shuffleDict); shufflers.set(session.shuffleDict, s); }
    return s;
  };
  /** The real address behind the part of a Rammerhead address after the session. */
  const realOf = (session, rest) => { const s = shufflerFor(session); return s ? s.unshuffle(rest) : rest; };

  // 1. The page script, without the synchronous storage-sync request.
  const file = path.join(rhRoot, 'src', 'client', process.env.DEVELOPMENT ? 'rammerhead.js' : 'rammerhead.min.js');
  const content = Buffer.concat([Buffer.from('window.rammerheadDisableLocalStorageImplementation=true;\n'), fs.readFileSync(file)]);
  proxyServer.unRegisterRoute('/rammerhead.js', 'GET');
  proxyServer.GET('/rammerhead.js', { content, contentType: 'application/x-javascript' });

  proxyServer.addToOnRequestPipeline((req, res, _serverInfo, isRoute) => {
    if (isRoute) return undefined;
    const m = req.url.match(PROXIED);
    if (m) {
      // 2. Ads and trackers.
      if (req.headers['x-awx-block-ads'] !== '1') return undefined;
      const session = sessionStore.get(m[1]);
      if (!session || !blockedUrl(realOf(session, m[3]))) return undefined;
      res.writeHead(204, { 'cache-control': 'no-store', 'x-awx-blocked': '1' });
      res.end();
      return true;
    }
    // 3. A request that escaped rewriting: the page that made it is a Rammerhead page (its referrer says so).
    let ref;
    try { ref = new URL(req.headers.referer); } catch { return undefined; }
    const r = (ref.pathname + ref.search).match(PROXIED);
    const session = r && sessionStore.get(r[1]);
    if (!session) return undefined;
    let dest;
    try { dest = new URL(req.url, realOf(session, r[3])); } catch { return undefined; }
    if (dest.protocol !== 'https:' && dest.protocol !== 'http:') return undefined;
    const kind = req.headers['sec-fetch-dest'];
    const flag = kind === 'script' || kind === 'worker' || kind === 'sharedworker' ? '!s' : kind === 'iframe' || kind === 'frame' ? '!i' : '';
    const s = shufflerFor(session);
    res.writeHead(307, { location: `/${r[1]}${flag}/${s ? s.shuffle(dest.href) : dest.href}`, 'cache-control': 'no-store' });
    res.end();
    return true;
  });
}
