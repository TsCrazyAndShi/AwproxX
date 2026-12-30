/* Notes: Markdown notes stored as real files in the Notes folder, so they also show up in Files. */
import { h, mount as mountEl, debounce, timeAgo } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { toast, confirmDialog } from '../../core/ui.js';
import { downloadBlob } from '../../core/dom.js';
import { renderMarkdown } from '../../core/markdown.js';
import { vfs } from '../vfs.js';

const titleOf = (text) => (text.split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '').trim() || 'Untitled note').slice(0, 60);

export function mount(body, ctx) {
  let folder = null;
  let notes = [];
  let current = null; // { id, text }
  let query = '';
  let preview = false;
  let status = '';
  let loaded = false;
  const texts = new Map(); // note id -> { at, text } so search can look inside notes, not only at titles

  const list = h('div', { class: 'notes-list' });
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search notes', 'aria-label': 'Search notes', oninput: (e) => { query = e.target.value.toLowerCase(); paintList(); } });
  const area = h('textarea', { class: 'notes-area', spellcheck: true, placeholder: 'Start writing. Markdown works: # heading, **bold**, - list, `code`.', 'aria-label': 'Note text' });
  const view = h('div', { class: 'notes-view', hidden: true });
  const stat = h('span', { class: 'dim' });
  const bar = h('div', { class: 'notes-toolbar' });
  // data-show: in a narrow window either the list or a note is there.
  const inner = h('div', { class: 'notes-in', 'data-show': 'list' }, h('aside', { class: 'notes-side' }, h('div', { class: 'row', style: { padding: '0.7rem' } }, search, h('button', { class: 'btn btn-icon btn-primary', type: 'button', 'aria-label': 'New note', 'data-tip': 'New note', onclick: () => create() }, icon('plus'))), list),
    h('section', { class: 'notes-main' }, bar, h('div', { class: 'notes-editor' }, area, view), h('div', { class: 'notes-foot' }, stat)));
  body.append(h('div', { class: 'notes' }, inner));

  async function load() {
    await vfs.init();
    folder = vfs.dir('Notes');
    refresh();
    loaded = true;
    const last = vfs.get(ctx.args?.restored?.fileId);
    if (ctx.args?.fileId) openNode(vfs.get(ctx.args.fileId));
    else if (ctx.args?.create) await create();
    else if (last || notes[0]) openNode(last || notes[0], { turn: false });
    else paintEditor();
  }

  function refresh() {
    notes = vfs.list(folder.id).filter((n) => n.type === 'file' && /\.(md|txt)$/i.test(n.name)).sort((x, y) => Number(Boolean(y.pinned)) - Number(Boolean(x.pinned)) || y.modified - x.modified); // pinned notes stay on top
    paintList();
    const stale = notes.filter((n) => texts.get(n.id)?.at !== n.modified && (n.size || 0) <= 65536);
    Promise.all(stale.map(async (n) => texts.set(n.id, { at: n.modified, text: (await vfs.readText(n.id).catch(() => '')).toLowerCase() }))).then(() => { if (query) paintList(); });
  }

  function paintList() {
    const shown = notes.filter((n) => !query || n.name.toLowerCase().includes(query) || (texts.get(n.id)?.text || '').includes(query));
    mountEl(list, shown.length ? shown.map((n) => h('button', { class: `notes-item ${current?.id === n.id ? 'on' : ''}`, type: 'button', onclick: () => openNode(n) }, h('div', { class: 'notes-item-title truncate' }, n.pinned ? icon('pin') : null, n.name.replace(/\.(md|txt)$/i, '')), h('div', { class: 'dim notes-item-sub' }, timeAgo(n.modified)))) : h('div', { class: 'dim', style: { padding: '1rem' } }, loaded ? (query ? 'No notes match.' : 'No notes yet. Press + to write one.') : 'Loading...'));
  }

  function paintBar() {
    const wrap = (before, after = before, placeholder = 'text') => () => {
      const s = area.selectionStart; const e = area.selectionEnd;
      const sel = area.value.slice(s, e) || placeholder;
      area.setRangeText(`${before}${sel}${after}`, s, e, 'select');
      area.focus(); area.dispatchEvent(new Event('input'));
    };
    const linePrefix = (p) => () => {
      const s = area.selectionStart;
      const start = area.value.lastIndexOf('\n', s - 1) + 1;
      area.setRangeText(p, start, start, 'end');
      area.focus(); area.dispatchEvent(new Event('input'));
    };
    const btn = (label, name, fn) => h('button', { class: 'btn btn-icon btn-sm btn-ghost', type: 'button', 'aria-label': label, 'data-tip': label, disabled: !current, onclick: fn }, icon(name));
    mountEl(bar, h('button', { class: 'btn btn-sm btn-ghost notes-back', type: 'button', onclick: () => { inner.dataset.show = 'list'; } }, icon('chevron-left'), 'Notes'),
      btn('Bold', 'bold', wrap('**')), btn('Italic', 'italic', wrap('*')), btn('Heading', 'hash', linePrefix('# ')), btn('List', 'list', linePrefix('- ')), btn('Code', 'terminal', wrap('`')),
      h('span', { class: 'grow' }),
      h('div', { class: 'segmented' }, h('button', { type: 'button', 'aria-pressed': String(!preview), onclick: () => { preview = false; paintEditor(); } }, 'Write'), h('button', { type: 'button', 'aria-pressed': String(preview), onclick: () => { preview = true; paintEditor(); } }, 'Preview')),
      btn(vfs.get(current?.id)?.pinned ? 'Unpin note' : 'Pin note', 'pin', async () => { if (current) { await vfs.setMeta(current.id, { pinned: !vfs.get(current.id)?.pinned }).catch((err) => toast('Could not save the pin', { body: err.message, type: 'err' })); paintBar(); } }),
      btn('Duplicate note', 'copy', () => current && add(`${titleOf(area.value)} copy.md`, area.value)),
      btn('Export as .md', 'download', () => current && downloadBlob(new Blob([area.value], { type: 'text/markdown' }), `${titleOf(area.value)}.md`)),
      btn('Delete note', 'trash', async () => { if (current && await confirmDialog({ title: 'Delete this note?', body: titleOf(area.value), confirmText: 'Delete', danger: true })) { await vfs.remove(current.id); current = null; inner.dataset.show = 'list'; refresh(); if (notes[0]) openNode(notes[0], { turn: false }); else paintEditor(); } }));
  }

  function paintEditor() {
    paintBar();
    area.disabled = !current;
    area.hidden = preview;
    view.hidden = !preview;
    if (preview) mountEl(view, renderMarkdown(area.value));
    const words = area.value.trim() ? area.value.trim().split(/\s+/).length : 0;
    stat.textContent = current ? `${words} word${words === 1 ? '' : 's'} · ${area.value.length} characters${status ? ` · ${status}` : ''}` : 'Select or create a note';
    paintList();
  }

  async function openNode(n, { turn = true } = {}) {
    if (!n) return paintEditor();
    await save(true);
    if (turn) inner.dataset.show = 'note';
    current = { id: n.id };
    area.value = await vfs.readText(n.id);
    status = 'Saved';
    paintEditor();
    ctx.setTitle(`Notes - ${titleOf(area.value)}`);
    if (!preview) area.focus();
  }

  /** Shows what another tab or device has written into the open note. What was typed here and is not saved yet stays. */
  async function follow() {
    if (!current || status !== 'Saved') return;
    const { id } = current;
    const text = (await vfs.readText(id).catch(() => area.value)).replace(/\r\n?/g, '\n'); // as a text field has it; deleted elsewhere: it stays open
    if (current?.id !== id || status !== 'Saved' || text === area.value) return;
    const { selectionStart: caret, scrollTop } = area;
    const atEnd = caret === area.value.length;
    area.value = text; // puts the caret at the end
    if (!atEnd) area.setSelectionRange(caret, caret);
    area.scrollTop = scrollTop;
    paintEditor();
    ctx.setTitle(`Notes - ${titleOf(text)}`);
  }

  /** Saves a new note and opens it. When it cannot be saved, that is said and what is open stays open. */
  async function add(name, text) {
    try {
      const node = await vfs.writeFile(folder.id, name, text, 'text/markdown');
      refresh();
      await openNode(node);
      return true;
    } catch (err) {
      toast('Could not create the note', { body: err.message, type: 'err' });
      paintEditor();
      return false;
    }
  }

  async function create() {
    await vfs.init();
    if (await add('Untitled note.md', '# Untitled note\n\n')) area.setSelectionRange(2, 15);
  }

  async function save(flush = false) {
    if (!current || status === 'Saved') return;
    const { id } = current;
    const text = area.value;
    try {
      const node = vfs.get(id) || await vfs.writeFile(folder.id, 'Untitled note.md', text, 'text/markdown', { id }); // deleted in another tab or on another device: the later edit counts, as in the account sync
      const note = /\.md$/i.test(node.name); // called after its first line. Any other text file keeps its name and its kind
      await vfs.update(id, text, note ? 'text/markdown' : '');
      const want = note ? `${titleOf(text).replace(/[\\/:*?"<>|]/g, '_')}.md` : node.name;
      if (want.toLowerCase() !== node.name.toLowerCase() && !vfs.byName(folder.id, want)) await vfs.rename(id, want);
      if (area.value === text) status = 'Saved'; // or you have typed on meanwhile, and the next save is on its way
      refresh();
      ctx.setTitle(`Notes - ${titleOf(text)}`);
    } catch (err) {
      status = 'Could not save';
      toast('Could not save the note', { body: err.message, type: 'err' });
    }
    if (flush) paintEditor(); else stat.textContent = stat.textContent.replace(/ · (Saving\.\.\.|Could not save)$/, '') + (status ? ` · ${status}` : '');
  }

  const saveSoon = debounce(() => save(), 700);
  area.addEventListener('input', () => { status = 'Saving...'; paintEditor(); saveSoon(); });
  area.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); saveSoon.flush(); } if (e.key === 'Tab') { e.preventDefault(); area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end'); area.dispatchEvent(new Event('input')); } });
  const leave = () => saveSoon.flush(); // at once: you may go on with this note in another tab
  window.addEventListener('blur', leave);
  const off = vfs.on('change', () => { if (folder) { refresh(); follow(); } });
  load().catch((err) => mountEl(body, h('div', { class: 'notice err', style: { margin: '1rem' } }, icon('alert'), h('div', {}, `Notes could not start: ${err.message}`))));
  return {
    destroy() { off(); window.removeEventListener('blur', leave); saveSoon.cancel(); save(); },
    onLaunchArgs(args) { if (args.fileId) openNode(vfs.get(args.fileId)); else if (args.create) create(); },
    getState: () => ({ fileId: current?.id }),
  };
}
