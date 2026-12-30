/* The owner's IDE: the files of the server, a search through AWprox's code, an editor (Ace) and terminals (xterm.js). Everything it does
 * is done, and allowed or refused, by the server (server/ide.js). The key that the passcode gives is only here, in this module's memory. */
import { h, mount as fill } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { api, get as ask } from '../../core/api.js';
import { auth } from '../../core/auth.js';
import { confirmDialog, contextMenu, promptDialog, toast } from '../../core/ui.js';

let key = '';
let before = ''; // the last one, while it is locked: with the passcode it gives the terminals back
/** Open files, also while the window is closed or locked: nothing that is not saved is lost before this page is. path -> { path, session, version, crlf } */
const files = new Map();
let whose = ''; // the owner they belong to
let changed = () => {}; // what the window that is open does when one of them changes
const unsaved = () => [...files.values()].filter((f) => !f.session.getUndoManager().isClean());
window.addEventListener('beforeunload', (e) => { if (unsaved().length) e.preventDefault(); });

const script = (src) => new Promise((resolve, reject) => document.head.append(h('script', { src, onload: resolve, onerror: () => reject(new Error(`${src} did not load`)) })));
const style = (href) => new Promise((resolve) => document.head.append(h('link', { rel: 'stylesheet', href, onload: resolve, onerror: resolve })));
let tools = null;
/** The editor and the terminal, loaded once, when somebody has unlocked the IDE. */
const load = () => (tools ||= (async () => {
  await script('/vendor/ace/ace.js');
  const { ace } = window;
  ace.config.set('basePath', '/vendor/ace');
  ace.config.set('loadWorkerFromBlob', false);
  await Promise.all(['ext-modelist', 'ext-language_tools', 'ext-searchbox'].map((n) => script(`/vendor/ace/${n}.js`)));
  const [{ Terminal }, { FitAddon }, { io }] = await Promise.all([import('/vendor/xterm/lib/xterm.mjs'), import('/vendor/xterm-fit/addon-fit.mjs'), import('/vendor/socket.io/socket.io.esm.min.js'), style('/vendor/xterm/css/xterm.css')]);
  return { ace, modeOf: (p) => ace.require('ace/ext/modelist').getModeForPath(p).mode, Terminal, FitAddon, io };
})().catch((err) => { tools = null; throw err; }));

