/* AWprox engine, inside every proxied page (put first in <head> by server/awx-engine.js). Keeps the page inside the engine:
 * links, forms, window.open, history, frames, workers and WebSockets get engine addresses (/ax/<origin>/..., or /axt/...
 * on a page through Tor, which keeps everything it opens on Tor), document.cookie shows only this site's cookies, and
 * messages from other engine pages report their real origin. The page's own scripts are not rewritten, so location
 * still shows the AWprox address. */
(() => {
  if (window.__awxEngine) return;
  window.__awxEngine = true;
  const enc = (s) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const dec = (s) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const ADDRESS = /^\/(axt?)\/([A-Za-z0-9_-]+)(\/[^?]*)?/;
  const here = ADDRESS.exec(location.pathname);
  if (!here) return;
  const root = `/${here[1]}/`; // "/ax/", or "/axt/" through Tor
  const origin = dec(here[2]);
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

  // History: the address stays under /ax/<origin>/, so reloads, the address bar and the service worker stay right.
  for (const name of ['pushState', 'replaceState']) {
    const fn = History.prototype[name];
    History.prototype[name] = function (state, title, url) { return url == null ? fn.call(this, state, title) : fn.call(this, state, title, to(url)); };
  }

  const open = window.open;
  window.open = function (url, ...rest) { return open.call(this, url ? to(url) : url, ...rest); };

  // Links and forms are fixed as they are used (this also covers browsers without the Navigation API).
  const link = (e) => {
    const a = e.target.closest?.('a[href], area[href]');
    if (!a || /^\s*(#|javascript:|mailto:|tel:|blob:|data:)/i.test(a.getAttribute('href'))) return;
    a.setAttribute('href', to(a.href));
    let inAwprox = false; // AWprox itself is the parent, so "leave the frame" would mean "leave AWprox"
    try { inAwprox = !ADDRESS.test(parent.location.pathname); } catch { /* parent on another site */ }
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
    // let it happen, then put the address back under the engine with the same state. Loading the engine address instead
    // reloaded such a page over and over.
    if (e.destination.sameDocument) {
      navigation.addEventListener('currententrychange', () => history.replaceState(history.state, '', location.href), { once: true });
      return;
    }
    if (!e.cancelable) return;
    e.preventDefault();
    if (e.navigationType === 'replace') location.replace(to(dest.href)); else location.assign(to(dest.href));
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

  // WebSockets go through /ax/ws/<the real ws(s) URL>/<this page's origin> (/axt/ws/... through Tor) on the server.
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
      try { return real(this.source.location.href).origin; } catch { return origin; }
    },
  });
})();
