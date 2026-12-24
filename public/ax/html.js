/* AWprox engine: what has to change in a website's HTML. Shared by the server (server/awx-engine.js, for whole pages as they
 * stream through) and the pages themselves (public/ax/rt.js, for markup a script writes).
 * A page's own requests are routed by the engine's worker (public/ax/sw.js), so most addresses stay as they are. Changed is what
 * the worker never sees: frames, <base>, refreshes, and hints that make the browser connect by itself (preconnect, prerender,
 * speculation rules). In a document without the worker (`full`) every address is changed.
 * A page has to be read exactly as a browser reads it, or it could hide something here. Where that depends on more than can be
 * known at this point (<svg> has other rules), such hints are switched off even in what looks like plain text (mute).
 * Works on text read as latin1 too, so any page encoding passes through byte for byte. */
(function (out) {
  const SOME = /^(?:base|embed|frame|iframe|link|meta|object|script)$/; // changed also when the worker routes the page's requests
  const TEXT = /^(?:iframe|noembed|noframes|noscript|plaintext|script|style|textarea|title|xmp)$/; // what is inside these is text, not markup
  const OFF = /^(?:preconnect|dns-prefetch|prerender)$/i;
  const JS = /^(?:module|(?:text|application)\/(?:java|ecma|x-java)script)?$/i;
  const NOT_WEB = /^\s*(?:$|#|about:|blob:|data:|javascript:|mailto:|tel:)/i;
  const HREF = /^(?:image|link|use)$/; // the elements whose href loads something
  const LOADS = /^(?:src|poster|background|action|formaction|xlink:href)$/;
  const HINTS = /<(?:[\w.-]+:)?(?:link|meta|script)(?=[\t\n\f\r />])/i;
  const HINT = /(?<![\w-])(rel|type|http-equiv)([\t\n\f\r ]*=[\t\n\f\r ]*)("[^"]*"|'[^']*'|[^\t\n\f\r >]+)/gi;
  const UNDONE = /(?<![\w-])(?:rel|type|http-equiv)[\t\n\f\r ]*(?:=[\t\n\f\r ]*(?:"[^"]*|'[^']*|[^\t\n\f\r >"'][^\t\n\f\r >]*)?)?$/i; // one of those that is not all here
  // What one tag or script may hold up the server with: how much of it is waited for (a longer script goes on as it is), how many attributes a
  // tag may have, and how many addresses in one value are changed.
  const MOST = 1 << 22; const SCRIPT_MOST = 1 << 21; const ATTRIBUTES = 10000; const ADDRESSES = 10000;
  const DEEP = 8; // frames in frames that carry their own HTML: deeper ones stay blank

  const ENTITY = { // all that stand for a plain ASCII sign
    amp: '&', AMP: '&', lt: '<', LT: '<', gt: '>', GT: '>', quot: '"', QUOT: '"', apos: "'", Tab: '\t', NewLine: '\n', excl: '!', num: '#', dollar: '$', percnt: '%', lpar: '(', rpar: ')', ast: '*', plus: '+', comma: ',', period: '.', sol: '/',
    colon: ':', semi: ';', equals: '=', quest: '?', commat: '@', lsqb: '[', lbrack: '[', bsol: '\\', rsqb: ']', rbrack: ']', Hat: '^', lowbar: '_', grave: '`', lcub: '{', lbrace: '{', verbar: '|', vert: '|', rcub: '}', rbrace: '}',
  };
  const decode = (s) => (s.includes('&') ? s.replace(/&(?:([a-z]+);|(amp|lt|gt|quot)(?![a-z0-9=])|#(?:x([0-9a-f]+)|(\d+));?)/gi, (all, name, bare, hex, dec) => {
    if (name || bare) return Object.hasOwn(ENTITY, name || bare) ? ENTITY[name || bare] : all;
    const c = hex ? parseInt(hex, 16) : Number(dec);
    return c > 0 && c < 128 ? String.fromCharCode(c) : all; // others may be a byte of this page's encoding: left as written
  }) : s);
  const encode = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const words = (s) => s.split(/[\t\n\f\r ]+/);

  /** The attributes from `p` (just after a tag's name) on: { list: [{ name, from, start, end, value }], end }; `end` is 0 when the tag is not all here. */
  function attributes(s, p) {
    const list = [];
    for (;;) {
      while (/[\t\n\f\r /]/.test(s[p] || '')) p++;
      if (p >= s.length) return { list, end: 0 };
      if (s[p] === '>') return { list, end: p + 1 };
      if (list.length === ATTRIBUTES) throw new Error(`a tag with more than ${ATTRIBUTES} attributes`);
      const from = p++;
      while (p < s.length && !/[\t\n\f\r />=]/.test(s[p])) p++;
      const name = s.slice(from, p).toLowerCase();
      let q = p;
      while (/[\t\n\f\r ]/.test(s[q] || '')) q++;
      if (s[q] !== '=') { list.push({ name, from, start: p, end: p, value: '' }); continue; }
      do q++; while (/[\t\n\f\r ]/.test(s[q] || ''));
      if (s[q] === '"' || s[q] === "'") {
        const e = s.indexOf(s[q], q + 1);
        if (e < 0) return { list, end: 0 };
        list.push({ name, from, start: q, end: e + 1, value: s.slice(q + 1, e) });
        p = e + 1;
      } else {
        p = q;
        while (p < s.length && !/[\t\n\f\r >]/.test(s[p])) p++;
        list.push({ name, from, start: q, end: p, value: s.slice(q, p) });
      }
    }
  }

  /**
   * Text (a script, a title, a comment, an attribute) with what makes a browser connect by itself, or move a page on, switched off: a browser
   * might take it for markup. Only when there is such a tag in it (`hinted`: it began before). In a script (`code`) a move is the page's own to
   * write. No quote is touched, because the text may be code.
   */
  function mute(s, code = false, hinted = false) {
    if (!hinted && !HINTS.test(s)) return s;
    return s.replace(HINT, (all, name, eq, raw) => {
      const q = /^["']/.test(raw) ? raw[0] : ''; const value = decode(raw.slice(q.length, raw.length > 1 && raw.endsWith(q) ? raw.length - q.length : undefined));
      const off = /^rel$/i.test(name) ? words(value).some((k) => OFF.test(k)) : /^type$/i.test(name) ? /^\s*speculationrules\s*$/i.test(value) : !code && /^\s*refresh/i.test(value);
      return off ? `${name}${eq}${q}x-awx-off${raw.length > 1 && raw.endsWith(q) ? q : ''}` : all;
    });
  }

  /** Whether a frame's sandbox attribute gives its page an origin of its own: the worker does not see such a page, nor any storage. */
  const sealed = (sandbox) => sandbox != null && !/(?:^|\s)allow-same-origin(?:\s|$)/i.test(sandbox);

  /** The engine's script tag for such a page. It cannot ask the page around it which site it belongs to (`at`: an engine address of the site). */
  const sealedTag = (tag, at) => tag.replace('<script', `<script data-awx="sealed" data-at="${at}"`);

  /** CSS text with its addresses changed by `address`. */
  const css = (s, address, left = ADDRESSES) => s.replace(/(url\(\s*)("[^"]*"|'[^']*'|[^)"'\s]+)|(@import\s*)("[^"]*"|'[^']*')/gi, (all, a, u, b, v) => {
    if (--left < 0) return all;
    const raw = u || v; const quote = /^["']/.test(raw) ? raw[0] : '';
    return `${a || b}${quote}${address(quote ? raw.slice(1, -1) : raw)}${quote}`;
  });
  const srcset = (s, address) => {
    const list = [];
    for (let rest = s.trim(); rest && list.length < ADDRESSES;) {
      const [url] = /^\S+/.exec(rest);
      let end = url.length; while (url[end - 1] === ',') end--;
      const bare = url.slice(0, end);
      const more = bare === url ? /^[^,]*/.exec(rest.slice(url.length))[0] : '';
      list.push(address(bare) + (more.trim() ? ` ${more.trim()}` : ''));
      rest = rest.slice(url.length + more.length).replace(/^[\s,]+/, '');
    }
    return list.join(', ');
  };
  /** The address in a refresh ("5; url=/x") changed. Step by step: one pattern for all of it would try every way to share out a long row of spaces. */
  function refresh(s, address) {
    let p = 0;
    for (const part of [/\s*[\d.]*/y, /[\s;,]*/y, /(?:url\s*=\s*)?/iy, /["']?/y]) { part.lastIndex = p; part.exec(s); p = part.lastIndex; }
    const [url] = /^[^"']*/.exec(s.slice(p));
    return !url || NOT_WEB.test(url) ? s : s.slice(0, p) + address(url) + s.slice(p + url.length);
  }

  /** An import map with engine addresses: for where modules are, and for what they are called as far as that is an address. */
  function importMap(text, address) {
    const at = (v) => (/^(?:\.{0,2}\/|https?:\/\/)/i.test(v) ? address(v) : v);
    const each = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [at(k), typeof v === 'string' ? at(v) : v]));
    try {
      const { integrity, ...map } = JSON.parse(text); // the checksums go: a file may be changed on its way
      if (map.imports) map.imports = each(map.imports);
      if (map.scopes) map.scopes = Object.fromEntries(Object.entries(map.scopes).map(([k, v]) => [at(k), each(v)]));
      return JSON.stringify(map).replace(/</g, '\\u003c');
    } catch { return text; }
  }

  /**
   * What an attribute must say instead (the same value when it can stay). `address(value)` gives an address's engine address;
   * `full`: the document has no worker, so every address counts, not only those the worker never sees.
   */
  function attribute(tag, name, value, address, full) {
    const go = (v) => (NOT_WEB.test(v) ? v : address(v.trim()));
    if (name === 'src' && /^(?:i?frame|embed)$/.test(tag)) return go(value);
    if (name === 'data' && tag === 'object') return go(value); // a page of its own as well, such as a PDF
    if (tag === 'base') return name === 'href' ? go(value) : value;
    if (tag === 'link' && name === 'rel') { const all = words(value); return all.some((k) => OFF.test(k)) ? all.filter((k) => !OFF.test(k)).join(' ').trim() || 'x-awx-off' : value; }
    if (tag === 'script' && name === 'type') return /^\s*speculationrules\s*$/i.test(value) ? 'x-awx-off' : value;
    if (!full || !value) return value;
    if (LOADS.test(name) || (name === 'href' && HREF.test(tag))) return go(value);
    if (name === 'srcset' || name === 'imagesrcset') return srcset(value, go);
    return name === 'style' && value.includes('(') ? css(value, go) : value;
  }

  /**
   * Changes a page piece by piece: push(text) returns what is ready, end() the rest.
   * `to(address, base)` gives an address's engine address, `base` is the page's real address, `tag` the engine's script tag for
   * the page, `frame` the one for frames that carry their own HTML, `script(text, base)` changes an inline script (none: scripts
   * stay as they are), `full` changes every address, `modules` (through Tor and I2P) those of modules too, `text(value)` turns bytes into text when the
   * page is read as latin1, `xml`: the page is XML, where names may have a prefix and nothing is text by its name.
   */
  function rewriter(o) {
    const { to, script = null, full = false, modules = false, text = null, frame = o.tag || '', xml = false, deep = 0 } = o;
    let { base = '', tag = '' } = o;
    const { home = base } = o; // the page's own address, whatever its <base> says
    const find = /<(?:(!--)|(\/?)([a-z][^\t\n\f\r />]{0,99})(?=[\t\n\f\r />])|([!?]|\/[^a-z]))/gi; // every tag is read, so markup inside an attribute is never taken for a tag
    const ends = { '--': /--!?>/g, '!': />/g }; // by what we are in, below
    const endOf = (kind) => (ends[kind] ||= new RegExp(`</${{ js: 'script', map: 'script', css: 'style' }[kind] || kind}(?=[\\t\\n\\f\\r />])`, 'gi'));
    let held = '';
    let need = 0; // how much must be here before the held text is worth reading again
    let pile = null; // a script not all here yet: { parts, size, tail }; its end is looked for in each new piece only
    let inside = ''; // what we are in: "js", "css", "map" for text that is changed as a whole, "--" a comment, "!" another "<!", "<?" or "</ ", else the element whose text it is
    let hinted = false; // there was a <link>, <meta> or <script> in this text
    let drawn = 0; // open <svg> and <math>: there "/>" does end an element
    let begun = !tag; // the engine's tag is in

    const address = (value) => { try { return to(value, base); } catch { return value; } };
    const plain = (value) => (text ? text(value) : value);
    const handler = (a) => script && a.value.length < SCRIPT_MOST && /^on[a-z]/.test(a.name) && /location|top|parent|postMessage/.test(a.value); // onclick="..."

    /** One tag, changed. */
    function change(name, s, from, attrs) {
      const edits = [];
      const get = (n) => attrs.list.find((a) => a.name === n);
      const read = (a) => decode(plain(a.value));
      const put = (a, value) => edits.push([a.start, a.end, `"${value}"`]);
      const set = (a, value) => { if (value !== read(a) && !(text && /[^\0-\x7f]/.test(value))) put(a, encode(value)); }; // in bytes, only plain ASCII can be written
      const rename = (a, name2) => edits.push([a.from, a.from + a.name.length, name2]);
      for (const a of attrs.list) set(a, attribute(name, a.name, read(a), address, full));
      if (name === 'base' && get('href')) { try { base = new URL(read(get('href')), base).href; } catch { /* the page's own address stays */ } }
      if (name === 'link' && !full && get('href') && /\bicon\b/i.test(get('rel')?.value || '')) set(get('href'), address(read(get('href')))); // the browser gets a popup's icon by itself
      for (const a of attrs.list) if (handler(a)) { const code = decode(a.value); const is = script(code, base); if (is !== code && !/&[#a-z]/i.test(code)) put(a, encode(is)); }
      if (modules && /^(?:embed|object)$/.test(name)) for (const a of attrs.list) if (/^(?:classid|codebase|data|src|type)$/.test(a.name)) rename(a, `data-awx-${a.name}`); // stays empty (public/ax/rt.js)
      const doc = /^i?frame$/.test(name) && get('srcdoc');
      if (doc) {
        const alone = sealed(get('sandbox')?.value);
        const inner = deep < DEEP && rewriter({ ...o, base, home, tag: alone ? sealedTag(frame, to('/', home)) : frame, frame, full: full || alone, text: null, deep: deep + 1 });
        put(doc, inner ? encode(inner.push(decode(doc.value)) + inner.end()) : '');
      }
      // A file that is changed on its way does not match its checksum any more: scripts, and through Tor and I2P styles too.
      const file = name === 'script' ? name : name === 'link' ? decode(`${get('rel')?.value || ''} ${get('as')?.value || ''}`) : '';
      if (get('integrity') && ((script && /\b(?:modulepreload|script)\b/i.test(file)) || (modules && /\b(?:style|stylesheet)\b/i.test(file)))) rename(get('integrity'), 'data-awx-integrity');
      if (name === 'meta') {
        const kind = get('http-equiv'); const content = get('content');
        if (/^\s*content-security-policy/i.test(decode(kind?.value || ''))) put(kind, 'x-awx-off');
        else if (content && /^\s*refresh\s*$/i.test(decode(kind?.value || ''))) set(content, refresh(read(content), address));
      }
      let done = ''; let p = from;
      for (const [start, end, value] of edits.sort((x, y) => x[0] - y[0])) { done += s.slice(p, start) + value; p = end; }
      return done + s.slice(p, attrs.end);
    }

    /** What an element's text becomes once all of it is here. */
    function changeText(kind, body) {
      if (kind === 'js') return mute(body.length < SCRIPT_MOST ? script(body, base) : body, true);
      if (kind === 'map') return importMap(body, address);
      return mute(kind === 'css' ? css(body, (v) => (NOT_WEB.test(v) ? v : address(plain(v)))) : body, false, hinted);
    }
    /** What we are in after this start tag. */
    function enter(name, attrs, closed) {
      if (xml || !TEXT.test(name) || (closed && drawn)) return '';
      const has = (n) => attrs.list.find((a) => a.name === n);
      if (name === 'style') return full ? 'css' : name;
      if (name !== 'script' || has('src')) return name;
      const type = decode(has('type')?.value || '').trim();
      return script && JS.test(type) ? 'js' : modules && /^importmap$/i.test(type) ? 'map' : name;
    }

    function run(s, last) {
      let done = ''; let p = 0;
      for (;;) {
        if (inside) { // up to its end
          const stop = endOf(inside); stop.lastIndex = p;
          const m = stop.exec(s); const end = !m ? -1 : inside === '--' || inside === '!' ? stop.lastIndex : m.index;
          if (end < 0) {
            const rest = s.slice(p);
            hinted ||= HINTS.test(rest);
            if (last) return done + mute(rest, false, hinted);
            if (/^(?:js|css|map)$/.test(inside)) { pile = { parts: [rest], size: rest.length, tail: rest.slice(-16) }; return done; }
            let q = Math.max(p, s.length - 16); // the end may be starting
            if (hinted) { // nor may a piece end inside one of those attributes
              let from = 0;
              for (const h of rest.matchAll(HINT)) { from = h.index + h[0].length; if (p + from > q) q = Math.min(q, p + h.index); }
              const undone = rest.slice(from).search(UNDONE);
              if (undone >= 0) q = Math.min(q, p + from + undone);
            }
            if (s.length - q > MOST) throw new Error('an attribute without an end');
            held = s.slice(q);
            if (held.length > 65536) need = held.length * 2; // read a few times, not once for every piece that arrives
            return done + mute(s.slice(p, q), false, hinted);
          }
          done += changeText(inside, s.slice(p, end));
          p = end; inside = ''; hinted = false;
        }
        find.lastIndex = p;
        const m = find.exec(s);
        if (!m) {
          const tail = last ? null : /<(?:!-?|\/?(?:[a-z][^\t\n\f\r />]{0,99})?)?$/i.exec(s.slice(Math.max(p, s.length - 102))); // a tag may be starting here
          held = tail ? tail[0] : '';
          return done + s.slice(p, s.length - held.length);
        }
        if (m[1] || m[4]) { const q = m.index + (m[1] ? 2 : 1); done += s.slice(p, q); p = q; inside = m[1] ? '--' : '!'; continue; } // "<!-->" is a whole comment
        const name = (xml ? m[3].slice(m[3].lastIndexOf(':') + 1) : m[3]).toLowerCase();
        const attrs = attributes(s, m.index + m[0].length);
        if (!attrs.end) {
          if (last) return done + mute(s.slice(p));
          if (s.length - m.index <= MOST) { // a huge tag is read a few times, not once for every piece that arrives
            held = s.slice(m.index);
            if (held.length > 65536) need = held.length * 2;
            return done + s.slice(p, m.index);
          }
          if (SOME.test(name)) throw new Error(`a <${name}> without an end`);
          return done + mute(s.slice(p));
        }
        const closing = m[2] === '/'; const whole = s[attrs.end - 2] === '/';
        const is = !closing && (full || SOME.test(name) || attrs.list.some(handler)) ? change(name, s, m.index, attrs) : s.slice(m.index, attrs.end);
        done += s.slice(p, m.index) + (is.includes('<', 1) ? `<${mute(is.slice(1))}` : is);
        p = attrs.end;
        if (name === 'svg' || name === 'math') drawn = Math.max(0, drawn + (closing ? -1 : whole ? 0 : 1));
        if (!closing) inside = enter(name, attrs, whole);
      }
    }

    /** Puts the engine's tag in: right after <head>, else after the doctype, else first. Waits for up to 16 KB to find out. Returns [ready, rest]. */
    function begin(s, last) {
      const lead = /[\t\n\f\r ]+|<!--|<!doctype[^>]*>|<(?:html|head)(?=[\t\n\f\r />])/iy;
      let p = /^(?:\uFEFF|\xEF\xBB\xBF)?/.exec(s)[0].length; let at = 0; let m; let head = false;
      while (!head && (lead.lastIndex = p, m = lead.exec(s))) {
        let end = lead.lastIndex;
        if (m[0] === '<!--') { const stop = endOf('--'); stop.lastIndex = p + 2; end = stop.exec(s) ? stop.lastIndex : 0; } else if (/^<h/i.test(m[0])) ({ end } = attributes(s, end));
        if (!end) break;
        p = end;
        head = /^<head/i.test(m[0]);
        if (head || /^<!d/i.test(m[0])) at = p;
      }
      if (!head && !last && s.length < 16384 && /^(?:$|<!--|<[^>]*$|<(?:html|head)[\t\n\f\r /])/i.test(s.slice(p))) { held = s; return null; }
      begun = true;
      const t = tag; tag = '';
      return [s.slice(0, at) + t, s.slice(at)];
    }

    return {
      push(chunk) {
        if (pile) {
          const seam = pile.tail + chunk;
          pile.parts.push(chunk); pile.size += chunk.length; pile.tail = seam.slice(-16);
          if (seam.search(endOf(inside)) < 0) {
            if (pile.size < SCRIPT_MOST) return '';
            inside = inside === 'css' ? 'style' : 'script'; // too much to wait for: it goes on as it is
          }
          chunk = pile.parts.join(''); pile = null;
        }
        held += chunk;
        if (held.length < need) return '';
        const s = held; held = ''; need = 0;
        const parts = begun ? ['', s] : begin(s, false);
        return parts ? parts[0] + run(parts[1], false) : '';
      },
      end() {
        const s = (pile ? pile.parts.join('') : '') + held; held = ''; pile = null;
        const [first, rest] = begun ? ['', s] : begin(s, true);
        return first + run(rest, true);
      },
    };
  }

  out.AwxHtml = { rewriter, attribute, css, importMap, sealed, sealedTag };
})(typeof module === 'object' && module.exports ? module.exports : self);