export function mount(body, ctx) {
  let closed = false;
  let at = { root: '', sep: '/', idle: 15 };
  let current = null; // the file in the editor
  let editor = null;
  let idle = 0;
  let told = 0; // when the server last heard of us
  const terminals = [];
  const back = ctx.args?.restored || {}; // what was open before the page was loaded again
  const joined = (dir, name) => `${dir.replace(/[\\/]+$/, '')}${at.sep}${name}`;
  const base = (p) => p.split(/[\\/]/).pop() || p;
  const short = (p) => (p.startsWith(at.root + at.sep) ? p.slice(at.root.length + 1) : p);

  /** One request to the server. One that finds the IDE locked shows the lock. */
  const call = async (path, { method = 'GET', body: data } = {}) => {
    try {
      const r = await api(`/api/ide${path}`, { method, body: data, timeout: 75_000, headers: { 'X-AWX-IDE': key } });
      told = Date.now();
      used();
      return r;
    } catch (err) { if (err.code === 'ide_locked') lock('It was locked because nobody used it, or you signed in anew.'); throw err; }
  };
  const says = (title) => (err) => { if (err.code !== 'ide_locked') toast(title, { body: err.message, type: 'err', timeout: 9000 }); };
  /** The server locks by itself after a while without use. The page then covers everything too. */
  const used = () => { clearTimeout(idle); if (key) idle = setTimeout(() => lock('It was locked because nobody used it for a while.'), at.idle * 60_000); };
  /** Somebody works in it. The server counts for itself, so it hears of that once a minute. */
  const busy = () => { if (!key) return; used(); if (Date.now() - told > 60_000) { told = Date.now(); call('/here', { method: 'POST', body: {} }).catch(() => {}); } };

  // ------------------------------------------------------------------ the lock
  const gate = h('div', { class: 'ide-gate' });
  /** Closes it until the passcode is typed again. Like a locked computer: what runs in the terminals goes on, unless `end`. */
  function lock(why = '', end = false) {
    if (!key && !end) return;
    const last = key || before;
    if (last) api('/api/ide/lock', { method: 'POST', body: { keep: !end }, headers: { 'X-AWX-IDE': last } }).catch(() => {});
    key = '';
    before = end ? '' : last;
    clearTimeout(idle);
    if (end) for (const t of terminals.splice(0)) t.end();
    if (closed) return;
    root.classList.remove('open');
    paintGate(why);
  }
  async function paintGate(why = '') {
    const card = (ic, title, ...rest) => fill(gate, h('div', { class: 'ide-card' }, h('span', { class: 'ide-lock' }, icon(ic)), h('h2', {}, title), ...rest));
    card('lock', 'IDE', h('span', { class: 'spinner' }));
    const s = await ask('/api/ide/state').catch((err) => ({ closed: err.message }));
    if (key || closed) return;
    if (s.closed) { card('shield', 'The IDE cannot open here', h('p', { class: 'muted' }, s.closed), h('button', { class: 'btn', type: 'button', onclick: () => paintGate() }, 'Try again')); return; }
    if (!s.passcode) {
      card('key', 'First your passcode', h('p', { class: 'muted' }, 'The IDE opens this whole server, so it always asks for a passcode, besides your sign-in. You set it once in the server\'s own terminal, in the folder of AWprox:'),
        h('code', { class: 'ide-command' }, `npm run passcode -- ${auth.user?.username || ''}`), h('button', { class: 'btn', type: 'button', onclick: () => paintGate() }, 'I have done that'));
      return;
    }
    const input = h('input', { class: 'input', type: 'password', autocomplete: 'off', 'aria-label': 'Passcode', placeholder: 'Passcode', required: true });
    const said = h('p', { class: 'hint err', role: 'alert' });
    const button = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Unlock');
    const submit = async (e) => {
      e.preventDefault();
      button.disabled = true;
      said.textContent = '';
      try {
        const r = await api('/api/ide/unlock', { method: 'POST', body: { passcode: input.value }, headers: before ? { 'X-AWX-IDE': before } : {} });
        key = r.key;
        before = '';
        input.value = '';
        at = { root: r.root, sep: r.separator, idle: r.idleMinutes };
        await enter();
      } catch (err) { key = ''; said.textContent = err.message; input.select(); } finally { button.disabled = false; }
    };
    card('lock', 'The IDE is locked', why ? h('p', { class: 'muted' }, why) : null, h('form', { onsubmit: submit }, input, button), said,
      h('p', { class: 'hint' }, 'It opens every file and a terminal on this server. It locks itself after 15 minutes without use.'));
    if (ctx.isActive?.() !== false) input.focus();
  }

  // ------------------------------------------------------------------ files on the left
  const tree = h('div', { class: 'ide-tree', role: 'tree', 'aria-label': 'Files' });
  const folders = new Map(); // open folder -> its entries
  let top = '';
  const list = async (dir) => { const r = await call(`/files?path=${encodeURIComponent(dir)}`); folders.set(r.path, r.entries); return r; };
  function paintTree() {
    const row = (dir, e, depth) => {
      const p = joined(dir, e.name);
      const isOpen = e.dir && folders.has(p);
      const f = files.get(p);
      return [h('button', { class: ['ide-row', current?.path === p && 'on'], type: 'button', role: 'treeitem', translate: 'no', 'aria-expanded': e.dir ? String(isOpen) : null, 'aria-selected': String(current?.path === p), 'aria-level': depth + 1, title: p, style: { '--depth': depth }, onclick: () => (e.dir ? fold(p) : openFile(p)), oncontextmenu: (ev) => { ev.preventDefault(); menu(ev, dir, e); } },
        icon(e.dir ? (isOpen ? 'chevron-down' : 'chevron-right') : 'file'), h('span', { class: 'truncate' }, e.name), f && !f.session.getUndoManager().isClean() ? h('i', { class: 'ide-dot' }) : null),
      isOpen ? folders.get(p).map((x) => row(p, x, depth + 1)) : null];
    };
    const y = tree.scrollTop;
    fill(tree, (folders.get(top) || []).map((e) => row(top, e, 0)));
    tree.scrollTop = y;
    place.textContent = top === at.root ? 'AWprox' : top;
    place.title = top;
  }
  const fold = async (p) => { if (folders.has(p)) { for (const k of [...folders.keys()]) if (k === p || k.startsWith(p + at.sep)) folders.delete(k); } else await list(p).catch(says('This folder did not open')); paintTree(); };
  const go = async (dir) => { try { const r = await list(dir); for (const k of [...folders.keys()]) if (k !== r.path) folders.delete(k); top = r.path; paintTree(); } catch (err) { says('This folder did not open')(err); } };
  tree.addEventListener('keydown', (e) => {
    const rows = [...tree.querySelectorAll('.ide-row')];
    const i = rows.indexOf(document.activeElement);
    if (i < 0) return;
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rows.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); rows[Math.max(0, Math.min(rows.length - 1, to))].focus(); }
    if ((e.key === 'ArrowRight' && rows[i].getAttribute('aria-expanded') === 'false') || (e.key === 'ArrowLeft' && rows[i].getAttribute('aria-expanded') === 'true')) { e.preventDefault(); rows[i].click(); setTimeout(() => tree.querySelectorAll('.ide-row')[i]?.focus(), 60); }
  });
  const again = async (dir) => { await list(dir).catch(() => {}); paintTree(); };
  const named = (title, value = '') => promptDialog({ title, value, okText: 'OK', validate: (v) => (!v.trim() ? 'Enter a name.' : /[\\/]/.test(v) ? 'A name has no / or \\ in it.' : null) });
  async function make(dir, folder) {
    const name = (await named(folder ? 'New folder' : 'New file'))?.trim();
    if (!name) return;
    try { await call('/make', { method: 'POST', body: { path: joined(dir, name), dir: folder } }); await again(dir); if (!folder) openFile(joined(dir, name)); } catch (err) { says('That could not be made')(err); }
  }
  /** The open files go along with what was renamed, itself or a folder they are in. */
  function moved(from, to) {
    for (const [p, f] of [...files]) if (p === from || p.startsWith(from + at.sep)) { files.delete(p); f.path = to + p.slice(from.length); files.set(f.path, f); }
    paintTabs();
  }
  function menu(ev, dir, e) {
    const p = joined(dir, e.name);
    contextMenu([
      e.dir ? { label: 'New file', icon: 'plus', onClick: () => make(p, false) } : { label: 'Open', icon: 'edit', onClick: () => openFile(p) },
      e.dir ? { label: 'New folder', icon: 'folder', onClick: () => make(p, true) } : null,
      { label: 'Rename', icon: 'edit', onClick: async () => { const name = (await named('Rename', e.name))?.trim(); if (!name || name === e.name) return; try { await call('/move', { method: 'POST', body: { from: p, to: joined(dir, name) } }); moved(p, joined(dir, name)); await again(dir); } catch (err) { says('That could not be renamed')(err); } } },
      { label: 'Copy path', icon: 'copy', onClick: () => navigator.clipboard?.writeText(p).catch(() => {}) },
      { label: 'Delete', icon: 'trash', danger: true, onClick: async () => {
        if (!await confirmDialog({ title: `Delete "${e.name}"?`, body: 'It goes from the server. A copy stays in the folder ide-trash of AWprox\'s data.', confirmText: 'Delete', danger: true })) return;
        try { await call('/delete', { method: 'POST', body: { path: p } }); if (files.has(p)) shut(p, true); await again(dir); } catch (err) { says('That could not be deleted')(err); }
      } },
    ].filter(Boolean), { x: ev.clientX, y: ev.clientY });
  }

  // ------------------------------------------------------------------ search
  const hits = h('div', { class: 'ide-hits', hidden: true, role: 'list' });
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search in all files', 'aria-label': 'Search in all files', autocomplete: 'off', spellcheck: false });
  async function find(e) {
    e?.preventDefault();
    const q = search.value.trim();
    hits.hidden = !q; tree.hidden = Boolean(q);
    if (!q) return;
    fill(hits, h('span', { class: 'spinner' }));
    try {
      const r = await call(`/search?q=${encodeURIComponent(q)}`);
      if (search.value.trim() !== q) return;
      const row = (file, line, text) => h('button', { class: 'ide-hit', type: 'button', translate: 'no', title: `${file}${line ? `:${line}` : ''}`, onclick: () => openFile(joined(at.root, file.replaceAll('/', at.sep)), line) }, h('span', { class: 'truncate' }, line ? `${base(file)}:${line}` : file), line ? h('code', { class: 'truncate' }, text) : null);
      fill(hits, r.files.length || r.lines.length ? [h('p', { class: 'hint' }, r.more ? 'The first 300 places' : `${r.lines.length} ${r.lines.length === 1 ? 'place' : 'places'} in ${r.files.length} ${r.files.length === 1 ? 'file' : 'files'}`), r.files.filter((f) => base(f).toLowerCase().includes(q.toLowerCase())).slice(0, 12).map((f) => row(f)), r.lines.map((l) => row(l.file, l.line, l.text))] : h('p', { class: 'hint' }, 'Nothing found.'));
    } catch (err) { fill(hits, h('p', { class: 'hint err' }, err.message)); }
  }
  search.addEventListener('input', () => { if (!search.value.trim()) find(); });

  // ------------------------------------------------------------------ the editor
  const tabs = h('div', { class: 'ide-tabs', role: 'tablist', 'aria-label': 'Open files' });
  const pane = h('div', { class: 'ide-editor' });
  const empty = h('div', { class: 'ide-empty muted' }, icon('code'), h('p', {}, 'Open a file on the left.'), h('p', { class: 'hint' }, 'Ctrl+S saves, Ctrl+F searches in the file, F1 shows everything the editor can.'));
  function paintTabs() {
    fill(tabs, [...files.values()].map((f) => h('div', { class: ['ide-tab', f === current && 'on'] },
      h('button', { type: 'button', role: 'tab', translate: 'no', 'aria-selected': String(f === current), title: f.path, onclick: () => show(f), onauxclick: (e) => { if (e.button === 1) shut(f.path); } }, base(f.path), f.session.getUndoManager().isClean() ? null : h('i', { class: 'ide-dot', title: 'Not saved' })),
      h('button', { class: 'ide-x', type: 'button', 'aria-label': `Close ${base(f.path)}`, onclick: () => shut(f.path) }, icon('x')))));
    save.disabled = !current || current.session.getUndoManager().isClean();
  }
  function show(f, line) {
    current = f || null;
    empty.hidden = Boolean(f);
    pane.hidden = !f;
    if (f) { editor.setSession(f.session); if (line) editor.gotoLine(line, 0, true); editor.focus(); }
    ctx.setTitle?.(f ? `${base(f.path)} - IDE` : 'IDE');
    paintTabs();
    paintTree();
  }
  async function openFile(p, line) {
    if (files.has(p)) { show(files.get(p), line); return; }
    try {
      const r = await call(`/file?path=${encodeURIComponent(p)}`);
      if (r.binary || r.big) { toast(r.big ? 'That file is too big for the editor' : 'That is not a text file', { body: 'The terminal can still work with it.', type: 'warn' }); return; }
      const { ace, modeOf } = await load();
      if (files.has(r.path)) { show(files.get(r.path), line); return; } // clicked twice
      const f = { path: r.path, version: r.version, crlf: r.crlf, session: ace.createEditSession(r.text, modeOf(r.path)) };
      f.session.setUseWrapMode(false);
      f.session.setTabSize(2);
      f.session.on('change', () => setTimeout(() => changed(f)));
      files.set(f.path, f);
      show(f, line);
    } catch (err) { says('This file did not open')(err); }
  }
  /** Only the dot of one file, so typing does not build the tree anew. */
  const mark = (f) => { const b = [...tree.querySelectorAll('.ide-row')].find((x) => x.title === f.path); if (!b) return; const clean = f.session.getUndoManager().isClean(); if (clean) b.querySelector('.ide-dot')?.remove(); else if (!b.querySelector('.ide-dot')) b.append(h('i', { class: 'ide-dot' })); };
  /** Sends one file to the server. True when it is saved there. */
  async function send(f, version = f.version) {
    const undo = f.session.getUndoManager();
    const upTo = undo.startNewGroup(); // what is typed from here on is not in it
    try {
      const r = await call('/file', { method: 'PUT', body: { path: f.path, text: f.session.getValue(), version, crlf: f.crlf } });
      f.version = r.version;
      undo.markClean(upTo);
      changed(f);
      toast('Saved', { body: short(f.path), type: 'ok', timeout: 1800 });
      return true;
    } catch (err) {
      if (err.code !== 'changed') { says('Not saved')(err); return false; }
      if (!await confirmDialog({ title: 'Somebody changed this file meanwhile', body: `${err.message} Put your text in its place? What is on the server now is then gone.`, confirmText: 'Overwrite', danger: true })) return false;
      const now = await call(`/file?path=${encodeURIComponent(f.path)}`).catch(() => ({ version: '' }));
      return send(f, now.version || '');
    }
  }
  /** One save after the other: the next one needs the version that the last one made. */
  async function store(f = current) {
    if (!f || f.session.getUndoManager().isClean()) return;
    f.more = Boolean(f.saving);
    if (f.saving) return;
    f.saving = true;
    const ok = await send(f);
    f.saving = false;
    if (ok && f.more) store(f);
  }
  async function shut(p, sure = false) {
    const f = files.get(p);
    if (!f) return;
    if (!sure && !f.session.getUndoManager().isClean() && !await confirmDialog({ title: `Close ${base(p)} without saving?`, body: 'What you changed in it is lost.', confirmText: 'Close', danger: true })) return;
    files.delete(p);
    show(f === current ? [...files.values()].at(-1) : current);
  }

  // ------------------------------------------------------------------ terminals
  const shells = h('div', { class: 'ide-shells' });
  const shellTabs = h('div', { class: 'ide-shell-tabs', role: 'tablist', 'aria-label': 'Terminals' });
  let shown = null;
  function paintShells() {
    root.classList.toggle('with-shell', terminals.length > 0);
    fill(shellTabs, terminals.map((t) => h('div', { class: ['ide-tab', t === shown && 'on'] }, h('button', { type: 'button', role: 'tab', 'aria-selected': String(t === shown), onclick: () => showShell(t) }, `Terminal ${t.n}`), h('button', { class: 'ide-x', type: 'button', 'aria-label': `Close terminal ${t.n}`, onclick: () => t.end() }, icon('x')))),
      h('button', { class: 'btn btn-icon btn-sm btn-ghost', type: 'button', 'aria-label': 'New terminal', 'data-tip': 'New terminal', onclick: () => shell() }, icon('plus')));
    for (const t of terminals) t.el.hidden = t !== shown;
  }
  const showShell = (t) => { shown = t; paintShells(); t?.fit(); t?.term.focus(); };
  async function shell() {
    const { Terminal, FitAddon, io } = await load();
    if (!key || closed) return;
    const css = getComputedStyle(root);
    const color = (n) => css.getPropertyValue(n).trim();
    const term = new Terminal({ fontFamily: 'ui-monospace, "Cascadia Mono", Consolas, Menlo, monospace', fontSize: 13, cursorBlink: true, scrollback: 5000, theme: { background: color('--ide-shell'), foreground: color('--ide-shell-text'), cursor: color('--accent'), cursorAccent: color('--ide-shell'), selectionBackground: 'rgba(120,150,170,.35)' } });
    const fitter = new FitAddon();
    term.loadAddon(fitter);
    const el = h('div', { class: 'ide-shell' });
    shells.append(el);
    term.open(el);
    const t = { n: (terminals.at(-1)?.n || 0) + 1, el, term, fit: () => { try { fitter.fit(); } catch { /* not on screen */ } }, end };
    terminals.push(t);
    showShell(t);
    const socket = io('/ide', { transports: ['websocket'], reconnection: false, forceNew: true, auth: { key, cols: term.cols, rows: term.rows } });
    function end() { socket.close(); term.dispose(); el.remove(); const i = terminals.indexOf(t); if (i >= 0) terminals.splice(i, 1); if (shown === t) showShell(terminals.at(-1) || null); else paintShells(); if (!terminals.length) editor?.focus(); }
    socket.on('out', (text, done) => term.write(text, done));
    socket.on('failed', (text) => toast('The terminal did not start', { body: text, type: 'err', timeout: 9000 }));
    socket.on('connect_error', (err) => { if (err.message === 'ide_locked') lock(); else term.write(`\r\n${err.message === 'too_many_terminals' ? 'There are six terminals already.' : `The terminal did not connect: ${err.message}`}\r\n`); });
    socket.on('disconnect', (why) => { if (!terminals.includes(t)) return; if (why === 'io server disconnect') end(); else term.write('\r\n\x1b[2mThe connection is gone. Open a new terminal.\x1b[0m\r\n'); });
    term.onData((d) => socket.emit('in', d));
    term.onResize((s) => socket.emit('size', s));
  }

  // ------------------------------------------------------------------ restart
  async function restart() {
    const open = unsaved().length;
    if (!await confirmDialog({ title: 'Restart AWprox?', body: `${open ? `${open === 1 ? 'One file is' : `${open} files are`} not saved and will not count. ` : ''}Everybody is disconnected for a few seconds. First it tries whether what is saved now starts; if not, it goes on as it is. You need your passcode again afterwards.`, confirmText: 'Restart', danger: true })) return;
    again2.disabled = true;
    try {
      await call('/restart', { method: 'POST', body: {} });
      toast('AWprox restarts', { body: 'The page connects again by itself.', type: 'ok' });
      key = before = '';
      lock('AWprox was started again.', true);
    } catch (err) { says('AWprox was not restarted')(err); } finally { again2.disabled = false; }
  }

  // ------------------------------------------------------------------ the window
  const button = (ic, label, fn, more = {}) => h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: fn, ...more }, icon(ic), h('span', {}, label));
  const place = h('button', { class: 'ide-place truncate', type: 'button', translate: 'no', onclick: (e) => contextMenu([
    { label: 'The code of AWprox', icon: 'code', onClick: () => go(at.root) }, { label: 'One folder up', icon: 'arrow-up', onClick: () => go(joined(top, '..')) }, { label: 'The whole server', icon: 'server', onClick: () => go(at.sep === '/' ? '/' : `${top.slice(0, 2)}\\`) },
    { label: 'New file', icon: 'plus', onClick: () => make(top, false) }, { label: 'New folder', icon: 'folder', onClick: () => make(top, true) }, { label: 'Read again', icon: 'reload', onClick: () => Promise.all([...folders.keys()].map((d) => list(d).catch(() => folders.delete(d)))).then(paintTree) },
  ], { anchor: e.currentTarget }) });
  const save = button('check', 'Save', () => store(), { disabled: true });
  const again2 = button('power', 'Restart AWprox', restart);
  const root = h('div', { class: 'ide', onkeydown: (e) => {
    if (!key) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's') { e.preventDefault(); e.stopPropagation(); store(); }
    if (e.ctrlKey && e.key === '`') { e.preventDefault(); if (terminals.length) (shown?.el.contains(document.activeElement) ? editor.focus() : shown.term.focus()); else shell(); }
  } },
  h('div', { class: 'ide-in' },
    h('div', { class: 'ide-bar' }, save, button('terminal', 'Terminal', () => shell()), again2, h('span', { class: 'grow' }), button('lock', 'Lock', () => lock())),
    h('aside', { class: 'ide-side' }, place, h('form', { onsubmit: find }, search), tree, hits),
    h('main', { class: 'ide-main' }, tabs, empty, pane),
    h('section', { class: 'ide-bottom', 'aria-label': 'Terminals' }, shellTabs, shells)),
  gate);
  for (const e of ['keydown', 'pointerdown', 'wheel']) root.addEventListener(e, busy, { capture: true, passive: true });
  changed = (f) => { paintTabs(); mark(f); };
  body.append(root);

  async function enter() {
    const { ace } = await load();
    if (whose !== auth.user?.id) files.clear();
    whose = auth.user?.id || '';
    fill(gate);
    if (!editor) {
      editor = ace.edit(pane, { showPrintMargin: false, fontSize: 13, fontFamily: 'ui-monospace, "Cascadia Mono", Consolas, Menlo, monospace', enableBasicAutocompletion: true, enableLiveAutocompletion: true, scrollPastEnd: 0.3 });
      editor.commands.addCommand({ name: 'save', bindKey: { win: 'Ctrl-S', mac: 'Command-S' }, exec: () => store() });
      theme();
    }
    root.classList.add('open');
    used();
    show(current && files.has(current.path) ? current : [...files.values()].at(-1)); // before the server is asked for anything: what somebody types at once has to go into the file
    paintShells();
    shown?.fit();
    if (!top) await go(at.root);
    for (const p of (back.files || []).splice(0)) await openFile(p);
    if (files.has(back.file)) show(files.get(back.file));
    back.file = '';
  }
  const theme = () => editor?.setTheme(`ace/theme/${document.documentElement.dataset.theme === 'light' ? 'github_light_default' : 'one_dark'}`);
  const looks = new MutationObserver(theme);
  looks.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const resized = new ResizeObserver(() => { editor?.resize(); shown?.fit(); });
  resized.observe(root);
  let who = auth.user?.id;
  /** Somebody else at this page, or nobody: it closes, and another person never sees what the last one had open. */
  const left = auth.on('change', () => {
    if (auth.offline || auth.user?.id === who) return; // a server that does not answer says nothing about who is signed in
    who = auth.user?.id;
    if (who && who !== whose) files.clear();
    lock('You signed out, or somebody else signed in.', true);
  });
  paintGate();

  return {
    getState: () => ({ files: [...files.keys()], file: current?.path }),
    onFocus() { if (!key) gate.querySelector('input')?.focus(); else if (shown?.el.contains(document.activeElement)) shown.term.focus(); else if (current) editor.focus(); },
    destroy() {
      closed = true;
      changed = () => {};
      lock('', true);
      left();
      looks.disconnect();
      resized.disconnect();
      if (editor) { editor.setSession(window.ace.createEditSession('')); editor.destroy(); } // destroying it would end the session it shows, and with it what is not saved
      const open = unsaved().length;
      for (const [p, f] of files) if (f.session.getUndoManager().isClean()) files.delete(p);
      if (open) toast(open === 1 ? 'One file is not saved' : `${open} files are not saved`, { body: 'They are kept while this page is open. The IDE shows them again.', type: 'warn', timeout: 8000 });
    },
  };
}
