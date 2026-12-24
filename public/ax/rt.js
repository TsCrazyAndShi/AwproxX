/* AWprox engine, inside every page, before anything of the page itself. The server puts the files of public/ax/ and this one
 * together as one function, awx(given) (server/awx-files.js), and a page runs the same function inside the blank frames it makes.
 * It keeps the page inside the engine: links, forms, popups, frames, workers and WebSockets get engine addresses, and what the
 * engine's worker (public/ax/sw.js) never sees may not connect by itself. The page's scripts see the site's own address through
 * stand-ins (public/ax/script.js), its own cookies and its own storage. The page in an AWprox tab tells AWprox about itself by
 * message (address, title, icon, loading) and takes a few requests from it.
 *   given   only in a blank frame or popup: { at, shared } of the page that made it. */
/* global awx, given, module */
const { AwxCookies, AwxHtml, AwxScript, AwxSite } = module.exports;
const me = given ? null : document.currentScript;
const flag = me?.dataset.awx || ''; // "full": the server saw no worker; "form": nor for the answer to a form, which is not loaded again; "sealed": a sandboxed frame with its own HTML; "error": the engine's own error page
me?.remove(); // the page finds its document as the site wrote it
const loc = window.location;
const outer = window.parent; // as the browser has it: the page's scripts are shown stand-ins
const near = (w) => { try { return w.__awx || null; } catch { return null; /* another address */ } };
const at = given?.at || AwxSite.place(loc) || (outer !== window && near(outer) && { ...near(outer).at }) || (me?.dataset.at && AwxSite.place(new URL(me.dataset.at, document.baseURI)));

if (at && near(window)) near(window).settle(at, flag); // a blank frame this ran in before got its page: the browser keeps the window
else if (at) start();

