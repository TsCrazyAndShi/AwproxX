/* AWprox engine: how a website's cookies are kept in this browser. Shared by the server (server/awx-engine.js, for Set-Cookie
 * and the Cookie header) and every proxied page (public/ax/rt.js, for document.cookie), so the two never disagree.
 * Every proxied site shares AWprox's own address, so a site's cookie is kept under an AWprox name:
 *   axc<g>_<name>, Path=/ax/<origin>/<path>   one site only (the browser sends it to that site's addresses);
 *   axd<g>.<base64url domain>.<name>, Path=/ax/   a domain and its subdomains (sent with every engine request, sorted here).
 * Pages through Tor and I2P live under /axt/ and /axi/ instead of /ax/, so their cookies are never sent to direct pages, nor the other way.
 * <g> is the visitor's cookie generation (cookie awx_axg, changed by "Clear proxy data"): a new one drops all older cookies.
 * Proxied sites share one origin, so they can read each other's storage anyway: this sorts cookies, it does not guard them. */
(function (out) {
  const GEN = /(?:^|;\s*)awx_axg=([a-z0-9]{1,16})(?:;|$)/;
  const OURS = /^ax[cd][a-z0-9]*[_.]/;
  const IP = /^[\d.]+$|:/; // IPv4, or IPv6 (hostname "[::1]")
  // shortcut: domain cookies go with every engine request, so they share one budget (servers refuse big headers); past it a
  // new domain cookie is kept for its own site only. Keep cookies on the server per visitor if sites need more.
  const BUDGET = 6144;
  const enc = (s) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const dec = (s) => { try { return atob(s.replace(/-/g, '+').replace(/_/g, '/')); } catch { return ''; } };
  const within = (host, domain) => host === domain || host.endsWith(`.${domain}`);
  const list = (all) => String(all || '').split(/;\s*/).filter(Boolean);
  const names = (all) => { const g = GEN.exec(all || '')?.[1] || ''; return { host: `axc${g}_`, domain: `axd${g}.` }; };
  const rootOf = (base) => base.slice(0, base.indexOf('/', 1) + 1); // "/ax/", "/axt/" or "/axi/"

  /** The cookies a site would see, out of everything AWprox keeps (a Cookie header or the page's own document.cookie). */
  function visible(all, hostname) {
    const n = names(all);
    return list(all).flatMap((c) => {
      if (c.startsWith(n.host)) return [c.slice(n.host.length)];
      const dot = c.startsWith(n.domain) ? c.indexOf('.', n.domain.length) : -1;
      return dot > 0 && within(hostname, dec(c.slice(n.domain.length, dot))) ? [c.slice(dot + 1)] : [];
    }).join('; ');
  }

  /**
   * The AWprox cookie line for a site's Set-Cookie line (or, with `script`, a document.cookie assignment), or null.
   * `all` is what the browser holds now, `base` the site's /ax/<origin>/ and `hostname` its real host name.
   */
  function keep(line, { base, hostname, all, script = false }) {
    const [pair, ...attrs] = String(line).split(';').map((s) => s.trim());
    if (pair.indexOf('=') < 1) return null;
    const n = names(all);
    const kept = attrs.filter((x) => (script ? /^(expires|max-age)=/i : /^(expires|max-age)=|^httponly$/i).test(x));
    // A browser keeps 180 cookies for all of AWprox's addresses together and drops the least important, longest unused first:
    // sign-ins (sites keep those out of scripts' reach) stay longest, what scripts write (mostly statistics) goes first.
    const priority = script ? ['Priority=Low'] : kept.some((x) => /^httponly$/i.test(x)) ? ['Priority=High'] : [];
    const domain = attrs.find((x) => /^domain=/i.test(x))?.slice(7).replace(/^\./, '').toLowerCase();
    // As in browsers: only on a host name (not an IP address), for that host or a parent of it, never a bare top-level name.
    if (domain && domain.includes('.') && !IP.test(hostname) && within(hostname, domain)) {
      const name = `${n.domain}${enc(domain)}.${pair}`;
      const key = name.slice(0, name.indexOf('=') + 1);
      const held = list(all).filter((c) => c.startsWith(n.domain));
      if (held.some((c) => c.startsWith(key)) || held.reduce((size, c) => size + c.length + 2, name.length) <= BUDGET) {
        return [name, `Path=${rootOf(base)}`, ...kept, 'SameSite=Lax', ...priority].join('; ');
      }
    }
    const path = attrs.find((x) => /^path=\//i.test(x))?.slice(6) || '';
    return [`${n.host}${pair}`, `Path=${base}${path}`, ...kept, 'SameSite=Lax', ...priority].join('; ');
  }

  /**
   * Set-Cookie lines that expire cookies left from before the last "Clear proxy data".
   * shortcut: one kept under a deeper path than its site's root is only ignored until it runs out, not removed.
   */
  function stale(all, base) {
    const n = names(all);
    return list(all).filter((c) => OURS.test(c) && !c.startsWith(n.host) && !c.startsWith(n.domain))
      .map((c) => `${c.slice(0, c.indexOf('='))}=; Path=${c[2] === 'd' ? rootOf(base) : base}; Max-Age=0`);
  }

  // The page in an AWprox tab is a page of its own to its site, not a frame. The page being left says where the tab goes next in
  // this cookie, so the server can tell that page load from one of a frame inside the page (server/awx-engine.js).
  const short = (address) => { let h = 5381; for (const c of address.replace(/#.*$/, '')) h = (h * 33 + c.charCodeAt(0)) >>> 0; return h.toString(36); };
  const open = (address, root) => `awx_open=${short(address)}; Path=${root}; Max-Age=20; SameSite=Lax`;
  const opening = (all, address) => new RegExp(`(?:^|;\\s*)awx_open=${short(address)}(?:;|$)`).test(all || '');

  out.AwxCookies = { visible, keep, stale, open, opening };
})(typeof module === 'object' && module.exports ? module.exports : self);
