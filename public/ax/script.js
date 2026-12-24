/* AWprox engine: what a website's script says about its own address. A page inside AWprox really lives at AWprox's address, in a
 * frame, and a script can read both (location.host, top !== self). Neither can be overridden from a page, so the few places
 * that read them are pointed at stand-ins (public/ax/rt.js): `location` -> `$awxL(location)`, `top` -> `$awxT(top)`, `x.location`
 * -> `$awxS(x).location`, `{ top: t } = window` -> `{ $awx_t: t } = window`. The stand-ins hand anything that is not a window, a
 * document or an address straight back, so a variable or a property that only happens to have that name keeps working.
 * `x.postMessage(` -> `x[$awxM](` is the same property, but reading it notes which window is speaking: the receiver has to know
 * (event.source). Everything else in the script stays byte for byte.
 * `link` (through Tor and I2P, where the browser may connect to engine addresses only): modules a script imports get theirs here.
 * This reads tokens, not a syntax tree: strings, templates, comments and regular expressions are skipped exactly, and a script
 * it cannot follow to the end is returned as it was. Works on text read as latin1 too: the names looked for are plain ASCII. */
(function (out) {
  const set = (s) => new Set(s.split(' '));
  // After these words a "/" starts a regular expression, and a name is being read, not declared.
  const BEFORE_VALUE = set('return typeof case do else in instanceof new void delete throw of yield await default extends');
  const DECLARES = set('var let const function class import as get set static async catch enum');
  const NO_START = set('import super new'); // what follows a dot after these cannot be wrapped by itself
  const CONTROL = set('if while for with');
  const BEFORE_BLOCK = new Set(['', ')', ';', '{', '}', '=>', 'else', 'do', 'try', 'finally']); // a "{" after these holds statements
  const WINDOWS = set('window self globalThis parent top');
  const COMPARES = set('=== !== == !=');
  const OF_WINDOW = set('location document postMessage frames self window parent top name length closed focus history');
  // What a character is: 1 starts a name, 2 a digit, 3 a space. Anything past ASCII counts as part of a name.
  const KIND = new Uint8Array(128);
  for (let c = 0; c < 128; c++) KIND[c] = (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 95 || c === 36 ? 1 : c >= 48 && c <= 57 ? 2 : c === 32 || (c >= 9 && c <= 13) ? 3 : 0;
  const isWord = (c) => c > 127 || KIND[c] === 1 || KIND[c] === 2;
  // Words that matter are told apart by length and first letter first, so most names are never cut out of the text.
  const WORTH = new Uint8Array(16 * 128);
  for (const w of [...BEFORE_VALUE, ...DECLARES, ...CONTROL, ...WINDOWS, 'try', 'finally', 'location', 'postMessage', 'super', 'from', 'export', 'break', 'continue']) WORTH[w.length * 128 + w.charCodeAt(0)] = 1;

  /**
   * The script with its reads of its own address pointed at the stand-ins; the same string when there is nothing to change.
   * `link`: { to(address), here } gives a module's engine address, and this file's own.
   */
  function rewrite(src, link = null) {
    if (!/\blocation\b|\btop\b|\bparent\b|\bpostMessage\b/.test(src) && !(link && /\bimport\b|\bfrom\b/.test(src))) return src;
    const n = src.length;
    const at = (p) => src.charCodeAt(p); // NaN past the end
    const edits = []; // [start, end, text]
    const stack = []; // open brackets: { c, control, params, block, cls, index, chain, imports, pending, taken }
    const classes = []; // how deep each "class" was whose body has not begun
    const written = []; // edits for `location = x`, used when the script has no variable of that name
    let declared = false;
    let i = 0;
    // The last three tokens: words and punctuation as text, '_' for a name that does not matter, '"' for a string, template,
    // number or regular expression. `value`: the last one ends a value, so a "/" divides.
    let t1 = ''; let t2 = ''; let t3 = '';
    let value = false;
    let deleting = false; // inside `delete a.b.location`
    let dot = 0; // where the last "." or "?." is
    let chain = -1; // where the value that ends here starts, as a in a.b(c)[d]; -1: not known
    let maybe = false; // there is a "?." in it: the rest of it is left out when nothing is there
    const push = (t, isValue) => { t3 = t2; t2 = t1; t1 = t; value = isValue; };

    /** The index of the next token from `p` on, past spaces and comments. */
    const skip = (p) => {
      for (;;) {
        const c = at(p);
        if (KIND[c] === 3) p++;
        else if (c === 47 && at(p + 1) === 47) { p = src.indexOf('\n', p); if (p < 0) return n; }
        else if (c === 47 && at(p + 1) === 42) { p = src.indexOf('*/', p + 2) + 2; if (p < 2) return n; }
        else return p;
      }
    };
    /** The word at p. */
    const wordAt = (p) => { let e = p; while (isWord(at(e))) e++; return src.slice(p, e); };
    /** The punctuation at p: comparisons, arrows, "...", "?.", "++", "--" and "op=" (any other assignment) as such, else one character. */
    const punct = (p) => {
      const c = at(p); const d = at(p + 1); const e = at(p + 2);
      if (c === 61) return d === 61 ? (e === 61 ? '===' : '==') : d === 62 ? '=>' : '=';
      if (c === 33) return d === 61 ? (e === 61 ? '!==' : '!=') : '!';
      if (c === 46) return d === 46 && e === 46 ? '...' : '.';
      if (c === 63) return d === 46 && KIND[e] !== 2 ? '?.' : d === 63 && e === 61 ? 'op=' : '?';
      if ((c === 43 || c === 45) && d === c) return c === 43 ? '++' : '--';
      if (d === 61) return c === 60 || c === 62 ? '<' : '+-*/%&|^'.includes(src[p]) ? 'op=' : src[p];
      if (d === c && (e === 61 || (e === c && at(p + 3) === 61)) && '*<>&|'.includes(src[p])) return 'op=';
      return src[p];
    };
    /** Skips a template's text from p to its end or its next ${; the index after that, or -1. */
    const template = (p) => {
      for (; p < n; p++) {
        const c = at(p);
        if (c === 92) p++;
        else if (c === 96) { push('"', true); return p + 1; }
        else if (c === 36 && at(p + 1) === 123) { stack.push({ c: 96 }); push('(', false); return p + 2; }
      }
      return -1;
    };

    /** `location`, `top` or `parent` at [start, end): is it read here, and so in need of its stand-in? */
    const consider = (start, end, name) => {
      const top = name !== 'location'; const key = name === 'location' ? 'l' : name === 'top' ? 't' : 'p';
      const p = skip(end);
      const next = p >= n ? '' : isWord(at(p)) ? wordAt(p) : punct(p);
      // Sending another window somewhere (public/ax/rt.js): a blank one would go straight to the site, and a frame may not move the page around it.
      const wrap = () => { if (chain < 0) edits.push([start, end, `$awx_${key}`]); else edits.push([chain, chain, isWord(at(chain - 1)) ? ' $awxS(' : '$awxS('], [dot, dot, maybe && t1 === '.' ? ')?' : ')']); };
      if (next === '=' && key === 'l' && t1 === '.') { wrap(); return; }
      const open = stack[stack.length - 1];
      const member = next === '.' || next === '?.' || next === '[';
      if (open?.names) { declared ||= key === 'l'; return; } // import { top } from, export { location }
      if (t1 === 'typeof' && !member) return; // asks whether there is such a name: a worker has no top or parent
      if ((t1 === 'break' || t1 === 'continue') && !member && next !== '=' && next !== '(') return; // a loop's label
      const list = open && !open.block && !open.cls && !open.index && open;
      if (next === '=' && list && ((list.c === 123 && t1 === ':') || (list.c === 91 && t1 === '['))) { declared ||= key === 'l'; return; } // a name in a pattern, with a value for when there is none
      if (next === '=' && key === 'l' && !DECLARES.has(t1) && t1 !== ',' && t1 !== '(' && t1 !== '#' && !(/^[{};]$/.test(t1) && open && !open.block)) { written.push([start, end, '$awxL(location).href']); return; }
      if (next === '=' || next === '=>') declared ||= key === 'l';
      if (next === '=' || next === 'op=' || next === '++' || next === '--' || next === '=>' || next === '(') return; // written, declared or called
      if (t1 === '.' || t1 === '?.') {
        if (deleting) return;
        if (top) { // .top is mostly a position on the page: only where a window is meant
          const then = next === '.' || next === '?.' ? wordAt(skip(p + next.length)) : '';
          if (!(WINDOWS.has(t2) || COMPARES.has(next) || COMPARES.has(t3) || OF_WINDOW.has(then))) return;
        }
        wrap();
        return;
      }
      if (open?.c === 123 && (t1 === '{' || t1 === ',') && (next === ':' || next === ',' || next === '}')) (open.taken ||= []).push([start, end, `$awx_${key}${next === ':' ? '' : `:${name}`}`]); // out of a window? known at the closing bracket
      if (DECLARES.has(t1) || t1 === '#' || (t1 === '*' && t2 === 'function')) { declared ||= key === 'l'; return; }
      const edit = [start, end, `$awx${key.toUpperCase()}(${name})`];
      if (member) { edits.push(edit); return; }
      if (next === ':') { if (t1 === '?' || t1 === 'case') edits.push(edit); return; } // else a key or a label
      if (COMPARES.has(next)) { edits.push(edit); return; }
      // Alone in a bracket it may be a name in a pattern, as in (location) => 1, [a, location] = b, { b: location } = c: known when the bracket closes.
      if (list && (t1 === ',' || t1 === '...' || t1 === (list.c === 123 ? ':' : src[list.at]))) {
        if (list.params) declared ||= key === 'l';
        else (list.pending ||= []).push(list.c === 123 && t1 === ',' ? [start, end, `${name}:${edit[2]}`] : edit);
        return;
      }
      if (list?.c === 123 && t1 === '{') { (list.pending ||= []).push([start, end, `${name}:${edit[2]}`]); return; } // shorthand
      if (t1 === '' || t1 === ';' || t1 === '{' || t1 === '}' || t1 === ',') { declared ||= key === 'l'; return; } // a statement of its own, a class field, var a, location
      edits.push(edit);
    };

    while (i < n) {
      const c = at(i);
      const kind = c > 127 ? 1 : KIND[c];
      if (kind === 3) { i++; continue; }
      if (kind === 1 || c === 92) {
        const start = i;
        for (;;) {
          while (isWord(at(i))) i++;
          if (at(i) !== 92) break; // \u0061 or \u{61} in a name
          i += 2;
          if (at(i) === 123) { i = src.indexOf('}', i) + 1; if (!i) return src; }
        }
        const len = i - start;
        const prop = t1 === '.' || t1 === '?.';
        if (!prop) { chain = t1 === 'new' ? -1 : start; maybe = false; }
        if (len > 15 || c > 127 || !WORTH[len * 128 + c]) { push('_', true); continue; }
        const name = src.slice(start, i);
        if (!prop && NO_START.has(name)) chain = -1;
        if (name === 'location' || name === 'top' || name === 'parent') { consider(start, i, name); push(name, true); continue; }
        if (name === 'postMessage') {
          const next = src[skip(i)];
          if (prop && (next === '(' || next === '.')) edits.push(t1 === '.' ? [dot, i, '[$awxM]'] : [start, i, '[$awxM]']);
          push('_', true); continue;
        }
        // `of` is a word of its own only after a name, in for (x of y); minified code uses it as a variable.
        const before = !prop && BEFORE_VALUE.has(name) && !(name === 'of' && !value);
        if (before && name === 'delete') deleting = true;
        if (name === 'class' && !prop) classes.push(stack.length);
        push(prop ? '_' : name, !before);
        if (prop && WINDOWS.has(name)) t1 = name; // e.window.location, a.top.location
        continue;
      }
      if (kind === 2 || (c === 46 && KIND[at(i + 1)] === 2)) { // a number: 1, .5, 0xff, 1e-5, 10n
        const hex = c === 48 && (at(i + 1) | 32) === 120;
        for (i++; ; i++) { const d = at(i); if (isWord(d) || d === 46) { if (!hex && (d | 32) === 101 && (at(i + 1) === 43 || at(i + 1) === 45)) i++; } else break; }
        chain = -1; push('"', true); continue;
      }
      if (c === 34 || c === 39) { // "..." or '...'
        let p = i + 1;
        for (; ; p++) { const d = at(p); if (d === 92) p++; else if (d === c) break; else if (d === 10 || !(p < n)) return src; }
        if (link && (t1 === 'import' || t1 === 'from')) { const was = src.slice(i + 1, p); const is = was.includes('\\') ? was : link.to(was); if (is !== was) edits.push([i, p + 1, JSON.stringify(is)]); }
        i = p + 1; chain = -1; push('"', true); continue;
      }
      if (c === 96) { chain = -1; i = template(i + 1); if (i < 0) return src; continue; }
      if (c === 47) {
        const d = at(i + 1);
        if (d === 47 || d === 42) { i = skip(i); continue; }
        if (!value) { // a regular expression
          let p = i + 1; let inClass = false;
          for (; ; p++) { const e = at(p); if (e === 92) p++; else if (e === 10 || !(p < n)) return src; else if (e === 91) inClass = true; else if (e === 93) inClass = false; else if (e === 47 && !inClass) break; }
          i = p + 1; while (isWord(at(i))) i++;
          chain = -1; push('"', true); continue;
        }
      }
      if (c === 40 || c === 91 || c === 123) { // ( [ {
        const word = c === 40 && t2 !== '.' && t2 !== '?.';
        const body = c === 123 && classes[classes.length - 1] === stack.length && classes.pop() !== undefined;
        const imports = Boolean(link) && c === 40 && t1 === 'import';
        if (imports) edits.push([i + 1, i + 1, '$awxI(']);
        // After a value a bracket goes on with it: a call, or one of its parts. Else it starts a value of its own.
        const names = c === 123 && (t1 === 'export' || t1 === 'import' || (t1 === ',' && t3 === 'import'));
        stack.push({ c, at: i, names, cls: body, index: c === 91 && (value || t1 === '?.') && t1 !== 'const' && t1 !== 'let' && t1 !== 'var', chain: value || t1 === '?.' ? chain : c === 123 || t1 === 'new' ? -1 : i, maybe: (value || t1 === '?.') && maybe, imports, block: c === 123 && !body && BEFORE_BLOCK.has(t1), control: word && CONTROL.has(t1), params: word && (t1 === 'function' || t2 === 'function' || t1 === 'catch' || (t1 === '*' && t2 === 'function') || (t2 === '*' && t3 === 'function')) });
        push(src[i++], false); if (c !== 91) deleting = false; continue;
      }
      if (c === 41 || c === 93 || c === 125) { // ) ] }
        const open = stack.pop();
        if (!open) return src;
        if (c === 125 && open.c === 96) { chain = -1; i = template(i + 1); if (i < 0) return src; continue; }
        if (open.c !== (c === 41 ? 40 : c - 2)) return src;
        if (open.imports) edits.push([i, i, `,${JSON.stringify(link.here)})`]);
        i++;
        if (open.pending) {
          const p = skip(i); const next = p < n && isWord(at(p)) ? wordAt(p) : punct(p); const up = stack[stack.length - 1];
          // (a, location) => and method(location) { name parameters, [location] = and for ([location] of names variables. Within another bracket that one decides, but a key in [ ] is always read.
          const names = c === 41 ? next === '=>' || (next === '{' && !open.control) : next === '=' || (up?.control && (next === 'of' || next === 'in'));
          const inside = c !== 41 && up && !up.block && !up.cls && !up.index && !up.control && up.c !== 96 && !(up.c === 123 && next === ':');
          if (names || (inside && up.params)) declared = true;
          else if (inside) (up.pending ||= []).push(...open.pending);
          else for (const e of open.pending) edits.push(e);
        }
        if (open.taken && punct(skip(i)) === '=') {
          const from = skip(skip(i) + 1); const word = wordAt(from); const then = src[skip(from + word.length)];
          if ((WINDOWS.has(word) || word === 'document') && then !== '.' && then !== '[' && then !== '(') edits.push(...open.taken);
        }
        if (c !== 93) deleting = false;
        chain = c === 125 ? -1 : open.chain; maybe = open.maybe;
        push(src[i - 1], c === 93 || (c === 41 && !open.control)); // after if (...) and after } a "/" starts a regular expression
        continue;
      }
      const t = punct(i);
      if (t === '.' || t === '?.') dot = i; else deleting = false;
      if (t === '?.') maybe = true;
      if (t === ',') { const open = stack[stack.length - 1]; if (open?.imports) { open.imports = false; edits.push([i, i, `,${JSON.stringify(link.here)})`]); } }
      if (t === 'op=') i = src.indexOf('=', i) + 1; else i += t.length;
      push(t, (t === '++' || t === '--') && value);
    }
    if (!declared) edits.push(...written);
    if (stack.length || !edits.length) return src;
    edits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let text = ''; let from = 0;
    for (const [s, e, r] of edits) { text += src.slice(from, s) + r; from = e; }
    return text + src.slice(from);
  }

  /** What a module is called by, with `to(address)` for a whole address or a path; a name (react) or a path from the file itself (./near.js) stays. */
  const linked = (name, to) => (/^(?:https?:)?\/\/|^\//i.test(name) ? to(name) : name);

  /** Puts `code` at the start of a script, after its opening comments and "use strict". */
  function prepend(src, code) {
    const at = /^(?:\s|\/\/[^\n]*\n|\/\*(?:[^*]|\*(?!\/))*\*\/)*(?:'use strict'|"use strict");?/.exec(src)?.[0].length || 0;
    return src.slice(0, at) + code + src.slice(at);
  }

  out.AwxScript = { rewrite, linked, prepend };
})(typeof module === 'object' && module.exports ? module.exports : self);
