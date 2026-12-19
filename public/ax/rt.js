/* AWprox engine, inside every proxied page (put first in <head> by server/awx-engine.js). Keeps the page inside the engine:
 * links, forms, window.open, history, frames, workers and WebSockets get engine addresses (/ax/<origin>/..., or /axt/... and
 * /axi/... on a page through Tor or I2P, which keeps everything it opens there), document.cookie shows only this site's cookies, and
 * messages from other engine pages report their real origin. The page's own scripts are not rewritten: inside a frame
 * the page's address shows the site's own path (see "Address" below), but location.host is still AWprox's. */
(() => {
  if (window.__awxEngine) return;
  window.__awxEngine = true;
  const enc = (s) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const dec = (s) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const ADDRESS = /^\/(ax[ti]?)\/([A-Za-z0-9_-]+)(\/[^?]*)?/;
  const here = ADDRESS.exec(location.pathname);
  if (!here) return;
  const root = `/${here[1]}/`; // "/ax/", or "/axt/" and "/axi/" through Tor and I2P
  const origin = dec(here[2]);
  window.__awxEngine = origin; // the site, for AWprox's browser and other engine pages: inside a frame the address does not say
  const base = `${root}${here[2]}/`;
  /** An address of this page's own kind (an address of the other kind is moved over to this one). */
  const engine = (u) => u.origin === location.origin && u.pathname.startsWith(root);

  /** The real URL for any URL the page uses (an engine address is decoded; a site-root one on AWprox belongs to this site). */
  function real(href) {
    const u = new URL(String(href), document.baseURI);
    if (u.origin !== location.origin) return u;
    const m = ADDRESS.exec(u.pathname);
    return m ? new URL((m[3] || '/') + u.search + u.hash, dec(m[2])) : new URL(u.pathname + u.search + u.hash, origin);
  }
  /** The engine address for a URL; blob:, data:, javascript: and other non-web addresses are left alone. */
  function to(href) {
    let u;
    try { u = real(href); } catch { return href; }
    return /^https?:$/.test(u.protocol) ? `${root}${enc(u.origin)}${u.pathname}${u.search}${u.hash}` : href;
  }

  // Address: inside a frame (AWprox's browser, games) the page shows the site's own path, /explore and not /ax/<origin>/explore,
  // because client-side routers (TikTok, Next.js, React Router) pick the view from location.pathname. Chrome keeps cookies and
  // the service worker on the address the page opened at, so those stay right. A history entry the page leaves gets the
  // engine address back, so Back from another page loads it through the engine. In its own browser tab a page keeps the
  // engine address: F5 there reloads the address shown, and only the engine can serve that.
  // shortcut: an entry left by a history change this script did not hook keeps the site's path, so Back from another page
  // to it reaches AWprox, not the site. Hook History in new frames (YouTube's trick) if that shows up.
  const { pushState: push, replaceState: replace } = History.prototype;
  const mirror = self !== top;
  /** The address to show for a URL: this site's own path inside a frame, else the engine address. */
  const shown = (href) => { const u = real(href); return mirror && u.origin === origin ? u.pathname + u.search + u.hash : to(href); };
  const show = () => replace.call(history, history.state, '', shown(location.href));
  const restore = () => replace.call(history, history.state, '', to(location.href));
  History.prototype.pushState = function (state, title, url) {
    const next = shown(url ?? location.href);
    if (mirror) restore();
    try { return push.call(this, state, title, next); } catch (err) { if (mirror) show(); throw err; }
  };
  History.prototype.replaceState = function (state, title, url) { return url == null ? replace.call(this, state, title) : replace.call(this, state, title, shown(url)); };
  if (mirror) {
    show();
    addEventListener('pagehide', restore);
    addEventListener('pageshow', (e) => { if (e.persisted) show(); });
    addEventListener('popstate', () => { if (engine(location)) show(); }, true); // Back onto an entry left with the engine address
  }

  const open = window.open;
  window.open = function (url, ...rest) { return open.call(this, url ? to(url) : url, ...rest); };

  // Links and forms are fixed as they are used (this also covers browsers without the Navigation API).
  const link = (e) => {
    const a = e.target.closest?.('a[href], area[href]');
    if (!a || /^\s*(#|javascript:|mailto:|tel:|blob:|data:)/i.test(a.getAttribute('href'))) return;
    a.setAttribute('href', to(a.href));
    let inAwprox = false; // AWprox itself is the parent, so "leave the frame" would mean "leave AWprox"
    try { inAwprox = !parent.__awxEngine; } catch { /* parent on another site */ }
    if (inAwprox && /^_(top|parent)$/i.test(a.target)) a.target = '_self';
  };
  addEventListener('click', link, true);
  addEventListener('auxclick', link, true);
  const fixForm = (form, submitter) => {
    if (submitter?.hasAttribute?.('formaction')) submitter.setAttribute('formaction', to(submitter.formAction));
    form.setAttribute('action', to(form.action));
  };
  addEventListener('submit', (e) => fixForm(e.target, e.submitter), true);
  const submit = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function () { fixForm(this); return submit.call(this); };

  // Any other navigation that would leave the engine (location.href = ..., location.assign ...) goes to its engine address.
  window.navigation?.addEventListener('navigate', (e) => {
    const dest = new URL(e.destination.url);
    if (!/^https?:$/.test(dest.protocol) || engine(dest) || e.formData) return;
    // A history change made with a History function this script did not hook (YouTube takes clean ones from a new frame):
    // let it happen (inside a frame the site's path is the address to show), then, in a tab of its own, put the address back
    // under the engine with the same state. Loading the engine address instead reloaded such a page over and over.
    if (e.destination.sameDocument) {
      if (!mirror) navigation.addEventListener('currententrychange', () => history.replaceState(history.state, '', location.href), { once: true });
      return;
    }
    if (!e.cancelable) return;
    e.preventDefault();
    if (e.navigationType === 'push') location.assign(to(dest.href)); else location.replace(to(dest.href)); // Reload too: the address shown is the site's path
  });

  // Frames: a src set by a script, by markup or later on.
  const frameSrc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'src');
  Object.defineProperty(HTMLIFrameElement.prototype, 'src', { ...frameSrc, set(v) { frameSrc.set.call(this, to(v)); } });
  const fixFrame = (el) => {
    const src = el.getAttribute('src');
    if (src && !/^\s*(about:|javascript:|data:|blob:)/i.test(src) && !engine(new URL(el.src))) el.setAttribute('src', to(el.src));
  };
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'attributes') { if (/^I?FRAME$/.test(r.target.tagName)) fixFrame(r.target); continue; }
      for (const n of r.addedNodes) if (n.nodeType === 1) for (const el of [n, ...n.querySelectorAll('iframe, frame')]) if (/^I?FRAME$/.test(el.tagName)) fixFrame(el);
    }
  }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });

  for (const name of ['Worker', 'SharedWorker']) {
    if (window[name]) window[name] = new Proxy(window[name], { construct: (T, [url, opts]) => new T(to(url), opts) });
  }
  if (window.ServiceWorkerContainer) ServiceWorkerContainer.prototype.register = () => Promise.reject(new DOMException('Sites cannot add service workers inside the AWprox engine.', 'SecurityError'));

  // WebSockets go through /ax/ws/<the real ws(s) URL>/<this page's origin> (/axt/ws/..., /axi/ws/... through Tor or I2P) on the server.
  window.WebSocket = new Proxy(window.WebSocket, {
    construct(T, [url, protocols]) {
      let u = new URL(String(url), document.baseURI);
      if (u.host === location.host) u = real(location.origin + u.pathname + u.search); // relative or site-root: this site's
      const full = `${/^(https|wss):$/.test(u.protocol) ? 'wss' : 'ws'}://${u.host}${u.pathname}${u.search}`;
      return new T(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${root}ws/${enc(full)}/${enc(origin)}`, protocols);
    },
  });

  // Cookies: kept under AWprox names by the same rules the server uses for Set-Cookie (public/ax/cookies.js, loaded first).
  const jar = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie');
  const { keep, visible } = self.AwxCookies;
  const hostname = new URL(origin).hostname;
  Object.defineProperty(Document.prototype, 'cookie', {
    configurable: true,
    get() { return visible(jar.get.call(this), hostname); },
    set(v) { const c = keep(v, { base, hostname, all: jar.get.call(this), script: true }); if (c) jar.set.call(this, c); },
  });

  // Messages: every engine page shares AWprox's origin, so a site's own origin checks are made against the real ones.
  const post = window.postMessage;
  window.postMessage = function (message, target, transfer) {
    if (typeof target === 'string') return post.call(this, message, target === '/' ? target : '*', transfer);
    return post.call(this, message, target && { ...target, targetOrigin: '*' });
  };
  const from = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'origin');
  Object.defineProperty(MessageEvent.prototype, 'origin', {
    configurable: true,
    get() {
      const o = from.get.call(this);
      if (o !== location.origin) return o;
      try { const w = this.source; return typeof w.__awxEngine === 'string' ? w.__awxEngine : real(w.location.href).origin; } catch { return origin; }
    },
  });
})();