function start() {
  const VERSION = '__AWX_VERSION__';
  const TAG = `<script src="${at.web}/ax/rt.js?${VERSION}"></script>`;
  const NOT_WEB = /^\s*(?:$|#|about:|javascript:)/i;
  const strict = at.root !== '/ax/'; // through Tor or I2P: nothing may connect directly, not even for nothing
  const opaque = window.origin === 'null'; // a sandboxed frame: no storage, no worker, no reach into other windows
  const find = (proto, name) => proto && Object.getOwnPropertyDescriptor(proto, name);
  const set = (o, name, value) => { if (o) Object.defineProperty(o, name, { configurable: true, writable: true, value }); };
  const { getAttribute, setAttribute, hasAttribute } = Element.prototype;
  const baseURI = find(Node.prototype, 'baseURI').get;
  const controller = find(window.ServiceWorkerContainer?.prototype, 'controller')?.get;
  const underWorker = () => { try { return Boolean(controller.call(navigator.serviceWorker)); } catch { return false; } };
  let full = flag !== 'error' && (strict || Boolean(given) || !underWorker()); // no worker, or not to be relied on: every address must be changed in the page itself
  const { real, to } = AwxSite.addresses(at, () => baseURI.call(document));
  const isEngine = (u) => u.origin === at.web && u.pathname.startsWith(at.root);
  // Through Tor and I2P the browser may connect to engine addresses only (server/awx-engine.js), so there a script names modules by theirs.
  const link = strict ? { here: '', to: (name) => AwxScript.linked(name, to) } : null;

  // Which window this is. In an AWprox tab the page's parent is AWprox itself, and to the page that must look like no parent at all.
  // (AWprox's own frames are never sandboxed so far that they are opaque.)
  const inTab = outer !== window && !given && !opaque && !near(outer);
  const framed = outer !== window && !inTab; // a frame in a page
  /** The page of the tab (or popup) that this window is part of. */
  const tabWindow = () => { let w = window; for (let p = w.parent; p !== w && near(p); p = w.parent) w = p; return w; };
  const chief = () => near(tabWindow());
  /** The window "_top" or "_parent" means to a page: never AWprox's. */
  const windowFor = (target) => (!framed ? window : /^_parent$/i.test(target) && near(outer) ? outer : tabWindow());

  // Listeners on the window. A blank frame's window loses them when its page arrives or the page writes itself anew: listen() puts them back.
  const listeners = [];
  const on = (type, fn, capture = false) => listeners.push([type, fn, capture]);
  const listen = () => { for (const [type, fn, capture] of listeners) addEventListener(type, fn, capture); };

  // ---------------------------------------------------------------- the site's own address
  let seen = ''; let mine;
  const now = () => { if (loc.href !== seen) { seen = loc.href; mine = real(seen); } return mine; };
  const shownAs = (v) => { if (!v || typeof v !== 'string' || !v.startsWith(at.web)) return v; try { return real(v).href; } catch { return v; } };
  const location = Object.create(Location.prototype);
  const go = (how, href) => {
    const u = real(href); // counted from the page's <base>, as in any browser
    const hash = u.href.indexOf('#'); // also of an empty one
    if (hash >= 0 && u.href.slice(0, hash) === now().href.split('#')[0]) { loc[how](loc.href.split('#')[0] + u.href.slice(hash)); return; } // stays on the page
    visit(window, u.href, how);
  };
  for (const k of ['href', 'protocol', 'host', 'hostname', 'port', 'pathname', 'search', 'hash', 'origin']) {
    Object.defineProperty(location, k, { enumerable: true, get: () => now()[k], set: k === 'origin' ? undefined : (v) => { if (k === 'href') { go('assign', String(v)); return; } if (k === 'hash') { loc.hash = v; return; } const u = new URL(now()); u[k] = v; go('assign', u.href); } });
  }
  Object.defineProperties(location, {
    assign: { value: (u) => go('assign', String(u)) }, replace: { value: (u) => go('replace', String(u)) }, reload: { value: () => loc.reload() },
    toString: { value: () => now().href }, ancestorOrigins: { value: { length: 0, item: () => null, contains: () => false } },
  });

  /** The window that `o` is, or whose document it is; null for anything else. */
  const windowIn = (o) => { try { if (o.window === o) return o; const w = o.defaultView; return w && w.window === w ? w : null; } catch { return null; } };
  const show = (proto, name, get, put) => { const d = find(proto, name); if (d?.configurable && d.get) Object.defineProperty(proto, name, { ...d, get() { return get(d.get.call(this), this); }, ...(put && { set: put }) }); };
  if (at.mark) standIns();
  function standIns() {
    const parent = framed ? outer : window;
    const realTop = window.top; const top = framed && tabWindow() === window ? outer : tabWindow(); // a sandboxed frame reaches no other window
    set(window, '$awxL', (v) => (v === loc ? location : v));
    set(window, '$awxT', (v) => (v === realTop ? top : v));
    set(window, '$awxP', (v) => (v === outer ? parent : v));
    set(window, '$awxI', (v, here) => (link ? AwxScript.linked(String(v), (x) => to(here ? new URL(x, real(here)).href : x)) : v)); // import(v) in the file at `here`
    // A setter each: YouTube copies properties by name, stand-ins included.
    const shown = {
      $awx_l: { configurable: true, get() { const v = this.location; return v === loc ? location : (v && typeof v === 'object' && near(windowIn(this))?.location) || v; }, set(v) { if (v === undefined) return; const w = windowIn(this); if (!w) this.location = v; else if (w === window) location.href = v; else visit(w, String(v)); } },
      $awx_t: { configurable: true, get() { const v = this.top; return v === realTop ? top : v; }, set(v) { if (v !== undefined) this.top = v; } },
      $awx_p: { configurable: true, get() { const v = this.parent; if (this === window) return v === outer ? parent : v; if (!v || typeof v !== 'object' || v === this) return v; return near(this) && !near(v) ? this : v; }, set(v) { if (v !== undefined) this.parent = v; } },
    };
    Object.defineProperties(Object.prototype, shown);
    // $awxS(x).location: a window or a document has stand-ins; anything else is handed back as it is, and no code of its own is asked (a Vue component is a Proxy).
    const [selfOf, viewOf] = [find(window, 'self'), find(Document.prototype, 'defaultView')].map((d) => d.get);
    const views = new WeakMap(); const others = new WeakSet();
    const is = (get, x) => { try { get.call(x); return true; } catch { return false; } };
    set(window, '$awxS', (x) => {
      if (x === null || (typeof x !== 'object' && typeof x !== 'function') || others.has(x)) return x;
      const known = views.get(x);
      if (known) return known;
      if (!is(selfOf, x) && !is(viewOf, x)) { others.add(x); return x; }
      const view = Object.create(null);
      for (const [name, { get, set: put }] of [['location', shown.$awx_l], ['top', shown.$awx_t], ['parent', shown.$awx_p]]) Object.defineProperty(view, name, { get: () => get.call(x), set: (v) => put.call(x, v) });
      views.set(x, view);
      return view;
    });
    if (inTab) show(window, 'frameElement', () => null);
    if (!opaque) show(window, 'origin', () => at.site);
    for (const k of ['URL', 'documentURI', 'referrer']) show(Document.prototype, k, shownAs);
    show(Node.prototype, 'baseURI', shownAs);
    let domain = ''; show(Document.prototype, 'domain', () => domain || now().hostname, (v) => { domain = String(v); });
    for (const [T, ...names] of [[HTMLScriptElement, 'src'], [HTMLImageElement, 'src', 'currentSrc'], [HTMLLinkElement, 'href'], [HTMLFormElement, 'action'], [HTMLSourceElement, 'src'], [HTMLMediaElement, 'src', 'currentSrc'], [HTMLVideoElement, 'poster'], [HTMLEmbedElement, 'src'], [HTMLObjectElement, 'data'], [HTMLIFrameElement, 'src'], [HTMLBaseElement, 'href'], [Response, 'url'], [Request, 'url'], [XMLHttpRequest, 'responseURL']]) for (const k of names) show(T.prototype, k, shownAs);
    for (const T of [HTMLAnchorElement, HTMLAreaElement]) {
      const href = find(T.prototype, 'href').get;
      show(T.prototype, 'href', shownAs);
      for (const k of ['origin', 'protocol', 'host', 'hostname', 'port', 'pathname', 'search', 'hash']) show(T.prototype, k, (v, a) => { const h = href.call(a); return h && h.startsWith(at.web) ? real(h)[k] : v; });
    }
    for (const T of [HTMLScriptElement, HTMLLinkElement]) Object.defineProperty(T.prototype, 'integrity', { configurable: true, get: () => '', set() { /* the file may be changed on its way here */ } });
  }

  // ---------------------------------------------------------------- history
  const { pushState: push, replaceState: replace } = History.prototype;
  const mirror = !at.mark && outer !== window && !given && flag !== 'error'; // see below
  if (at.mark || given) {
    const own = (url) => {
      const u = real(url);
      if (u.origin !== at.site) throw new DOMException(`A history state object with URL '${u.href}' cannot be created in a document with origin '${at.site}'.`, 'SecurityError');
      return to(u.href);
    };
    History.prototype.pushState = function (state, title, url) { return url == null ? push.call(this, state, title) : push.call(this, state, title, own(url)); };
    History.prototype.replaceState = function (state, title, url) { return url == null ? replace.call(this, state, title) : replace.call(this, state, title, own(url)); };
  } else {
    // A page whose scripts are not changed reads location itself, so inside a frame its address shows the site's own path, /explore
    // and not /ax/<origin>/explore. Chrome keeps cookies and the worker on the address the page opened at, so those stay right. A
    // history entry the page leaves gets the engine address back, so Back from another page loads it through the engine.
    const shown = (href) => { const u = real(href); return mirror && u.origin === at.site ? u.pathname + u.search + u.hash : to(href); };
    const show = () => replace.call(history, history.state, '', shown(loc.href));
    const restore = () => replace.call(history, history.state, '', to(loc.href));
    History.prototype.pushState = function (state, title, url) {
      const next = shown(url ?? loc.href);
      if (mirror) restore();
      try { return push.call(this, state, title, next); } catch (err) { if (mirror) show(); throw err; }
    };
    History.prototype.replaceState = function (state, title, url) { return url == null ? replace.call(this, state, title) : replace.call(this, state, title, shown(url)); };
    if (mirror) {
      show();
      on('pagehide', restore);
      on('pageshow', (e) => { if (e.persisted) show(); });
      on('popstate', () => { if (isEngine(loc)) show(); }, true); // Back onto an entry left with the engine address
    }
  }

  // ---------------------------------------------------------------- going somewhere: links, forms, popups, everything else
  const jar = find(Document.prototype, 'cookie');
  /** Tells the server the next page load is the tab's own page, not a frame in it (public/ax/cookies.js). */
  const announce = (address) => {
    if (!inTab) return;
    try { const u = new URL(address); jar.set.call(document, AwxCookies.open(u.pathname + u.search, at.root)); } catch { /* no cookies here */ }
    tell({ awx: 'next', url: real(address).href }); // what comes next may be a picture or a PDF, which cannot say it
  };
  /** A page made of a blob: or data: address would be out of the worker's reach, so its text is used instead. Null for any other file. */
  function ownPage(address) {
    if (!/^\s*(?:blob|data):/i.test(address)) return null;
    try {
      const x = new XMLHttpRequest(); x.open('GET', address, false); x.send();
      return /html|xml/i.test(x.getResponseHeader('content-type') || '') ? x.responseText : null;
    } catch { return null; }
  }
  /** Sends one of the page's windows to an address. */
  function visit(w, address, how = 'assign') {
    const page = ownPage(address);
    if (page === null) { if (how === 'assign') w.location.href = to(address); else w.location.replace(to(address)); return; }
    if (w !== w.parent && near(w.parent)) { setFrame(w.frameElement, address); return; }
    w.document.open(); w.document.write(page); w.document.close();
  }
  const NOT_PAGES = /^\s*(?:$|#|javascript:|mailto:|tel:|sms:|blob:|data:)/i;
  const linkOf = (e) => { for (const n of e.composedPath()) if ((n.localName === 'a' || n.localName === 'area') && n.nodeType === 1 && hasAttribute.call(n, 'href')) return NOT_PAGES.test(getAttribute.call(n, 'href')) ? null : n; return null; }; // in a drawing (<svg>) too
  // An element has its engine address only for the moment the browser reads it; the page's own code still finds what the page wrote.
  const swapped = new Map(); // element -> { attribute: [what the page wrote, what stands there now] }
  let pointed = null; // the link under the pointer keeps its engine address
  const asWritten = (el, name) => { const s = swapped.get(el)?.[name]; const v = getAttribute.call(el, name); return s && s[1] === v ? s[0] : v; };
  const swap = (el, name, value) => {
    const was = asWritten(el, name); // the page may have written another one since
    swapped.set(el, { ...swapped.get(el), [name]: [was, value] });
    setAttribute.call(el, name, value);
    if (el !== pointed) setTimeout(() => { if (el !== pointed) unswap(el); }, 0);
  };
  const unswap = (el) => {
    const all = swapped.get(el); swapped.delete(el);
    for (const name in all) { const [was, value] = all[name]; if (getAttribute.call(el, name) !== value) continue; if (was === null) el.removeAttribute(name); else setAttribute.call(el, name, was); }
  };
  const point = (el, name) => swap(el, name, to(asWritten(el, name) || now().href));
  const targetOf = (el, by) => (by && asWritten(by, 'formtarget')) || asWritten(el, 'target') || document.querySelector('base[target]')?.target || '';
  const hasFrame = (w, name) => { for (let i = 0; i < w.length; i++) { try { if (w[i].name === name || hasFrame(w[i], name)) return true; } catch { /* another address */ } } return false; };
  for (const T of [HTMLAnchorElement, HTMLAreaElement, HTMLFormElement, HTMLButtonElement, HTMLInputElement]) {
    set(T.prototype, 'getAttribute', function (name) { return swapped.has(this) ? asWritten(this, String(name).toLowerCase()) : getAttribute.call(this, name); });
  }
  // The browser connects ahead when a link is pressed, before any event says so: one to another site needs its engine address by then.
  const over = (e) => {
    const a = linkOf(e); const old = pointed;
    if (a === old) return;
    pointed = a;
    if (old) unswap(old);
    try { if (a && new URL(asWritten(a, 'href'), baseURI.call(document)).origin !== at.web) point(a, 'href'); } catch { /* not an address */ }
  };
  on('pointerover', over, true);
  const click = (e) => {
    const a = linkOf(e);
    const made = a ? null : e.composedPath().find((n) => n.localName === 'a' && /^(?:blob|data):/.test(n.href) && n.target && !/^_self$/i.test(n.target) && !n.hasAttribute('download'));
    if (made && ownPage(made.href) !== null) { e.preventDefault(); window.open(made.href, made.target); return; }
    if (!a || a.hasAttribute('download')) {
      if (a) { chief()?.tell({ awx: 'download', url: real(asWritten(a, 'href')).href, name: a.download }); point(a, 'href'); }
      return;
    }
    const target = targetOf(a); const url = real(asWritten(a, 'href')).href;
    const apart = target && !/^_(?:self|top|parent)$/i.test(target) && !hasFrame(tabWindow(), target);
    if ((apart || e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) && chief()?.tell({ awx: 'open', url })) { // a tab of AWprox's
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (/^_(?:top|parent)$/i.test(target)) {
      const w = windowFor(target);
      if (w !== window) { e.preventDefault(); near(w).location.href = url; return; } // the sandbox lets no frame do it by itself
      swap(a, 'target', '_self'); // the parent is AWprox
    }
    point(a, 'href');
  };
  on('click', click, true);
  const middle = (e) => { if (e.button === 1) click(e); };
  on('auxclick', middle, true);
  // A link that is not in the page is clicked all the same, and no event of that reaches the window.
  const loose = (el, e) => {
    if (el.isConnected || !/^(?:a|area)$/.test(el.localName)) return true;
    let go = true;
    click({ composedPath: () => [el], ctrlKey: e?.ctrlKey, metaKey: e?.metaKey, shiftKey: e?.shiftKey, button: e?.button || 0, preventDefault() { go = false; }, stopImmediatePropagation() {} });
    return go;
  };
  const { click: press } = HTMLElement.prototype; const { dispatchEvent } = EventTarget.prototype;
  set(HTMLElement.prototype, 'click', function () { if (loose(this)) press.call(this); });
  set(EventTarget.prototype, 'dispatchEvent', function (e) { return e?.type === 'click' && this instanceof Element && !loose(this, e) ? true : dispatchEvent.call(this, e); });

  const { submit } = HTMLFormElement.prototype;
  /** Sends a form from another window of this tab, which a sandboxed frame may not do by itself. */
  const sendFrom = (w, form, by, action) => {
    const copy = w.document.createElement('form');
    copy.method = (by && asWritten(by, 'formmethod')) || asWritten(form, 'method') || 'get'; copy.enctype = (by && asWritten(by, 'formenctype')) || asWritten(form, 'enctype') || ''; copy.action = action; copy.hidden = true;
    for (const [name, value] of new FormData(form, by || undefined)) {
      const i = w.document.createElement('input'); i.name = name;
      if (typeof value === 'string') { i.type = 'hidden'; i.value = value; } else { const files = new w.DataTransfer(); files.items.add(value); i.type = 'file'; i.files = files.files; }
      copy.append(i);
    }
    w.document.documentElement.append(copy);
    w.HTMLFormElement.prototype.submit.call(copy);
    copy.remove();
  };
  /** The element and attribute that say it for this submit: the button's own, or the form's. */
  const says = (form, by, name) => (by && hasAttribute.call(by, `form${name}`) ? [by, `form${name}`] : [form, name]);
  const actionOf = (form, by) => to(asWritten(...says(form, by, 'action')) || now().href);
  const elsewhere = (form, by) => { const target = targetOf(form, by); const w = /^_(?:top|parent)$/i.test(target) ? windowFor(target) : null; return w === window ? null : w; };
  const fixForm = (form, by) => {
    if (/^_(?:top|parent)$/i.test(targetOf(form, by)) && !framed) swap(...says(form, by, 'target'), '_self');
    swap(...says(form, by, 'action'), actionOf(form, by));
  };
  const formBefore = (e) => fixForm(e.target, e.submitter);
  const formAfter = (e) => { const w = !e.defaultPrevented && elsewhere(e.target, e.submitter); if (w) { e.preventDefault(); sendFrom(w, e.target, e.submitter, actionOf(e.target, e.submitter)); } };
  on('submit', formBefore, true);
  on('submit', formAfter);
  HTMLFormElement.prototype.submit = function () { const w = elsewhere(this); if (w) sendFrom(w, this, null, actionOf(this)); else { fixForm(this); submit.call(this); } };

  const { open } = window;
  window.open = function (url, target, ...rest) {
    if (/^_(?:top|parent)$/i.test(target) && url) { const aim = windowFor(target); near(aim).location.href = real(url).href; return aim; }
    const page = url ? ownPage(String(url)) : null;
    if (page !== null) rest = rest.map((features) => String(features).replace(/\bno(?:opener|referrer)\b/gi, '')); // it has to be written
    const w = open.call(window, url && page === null ? to(url) : '', target, ...rest);
    if (w && (!url || page !== null || strict)) prepare(w);
    if (page !== null && w) visit(w, String(url));
    return w;
  };

  // Any other navigation that would leave the engine (location.href = ..., a refresh ...) goes to its engine address.
  const leaving = (e) => {
    const dest = new URL(e.destination.url);
    if (/^(?:blob|data):$/.test(dest.protocol) && e.cancelable && e.downloadRequest === null && ownPage(dest.href) !== null) { e.preventDefault(); visit(window, dest.href); return; }
    if (!/^https?:$/.test(dest.protocol)) return;
    if (isEngine(dest) || e.formData) { if (!e.destination.sameDocument) announce(dest); return; }
    // A history change made with a History function this script did not hook: let it happen, then put the address back under
    // the engine with the same state. Loading the engine address instead reloaded such a page over and over.
    if (e.destination.sameDocument) {
      if (!mirror) window.navigation.addEventListener('currententrychange', () => replace.call(history, history.state, '', to(loc.href)), { once: true });
      return;
    }
    if (!e.cancelable) { announce(to(dest.href)); return; }
    e.preventDefault();
    if (e.navigationType === 'push') loc.assign(to(dest.href)); else loc.replace(to(dest.href)); // Reload too: the address shown may be the site's path
  };

  // ---------------------------------------------------------------- frames, and documents the worker does not have
  const RULE = `default-src ${at.web} 'unsafe-inline' 'unsafe-eval' blob: data:; connect-src ${at.web} ${at.web.replace(/^http/, 'ws')} blob: data:; frame-src ${at.web}${strict ? '' : ' blob: data:'}; object-src ${strict ? "'none'" : `${at.web} blob:`}; form-action ${at.web}; base-uri ${at.web}`;
  const shared = given?.shared || near(outer !== window ? outer : window.opener)?.shared || { sender: null }; // one for all windows that can reach each other
  const isFrame = (el) => el instanceof HTMLIFrameElement || el instanceof HTMLFrameElement;
  const inner = new Map([HTMLIFrameElement, HTMLFrameElement].map((T) => [T, find(T.prototype, 'contentWindow').get]));
  const windowOf = (el) => inner.get(el instanceof HTMLIFrameElement ? HTMLIFrameElement : HTMLFrameElement).call(el);

  /** From here on the document may load engine addresses only. */
  function limit(d) {
    const rule = d.createElement('meta');
    rule.httpEquiv = 'Content-Security-Policy';
    rule.content = RULE;
    (d.head || d.documentElement).append(rule);
    rule.remove(); // it stays in force
  }
  if (flag === 'sealed') limit(document); // the sandboxed frames that carry their own HTML

  /** Runs this script in a blank document of this page's: no worker has it, so it may load only engine addresses and changes them itself. */
  function prepare(w) {
    try {
      const d = w.document;
      if (!d || w.__awx || !/^(?:about:|blob:|javascript:)/.test(w.location.href)) return;
      if (!w.navigator.serviceWorker?.controller) limit(d);
      w.eval(`(${awx})`)({ at: { ...at }, shared });
    } catch { /* a frame of another address, or one that is gone */ }
  }

  const converted = new WeakSet(); // frames whose blob: or data: page became a srcdoc
  const code = at.mark ? (text) => AwxScript.rewrite(text, link) : null;
  const markup = (html, tag = '', all = full) => { const r = AwxHtml.rewriter({ to, full: all, modules: strict, tag, frame: TAG, script: code }); return r.push(String(html)) + r.end(); };
  const SEALED = 'data-awx="sealed"';
  /** Gives a frame a page of its own HTML: with this script, and ready for a sandbox the worker cannot see into. */
  const setPage = (el, html) => {
    const alone = AwxHtml.sealed(getAttribute.call(el, 'sandbox'));
    if (html.includes('/ax/rt.js?')) html = html.replace(/<script[^>]*\/ax\/rt\.js\?[^>]*><\/script>/, '');
    setAttribute.call(el, 'srcdoc', markup(html, alone ? AwxHtml.sealedTag(TAG, to('/')) : TAG, full || alone));
  };
  function setFrame(el, address) {
    const page = ownPage(address);
    if (page !== null) { converted.add(el); setPage(el, page); return; }
    if (converted.delete(el)) el.removeAttribute('srcdoc');
    setAttribute.call(el, 'src', NOT_WEB.test(address) ? address : to(address));
  }
  function fixFrame(el) {
    const src = getAttribute.call(el, 'src'); const doc = getAttribute.call(el, 'srcdoc');
    if (doc !== null) { if (!doc.includes('/ax/rt.js?') || (AwxHtml.sealed(getAttribute.call(el, 'sandbox')) && !doc.includes(SEALED))) setPage(el, doc); return; }
    if (!src || NOT_WEB.test(src) || strict) prepare(windowOf(el)); // through Tor and I2P the blank page before the real one counts too
    if (!src || NOT_WEB.test(src)) return;
    if (/^\s*(?:blob|data):/i.test(src)) { if (ownPage(src) !== null) setFrame(el, src); return; }
    try { if (new URL(src, baseURI.call(document)).href !== to(src)) setAttribute.call(el, 'src', to(src)); } catch { /* not an address */ }
  }
  /** A frame on its way to an engine page needs nothing: the page brings this script itself. Through Tor and I2P the blank page before it counts too. */
  const loading = (el) => !strict && !NOT_WEB.test(getAttribute.call(el, 'src') || '');
  for (const T of inner.keys()) {
    const src = find(T.prototype, 'src'); const doc = find(T.prototype, 'srcdoc');
    Object.defineProperty(T.prototype, 'src', { ...src, set(v) { setFrame(this, String(v)); } });
    if (doc) Object.defineProperty(T.prototype, 'srcdoc', { ...doc, set(v) { converted.delete(this); setPage(this, String(v)); } });
    set(T.prototype, 'getAttribute', function (name) { const v = getAttribute.call(this, name); return v && /^src$/i.test(name) ? shownAs(v.startsWith('/ax') ? at.web + v : v) : v; });
    for (const name of ['contentWindow', 'contentDocument']) {
      const d = find(T.prototype, name);
      Object.defineProperty(T.prototype, name, { ...d, get() { if (!loading(this)) prepare(windowOf(this)); return d.get.call(this); } });
    }
  }

  // What a script writes into the page: attributes and markup the worker would never see. In a document without the worker, all addresses.
  const changes = (el, name, value) => {
    if (name === 'href' && el.localName === 'link' && /\bicon\b/i.test(getAttribute.call(el, 'rel') || '')) return to(value);
    return AwxHtml.attribute(el.localName, name, value, to, full);
  };
  // Through Tor and I2P <object> and <embed> stay empty (what the site put inside shows instead): the blank window they make at first
  // is there before this script can get to it.
  const FILLS = /^(?:classid|codebase|data|src|type)$/;
  const isObject = (el) => strict && /^(?:embed|object)$/.test(el.localName);
  const empty = (el) => { for (const { name } of [...el.attributes]) if (FILLS.test(name)) el.removeAttribute(name); };
  if (strict) for (const T of [HTMLObjectElement, HTMLEmbedElement]) for (const k of ['data', 'src', 'type', 'codeBase']) { const d = find(T.prototype, k); if (d) Object.defineProperty(T.prototype, k, { ...d, set() {} }); }

  const hookAttributes = (proto) => set(proto, 'setAttribute', function (name, value) {
    const n = String(name).toLowerCase(); const v = String(value);
    if (isObject(this) && FILLS.test(n)) return;
    if (n === 'src' && isFrame(this)) setFrame(this, v);
    else if (n === 'srcdoc' && isFrame(this)) setPage(this, v);
    else setAttribute.call(this, n === 'integrity' && at.mark ? 'data-awx-integrity' : name, changes(this, n, v));
  });
  for (const T of [...inner.keys(), HTMLLinkElement, HTMLScriptElement, HTMLBaseElement, HTMLObjectElement, HTMLEmbedElement]) hookAttributes(T.prototype);
  // The same attributes by their other ways in.
  const KINDS = /^(?:base|embed|frame|iframe|link|object|script)$/; // elements with addresses the worker never sees
  const { setAttributeNode, setAttributeNS } = Element.prototype;
  set(Element.prototype, 'setAttributeNode', function (a) { if (!KINDS.test(this.localName)) return setAttributeNode.call(this, a); const old = this.getAttributeNode(a.name); this.setAttribute(a.name, a.value); return old; });
  set(Element.prototype, 'setAttributeNS', function (ns, name, value) { if (ns || !KINDS.test(this.localName)) setAttributeNS.call(this, ns, name, value); else this.setAttribute(name, value); });
  const attrValue = find(Attr.prototype, 'value');
  Object.defineProperty(Attr.prototype, 'value', { ...attrValue, set(v) { const el = this.ownerElement; if (el && KINDS.test(el.localName)) el.setAttribute(this.name, v); else attrValue.set.call(this, v); } });
  const relList = find(HTMLLinkElement.prototype, 'relList');
  Object.defineProperty(HTMLLinkElement.prototype, 'relList', { ...relList, set(v) { this.rel = v; }, get() {
    const list = relList.get.call(this);
    if (!Object.hasOwn(list, 'add')) {
      for (const name of ['add', 'replace', 'toggle']) set(list, name, (...a) => DOMTokenList.prototype[name].apply(list, a.map((k) => (typeof k === 'string' ? changes(this, 'rel', k) : k))));
      Object.defineProperty(list, 'value', { get: () => this.rel, set: (v) => { this.rel = v; } });
    }
    return list;
  } });
  const hookProperty = (T, prop) => { const d = find(T.prototype, prop); if (d?.set) Object.defineProperty(T.prototype, prop, { ...d, set(v) { d.set.call(this, v == null ? v : changes(this, prop.toLowerCase(), String(v))); } }); };
  hookProperty(HTMLLinkElement, 'rel');
  hookProperty(HTMLLinkElement, 'href');
  hookProperty(HTMLScriptElement, 'type');
  hookProperty(HTMLBaseElement, 'href');
  if (!strict) { hookProperty(HTMLObjectElement, 'data'); hookProperty(HTMLEmbedElement, 'src'); }

  const LOOKS = /<(?:i?frame|base|embed|link|meta|object|script)[\s/>]/i;
  const written = (html) => { if (html == null) return html; const s = String(html); return (full ? s.includes('<') : LOOKS.test(s)) ? markup(s) : html; };
  for (const [proto, name] of [[Element.prototype, 'innerHTML'], [Element.prototype, 'outerHTML'], [ShadowRoot.prototype, 'innerHTML']]) {
    const d = find(proto, name);
    if (d?.set) Object.defineProperty(proto, name, { ...d, set(v) { d.set.call(this, written(v)); added(); } });
  }
  for (const o of [Element.prototype, ShadowRoot.prototype]) { const { setHTMLUnsafe } = o; if (setHTMLUnsafe) set(o, 'setHTMLUnsafe', function (html, ...rest) { setHTMLUnsafe.call(this, written(html), ...rest); added(); }); }
  const { parseHTMLUnsafe } = Document;
  if (parseHTMLUnsafe) set(Document, 'parseHTMLUnsafe', (html, ...rest) => parseHTMLUnsafe.call(Document, written(html), ...rest));
  const { insertAdjacentHTML } = Element.prototype;
  set(Element.prototype, 'insertAdjacentHTML', function (where, html) { insertAdjacentHTML.call(this, where, written(html)); added(); });
  const { createContextualFragment } = Range.prototype;
  set(Range.prototype, 'createContextualFragment', function (html) { return createContextualFragment.call(this, written(html)); });
  const { execCommand } = Document.prototype;
  if (execCommand) set(Document.prototype, 'execCommand', function (name, ui, value) { return /^inserthtml$/i.test(name) ? execCommand.call(this, name, ui, written(value)) : execCommand.apply(this, arguments); });
  const { write, open: openDocument } = Document.prototype;
  let writer = null; // a script may write a page in pieces, even half a tag at a time
  const writes = (end) => function (...parts) {
    if (this !== document) { write.call(this, ...parts, end); return; }
    writer ||= AwxHtml.rewriter({ to, full, modules: strict, frame: TAG, script: code });
    write.call(this, writer.push(parts.join('') + end));
    listen();
    added();
  };
  set(Document.prototype, 'write', writes(''));
  set(Document.prototype, 'writeln', writes('\n'));
  set(Document.prototype, 'open', function (...a) { if (a.length > 2) return window.open(...a); writer = null; const d = openDocument.apply(this, a); listen(); return d; });

  /** New blank frames get this script at once, so a script that goes on writing into one finds it there. */
  let frames = 0;
  function added() { if (window.length === frames) return; frames = window.length; for (let i = 0; i < frames; i++) prepare(window[i]); }

  const watcher = new MutationObserver((records) => {
    for (const r of records) {
      const t = r.target;
      if (r.type === 'attributes') { if (r.attributeName === 'style') fixStyle(t); else if (isFrame(t)) fixFrame(t); continue; }
      if (full && t.localName === 'style') fixRules(t);
      for (const n of r.addedNodes) if (n.nodeType === 1) { if (isFrame(n)) fixFrame(n); else if (isObject(n)) empty(n); if (n.firstElementChild) for (const el of n.querySelectorAll(strict ? 'iframe, frame, object, embed' : 'iframe, frame')) if (isFrame(el)) fixFrame(el); else empty(el); }
    }
    added(); // <object> makes a window, too
  });
  const watch = (node) => watcher.observe(node, { childList: true, subtree: true, attributes: true, attributeFilter: full ? ['src', 'style'] : ['src'] });
  // Without the worker: addresses in styles, however they are set.
  const rules = (s) => AwxHtml.css(String(s), (v) => (/^\s*(?:$|#|[a-z][a-z0-9+.-]*:(?!\/\/))/i.test(v) ? v : to(v)));
  const fixStyle = (el) => { const v = getAttribute.call(el, 'style'); if (v?.includes('url(')) { const is = rules(v); if (is !== v) setAttribute.call(el, 'style', is); } };
  const fixRules = (el) => { const v = el.textContent; if (/url\(|@import/i.test(v)) { const is = rules(v); if (is !== v) el.textContent = is; } };
  const { attachShadow } = Element.prototype;
  set(Element.prototype, 'attachShadow', function (...a) {
    const root = attachShadow.apply(this, a);
    watch(root);
    root.addEventListener('submit', formBefore, true); root.addEventListener('submit', formAfter); // of a form sent in there nothing is heard outside
    if (a[0]?.mode === 'closed') for (const [type, fn] of [['pointerover', over], ['click', click], ['auxclick', middle]]) root.addEventListener(type, fn, true); // nor which link was meant
    return root;
  });

  // What goes into a live page is looked at first: a script made here is changed like those the server sends, and a frame or a hint
  // (preconnect) that was parsed or copied out of sight would connect the moment it is in. Without the worker every element counts.
  const JS = /^(?:module|(?:text|application)\/(?:java|ecma|x-java)script)?$/i;
  const ran = new WeakSet();
  const text = find(HTMLScriptElement.prototype, 'text');
  const lookAtScript = (el) => {
    const map = strict && el.type === 'importmap';
    if (!code || ran.has(el) || hasAttribute.call(el, 'src') || !(map || JS.test(el.type))) return;
    ran.add(el);
    const was = text.get.call(el); const is = map ? AwxHtml.importMap(was, to) : code(was);
    if (is !== was) text.set.call(el, is);
  };
  const lookAt = (el) => {
    if (el.localName === 'script') lookAtScript(el);
    if (full && el.localName === 'style') fixRules(el);
    if (isObject(el)) empty(el);
    if (isFrame(el)) { if (getAttribute.call(el, 'src') || hasAttribute.call(el, 'srcdoc')) fixFrame(el); return; }
    for (const { name, value } of [...el.attributes]) { const v = changes(el, name, value); if (v !== value) setAttribute.call(el, name, v); }
  };
  const look = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.nodeType === 1 && (full || KINDS.test(node.localName))) lookAt(node);
    if (node.firstElementChild) for (const el of node.querySelectorAll(full ? '*' : 'base, embed, frame, iframe, link, object, script')) lookAt(el); // text has none
  };
  const live = (o) => { const place = o instanceof Range ? o.startContainer : o; return full || (place.isConnected && Boolean((place.ownerDocument || place).defaultView)); }; // a picture loads before it is in the page, but the worker sees that
  for (const [proto, ...names] of [[Node.prototype, 'appendChild', 'insertBefore', 'replaceChild'], [Element.prototype, 'append', 'prepend', 'before', 'after', 'replaceWith', 'replaceChildren', 'insertAdjacentElement'], [DocumentFragment.prototype, 'append', 'prepend', 'replaceChildren'], [Document.prototype, 'append', 'prepend', 'replaceChildren'], [Range.prototype, 'insertNode', 'surroundContents']]) {
    for (const name of names) { const native = proto[name]; if (native) set(proto, name, function (...a) { if (live(this)) for (const n of a) look(n); const r = native.apply(this, a); added(); return r; }); }
  }
  for (const k of ['IdentityCredential', 'IdentityProvider', 'fetchLater']) delete window[k]; // off here (server/awx-engine.js), so a site takes its other ways
  if (strict) for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel']) if (window[k]) set(window, k, undefined); // calls would show the visitor's address

  let hooked = false;
  /** Without the worker, whatever loads something gets its engine address in the page itself. */
  function withoutWorker() {
    if (hooked) return;
    hooked = true;
    hookAttributes(Element.prototype);
    for (const [T, ...names] of [[HTMLImageElement, 'src', 'srcset'], [HTMLScriptElement, 'src'], [HTMLSourceElement, 'src', 'srcset'], [HTMLMediaElement, 'src'], [HTMLVideoElement, 'poster'], [HTMLInputElement, 'src'], [HTMLTrackElement, 'src']]) for (const n of names) hookProperty(T, n);
    const { fetch } = window;
    window.fetch = function (what, init) { return fetch.call(this, !full ? what : what instanceof Request ? new Request(to(what.url), what) : to(String(what)), init); };
    const { open: openRequest } = XMLHttpRequest.prototype;
    XMLHttpRequest.prototype.open = function (method, url, ...rest) { return openRequest.call(this, method, full ? to(String(url)) : url, ...rest); };
    const { sendBeacon } = Navigator.prototype;
    if (sendBeacon) Navigator.prototype.sendBeacon = function (url, data) { return sendBeacon.call(this, full ? to(String(url)) : url, data); };
    if (window.EventSource) window.EventSource = new Proxy(window.EventSource, { construct: (T, [url, ...rest], N) => Reflect.construct(T, [full ? to(String(url)) : url, ...rest], N) });
    for (const [P, ...names] of [[CSSStyleSheet.prototype, 'insertRule', 'replace', 'replaceSync'], [CSSGroupingRule.prototype, 'insertRule']]) for (const name of names) { const native = P[name]; if (native) set(P, name, function (s, ...rest) { return native.call(this, full ? rules(s) : s, ...rest); }); }
    if (window.FontFace) window.FontFace = new Proxy(window.FontFace, { construct: (T, [name, file, ...rest], N) => Reflect.construct(T, [name, full && typeof file === 'string' ? rules(file) : file, ...rest], N) });
    const addModule = window.Worklet?.prototype.addModule;
    if (addModule) window.Worklet.prototype.addModule = function (url, ...rest) { return addModule.call(this, full ? to(String(url)) : url, ...rest); };
  }
  if (full) withoutWorker();
  // Ctrl+Shift+R leaves the worker out. The page works a little worse then, so it is loaded once more, with the worker.
  if (!opaque && !strict) {
    try {
      const marks = sessionStorage; // the browser's own: from AwxSite.isolate on, the page gets one with only its site's names in it
      const again = marks.getItem('awx.again') === loc.href;
      if (again) marks.removeItem('awx.again');
      else if (flag === 'full') navigator.serviceWorker?.getRegistration(loc.href).then((r) => { if (r?.active) { marks.setItem('awx.again', loc.href); loc.reload(); } }).catch(() => {});
    } catch { /* no storage here */ }
  }

  // ---------------------------------------------------------------- workers, sockets, storage, cookies
  AwxSite.workers(window, at, { to }, VERSION, () => !at.mark && !strict);
  AwxSite.sockets(window, at, { real }, () => baseURI.call(document));
  AwxSite.isolate(window, at);
  if (document.requestStorageAccess && !opaque) Document.prototype.requestStorageAccess = () => Promise.resolve(); // no frame is cut off from what its site keeps
  if (controller) { // the only one here is the engine's, and a site must not add, find or remove one
    const S = ServiceWorkerContainer.prototype;
    S.register = () => Promise.reject(new DOMException('Sites cannot add service workers inside the AWprox engine.', 'SecurityError'));
    S.getRegistration = () => Promise.resolve(undefined);
    S.getRegistrations = () => Promise.resolve([]);
    Object.defineProperty(S, 'controller', { configurable: true, get: () => null });
    Object.defineProperty(S, 'ready', { configurable: true, get: () => new Promise(() => {}) });
  }
  // Kept under AWprox names by the same rules the server uses for Set-Cookie (public/ax/cookies.js).
  const where = () => ({ base: new URL(to(`${at.site}/`)).pathname, hostname: new URL(at.site).hostname });
  Object.defineProperty(Document.prototype, 'cookie', {
    configurable: true,
    enumerable: true,
    get() { return AwxCookies.visible(jar.get.call(this), where().hostname); },
    set(v) { const c = AwxCookies.keep(v, { ...where(), all: jar.get.call(this), script: true }); if (c) jar.set.call(this, c); },
  });

  // ---------------------------------------------------------------- messages between windows
  // The browser names as sender the window whose code calls its postMessage, and this wrapper is the receiver's code. So a script says
  // which window it is in when it reads x[$awxM] (public/ax/script.js), and that window's own code sends the message. All sites
  // share one address here, so the sender's site goes along in the message and is what event.origin shows.
  set(window, '$awxM', { [Symbol.toPrimitive]: () => { shared.sender = window; return 'postMessage'; } });
  const post = window.postMessage;
  const send = (target, message, transfer) => post.call(target, message, '*', transfer);
  window.postMessage = function (message, target, transfer) {
    const from = near(shared.sender); shared.sender = null;
    const options = target && typeof target === 'object';
    let wanted = options ? target.targetOrigin : target;
    if (wanted === undefined || wanted === '/') wanted = from ? from.at.site : at.site;
    if (wanted !== '*') { try { wanted = new URL(wanted).origin; } catch { return post.call(this, message, target, transfer); /* the browser says what is wrong */ } if (wanted !== at.site) return undefined; }
    const list = options ? target.transfer : transfer;
    return from ? from.send(this, { awxFrom: from.at.site, message }, list) : send(this, message, list);
  };
  const data = find(MessageEvent.prototype, 'data');
  const from = find(MessageEvent.prototype, 'origin');
  const source = find(MessageEvent.prototype, 'source').get;
  const sealed = (e) => { const d = data.get.call(e); return d && typeof d === 'object' && typeof d.awxFrom === 'string' ? d : null; };
  Object.defineProperty(MessageEvent.prototype, 'data', { ...data, get() { const s = sealed(this); return s ? s.message : data.get.call(this); } });
  Object.defineProperty(MessageEvent.prototype, 'origin', { ...from, get() { const s = sealed(this); if (s) return s.awxFrom; const o = from.get.call(this); return o === at.web ? near(source.call(this))?.at.site || at.site : o; } });

  // ---------------------------------------------------------------- AWprox
  let keys = []; // shortcuts AWprox wants to hear of, as "Ctrl+Shift+KeyT" or "Alt+t"
  let told = '';
  const ID = Math.random().toString(36).slice(2); // this page, among all that open in the tab
  const parentPost = inTab ? outer.postMessage : null;
  const holder = /^https?:/.test(loc.ancestorOrigins?.[0]) ? loc.ancestorOrigins[0] : '*'; // AWprox's own address, where the browser tells (the page rule lets nobody else show an engine page)
  /** To AWprox, whose window is this page's parent; only the page in a tab has one. True when it was sent. */
  const tell = (message) => { if (inTab) parentPost.call(outer, { id: ID, ...message }, holder); return inTab; };
  const media = () => [...document.querySelectorAll('video, audio')];
  const playing = () => { if (media().some((v) => v.videoWidth > 0 && !v.paused && v.readyState >= 2)) return true; for (let i = 0; i < window.length; i++) if (near(window[i])?.playing()) return true; return false; };
  let laid = false; // Chrome has laid this page out; it never does while the tab is out of view
  function report() {
    laid ||= document.documentElement?.getClientRects().length > 0;
    const icon = document.querySelector('link[rel~="icon" i][href]'); let href = '';
    try { href = icon ? real(getAttribute.call(icon, 'href')).href : ''; } catch { /* not an address */ }
    const nav = window.navigation;
    const state = {
      awx: 'page', url: now().href, title: document.title, icon: /^https?:/.test(href) ? href : '', ready: document.readyState, filled: Boolean(document.body?.childElementCount),
      status: performance.getEntriesByType('navigation')[0]?.responseStatus || 0, error: flag === 'error' ? document.querySelector('p')?.textContent.slice(0, 300) || ' ' : '',
      back: nav ? nav.canGoBack : history.length > 1, forward: nav ? nav.canGoForward : true, playing: playing(), laid,
    };
    const s = JSON.stringify(state);
    if (s !== told) { told = s; tell(state); }
  }
  if (inTab) {
    report();
    document.addEventListener('readystatechange', report);
    for (const type of ['load', 'pageshow', 'hashchange', 'popstate']) on(type, report);
    window.navigation?.addEventListener('currententrychange', report);
    setInterval(report, 500); // titles, icons, playing video
  }

  const sheets = new Map(); // styles AWprox asked for
  const paused = new Set();
  const move = (how) => { const nav = window.navigation; if (!nav) history[how](); else if (how === 'back' ? nav.canGoBack : nav.canGoForward) for (const p of Object.values(nav[how]())) p.catch(() => {}); }; // this frame only: history.back() steps the whole browser tab
  const asked = {
    hello: () => { told = ''; report(); },
    back: () => move('back'),
    forward: () => move('forward'),
    reload: () => loc.reload(),
    keys: ({ list }) => { keys = Array.isArray(list) ? list : []; },
    css: ({ id, text: rules }) => {
      const old = sheets.get(id); const sheet = rules ? new CSSStyleSheet() : null; // a constructed sheet: the page's own rules cannot block it
      sheet?.replaceSync(rules);
      document.adoptedStyleSheets = [...[...document.adoptedStyleSheets].filter((s) => s !== old), ...(sheet ? [sheet] : [])];
      if (sheet) sheets.set(id, sheet); else sheets.delete(id);
    },
    pause: () => { for (const m of media()) if (!m.paused) { paused.add(m); m.pause(); } },
    play: () => { for (const m of paused) m.play().catch(() => {}); paused.clear(); },
  };
  const ask = (message) => {
    if (!Object.hasOwn(asked, message.do)) return;
    asked[message.do](message);
    if (/^(?:css|pause|play)$/.test(message.do)) for (let i = 0; i < window.length; i++) near(window[i])?.ask(message); // the frames in the page too
  };
  on('message', (e) => {
    if (!inTab || source.call(e) !== outer) return;
    const d = data.get.call(e);
    if (d?.awx !== 'do') return;
    e.stopImmediatePropagation();
    ask(d);
  }, true);
  on('keydown', (e) => {
    if (!e.code || e.repeat || !(e.ctrlKey || e.altKey || e.metaKey || /^F\d/.test(e.code))) return; // never what is being typed
    const mods = [e.ctrlKey && 'Ctrl+', e.altKey && 'Alt+', e.shiftKey && 'Shift+', e.metaKey && 'Meta+'].filter(Boolean).join('');
    const boss = chief(); const list = boss?.keys() || [];
    if (!list.includes(mods + e.code) && !list.includes(mods + e.key.toLowerCase())) return;
    const { key, code: at2, ctrlKey, altKey, shiftKey, metaKey } = e;
    if (boss.tell({ awx: 'key', key, code: at2, ctrlKey, altKey, shiftKey, metaKey })) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  function begin() {
    listen();
    window.navigation?.addEventListener('navigate', leaving);
    watch(document);
  }
  Object.defineProperty(window, '__awx', { value: {
    at, shared, location, tell, ask, playing, send, keys: () => keys,
    /** The blank frame this was made for got its page, in the same window. */
    settle(place, newFlag) { Object.assign(at, place); full = strict || newFlag === 'full' || newFlag === 'form' || !underWorker(); if (full) withoutWorker(); seen = ''; writer = null; frames = 0; begin(); },
  } });
  begin();
}
