/* Files: the on-device file system in a window. Browse, search, create, upload, cut, copy and paste, move by dragging, preview. */
import { h, mount as mountEl, formatBytes, downloadBlob, timeAgo, debounce } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { local, storageStatus } from '../../core/storage.js';
import { toast, confirmDialog, promptDialog, contextMenu } from '../../core/ui.js';
import { locale } from '../../core/theme.js';
import { vfs, ROOT, shownName } from '../vfs.js';
import { clip } from '../clip.js';

const NODES = 'text/x-awx-nodes'; // dragged files; the desktop takes them too (desktop-icons.js)
const PLACES = [['Desktop', 'monitor'], ['Documents', 'file-text'], ['Pictures', 'image'], ['Music', 'music'], ['Videos', 'video'], ['Downloads', 'download'], ['Notes', 'note']];
const COLUMNS = [['name', 'Name'], ['modified', 'Modified'], ['size', 'Size'], ['kind', 'Type']];
const ours = (n) => (n.system || n.id === ROOT ? 'yes' : null); // for `translate`: the system's own folders
const ORDER = { name: (a, b) => shownName(a).localeCompare(shownName(b), undefined, { numeric: true }), modified: (a, b) => b.modified - a.modified, size: (a, b) => (b.size || 0) - (a.size || 0), kind: (a, b) => kindOf(a).localeCompare(kindOf(b)) };

const folderPic = (size) => h('img', { class: 'fm-pic', src: '/img/apps/files.webp', alt: '', width: size, height: size, draggable: 'false' });
export const iconFor = (n) => (n.type === 'dir' ? 'folder' : /^image\//.test(n.mime) ? 'image' : /^audio\//.test(n.mime) ? 'music' : /^video\//.test(n.mime) ? 'video' : /pdf/.test(n.mime) ? 'pdf' : isText(n) ? 'file-text' : 'file');
/** Folder, PNG picture, CSV file, Text ... */
function kindOf(n) {
  if (n.type === 'dir') return 'Folder';
  const end = /\.(\w{1,5})$/.exec(n.name)?.[1].toUpperCase() || n.mime?.split('/')[1]?.split(';')[0].toUpperCase() || '';
  const kind = { image: 'picture', audio: 'sound', video: 'video' }[n.mime?.split('/')[0]];
  return kind ? `${end} ${kind}` : { TXT: 'Text', MD: 'Note', PLAIN: 'Text' }[end] || `${end} file`.trim();
}
const isText = (n) => /^text\/|json|markdown/.test(n.mime) || /\.(md|txt)$/i.test(n.name);
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const wrong = (title) => (err) => toast(title, { body: err.message, type: 'err' });

/** Opens a file with the right app. Shared with the desktop, Start and the Terminal. */
export async function openFile(os, node) {
  if (!node) return;
  if (node.type === 'dir') { os.desktop.launch('files', { folder: node.id }); return; }
  if (isText(node)) { os.desktop.launch('notes', { fileId: node.id }); return; }
  if (/^(image|audio|video)\/|pdf/.test(node.mime)) { os.desktop.launch('viewer', { fileId: node.id }, { fresh: true }); return; }
  downloadBlob(await vfs.readBlob(node.id), node.name);
  toast(`${node.name} was downloaded`, { body: 'This file type has no built-in viewer.', type: 'info' });
}

export function mount(body, ctx) {
  const os = ctx.os;
  const ui = { view: 'list', sort: 'name', down: false, details: false, ...local.get('os.files', {}) };
  const keepUi = () => local.set('os.files', ui);
  let cwd = ROOT;
  const back = [];
  const fwd = [];
  let selected = new Set();
  let at = ''; // the item the keyboard is on
  let from = ''; // where a Shift selection begins
  let find = '';
  let loaded = false;
  let tapped = 0; // when a tap last opened something
  let quota = 0;

  const side = h('nav', { class: 'fm-side', 'aria-label': 'Places' });
  const crumbs = h('div', { class: 'fm-crumbs' });
  const content = h('div', { class: 'fm-content', tabindex: 0, role: 'listbox', 'aria-multiselectable': 'true', 'aria-label': 'Files' });
  const status = h('div', { class: 'fm-status' });
  const details = h('aside', { class: 'fm-details', 'aria-label': 'Details' });
  const fileInput = h('input', { type: 'file', multiple: true, hidden: true });
  const btn = (name, label, fn, extra = {}) => h('button', { class: 'btn btn-icon btn-sm btn-ghost', type: 'button', 'aria-label': label, 'data-tip': label, 'data-tip-pos': 'bottom', onclick: fn, ...extra }, icon(name));
  const backBtn = btn('arrow-left', 'Back', () => go(back.pop(), { push: false, toFwd: true }));
  const fwdBtn = btn('arrow-right', 'Forward', () => go(fwd.pop(), { push: false, toBack: true }));
  const upBtn = btn('arrow-up', 'Up one folder', () => up());
  const search = h('input', { class: 'input fm-filter', type: 'search', placeholder: 'Search here', 'aria-label': 'Search in this folder', oninput: debounce(() => { find = search.value.trim().toLowerCase(); paint(); }, 100) });
  const cut = btn('scissors', 'Cut', () => clip.cut(ids()));
  const copy = btn('copy', 'Copy', () => clip.copy(ids()));
  const paste = btn('clipboard', 'Paste', () => doPaste());
  const ren = btn('edit', 'Rename', () => rename(nodes()[0]));
  const del = btn('trash', 'Delete', () => remove(nodes()));
  const viewBtn = btn('grid', 'Large icons', () => { ui.view = ui.view === 'list' ? 'grid' : 'list'; keepUi(); paint(); });
  const infoBtn = btn('sidebar', 'Details', () => { ui.details = !ui.details; keepUi(); paint(); });
  const bar = h('div', { class: 'fm-bar2', role: 'toolbar', 'aria-label': 'What to do' },
    h('button', { class: 'btn btn-sm btn-ghost fm-new', type: 'button', 'aria-haspopup': 'menu', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); contextMenu([{ label: 'Folder', icon: 'folder', onClick: newFolder }, { label: 'Text file', icon: 'file-text', onClick: newText }, { label: 'Note', icon: 'note', onClick: () => os.desktop.launch('notes', { create: true }) }], { x: r.left, y: r.bottom + 4 }); } }, icon('plus'), 'New', icon('chevron-down')),
    btn('folder-plus', 'New folder', newFolder), btn('upload', 'Upload files', () => fileInput.click()), h('i'), cut, copy, paste, ren, del, h('span', { class: 'grow' }), viewBtn, infoBtn);
  const root = h('div', { class: 'fm' }, h('div', { class: 'fm-in' }, side, h('section', { class: 'fm-main' }, h('div', { class: 'fm-toolbar' }, backBtn, fwdBtn, upBtn, crumbs, search), bar, content, status), details), fileInput);
  body.append(root);

  const ids = () => [...selected].filter((id) => vfs.get(id));
  const nodes = () => ids().map((id) => vfs.get(id));

  async function load() {
    await vfs.init();
    loaded = true;
    const want = ctx.args?.folder || ctx.args?.restored?.folder;
    if (vfs.get(want)?.type === 'dir') cwd = want;
    paint();
    quota = (await storageStatus()).estimate?.quota || 0;
    paintSide();
  }

  function go(id, { push = true, toFwd = false, toBack = false } = {}) {
    if (!id || vfs.get(id)?.type !== 'dir') return;
    if (push && id !== cwd) { back.push(cwd); fwd.length = 0; }
    if (toFwd) fwd.push(cwd);
    if (toBack) back.push(cwd);
    cwd = id;
    selected = new Set();
    at = from = '';
    find = search.value = '';
    paint();
    content.scrollTop = 0;
  }
  function up() { const was = cwd; const n = vfs.get(cwd); if (!n?.parent) return; go(n.parent); selected = new Set([was]); at = from = was; paint(); }
  const open = (n) => (n.type === 'dir' ? go(n.id) : openFile(os, n).catch(wrong(`${n.name} could not open`)));

  /** What shows: this folder, or while searching everything below it that fits. */
  function items() {
    let list;
    if (find) {
      list = [];
      const walk = (id) => { for (const n of vfs.list(id)) { if ([n.name, shownName(n)].some((s) => s.toLowerCase().includes(find))) list.push(n); if (n.type === 'dir') walk(n.id); } };
      walk(cwd);
    } else list = vfs.list(cwd);
    return [...list].sort((a, b) => (a.type === b.type ? ORDER[ui.sort](a, b) * (ui.down ? -1 : 1) : a.type === 'dir' ? -1 : 1));
  }

  // ------------------------------------------------------------------ painting
  function paintSide() {
    const place = (id, name, ic) => { const el = h('button', { class: `fm-place ${cwd === id ? 'on' : ''}`, type: 'button', 'aria-current': cwd === id ? 'page' : null, onclick: () => go(id) }, icon(ic), h('span', { class: 'truncate' }, name)); dropTarget(el, id); return el; };
    const { files, bytes } = vfs.stats();
    mountEl(side, h('div', { class: 'fm-side-label' }, 'Places'), place(ROOT, 'This device', 'drive'), PLACES.map(([name, ic]) => { const d = vfs.dir(name); return d && place(d.id, name, ic); }),
      h('div', { class: 'fm-quota' }, h('div', { class: 'dim' }, count(files, 'file')), h('div', { class: 'fm-bar' }, h('span', { style: { width: `${quota ? Math.max(bytes ? 1 : 0, Math.min(100, (bytes / quota) * 100)) : 0}%` } })), h('div', { class: 'dim' }, `${formatBytes(bytes)} used${quota ? ` of ${formatBytes(quota)}` : ''}`),
        vfs.persistent ? null : h('div', { class: 'notice warn', style: { marginTop: '0.5rem' } }, icon('alert'), h('div', {}, 'Browser storage is full or blocked, so files vanish when you close this tab.'))));
  }

  function dropTarget(el, folderId) {
    el.addEventListener('dragover', (e) => { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = e.dataTransfer.types.includes('Files') ? 'copy' : 'move'; el.classList.add('drop'); });
    el.addEventListener('dragleave', () => el.classList.remove('drop'));
    el.addEventListener('drop', (e) => {
      e.preventDefault(); e.stopPropagation(); el.classList.remove('drop');
      if (e.dataTransfer.files?.length) { upload(e.dataTransfer.files, folderId); return; }
      moveTo((e.dataTransfer.getData(NODES) || '').split(',').filter(Boolean), folderId);
    });
  }
  async function moveTo(list, folderId) {
    try { for (const id of list) if (id !== folderId && vfs.get(id) && vfs.get(id).parent !== folderId) await vfs.move(id, folderId); } catch (err) { wrong('Could not move')(err); }
  }

  function paintCrumbs() {
    mountEl(crumbs, vfs.path(cwd).flatMap((n, i) => [i ? icon('chevron-right') : null, h('button', { class: 'fm-crumb', type: 'button', translate: ours(n), onclick: () => go(n.id) }, n.name)]));
    crumbs.scrollLeft = crumbs.scrollWidth;
    backBtn.disabled = !back.length;
    fwdBtn.disabled = !fwd.length;
    upBtn.disabled = !vfs.get(cwd)?.parent;
    ctx.setTitle(`Files - ${shownName(vfs.get(cwd) || {}) || ''}`);
  }

  /** Everything that goes by what is selected. */
  function paintPicked() {
    const list = nodes();
    const own = list.length && !list.some((n) => n.system);
    for (const el of content.querySelectorAll('[data-id]')) { const on = selected.has(el.dataset.id); el.classList.toggle('sel', on); el.setAttribute('aria-selected', String(on)); el.classList.toggle('at', el.dataset.id === at); }
    const now = content.querySelector('.at');
    content.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
    if (now) { now.id = `fm-at-${ctx.id}`; content.setAttribute('aria-activedescendant', now.id); } else content.removeAttribute('aria-activedescendant');
    cut.disabled = del.disabled = !own;
    copy.disabled = !list.length;
    ren.disabled = list.length !== 1 || !own;
    paste.disabled = !clip.full;
    const all = content.querySelectorAll('[data-id]').length;
    const bytes = list.reduce((a, n) => a + (n.size || 0), 0);
    const here = `${count(all, 'item')}${find ? ' found' : ''}`;
    const picked = `${list.length} selected${bytes ? `, ${formatBytes(bytes)}` : ''}`;
    status.textContent = list.length ? `${here} · ${picked}` : here;
    paintDetails(list);
  }

  let shown = ''; // whose preview is in the details
  function paintDetails(list) {
    root.classList.toggle('with-details', ui.details);
    infoBtn.setAttribute('aria-pressed', String(ui.details));
    if (!ui.details) { shown = ''; details.replaceChildren(); return; }
    const n = list.length === 1 ? list[0] : list.length ? null : vfs.get(cwd);
    const key = n ? `${n.id} ${n.modified}` : list.map((x) => x.id).join();
    if (key === shown) return;
    shown = key;
    if (!n) { mountEl(details, h('div', { class: 'fm-pre' }, icon('copy')), h('strong', {}, `${list.length} items`), h('dl', {}, h('dt', {}, 'Size'), h('dd', {}, formatBytes(list.reduce((a, x) => a + (x.size || 0), 0))))); return; }
    const date = (ms) => new Date(ms).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });
    const box = h('div', { class: 'fm-pre' }, n.type === 'dir' ? folderPic(72) : icon(iconFor(n)));
    const inside = n.type === 'dir' ? vfs.list(n.id) : [];
    mountEl(details, box, h('strong', { translate: ours(n) }, n.name), h('dl', {}, [['Type', kindOf(n)], n.type === 'dir' ? ['Contains', count(inside.length, 'item')] : ['Size', formatBytes(n.size)], ['Changed', date(n.modified)], ['Created', date(n.created)], n.parent ? ['Where', vfs.path(n.parent).map(shownName).join(' / ')] : null].filter(Boolean).map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
      n.type === 'file' ? h('div', { class: 'row', style: { flexWrap: 'wrap' } }, h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => open(n) }, 'Open'), h('button', { class: 'btn btn-sm', type: 'button', onclick: () => download([n]) }, icon('download'), 'Download')) : null);
    preview(n, box, key);
  }
  async function preview(n, box, key) {
    if (n.type === 'dir' || n.size > 12 * 1048576) return;
    const image = /^image\//.test(n.mime);
    if (!image && !isText(n)) return;
    const blob = await vfs.readBlob(n.id).catch(() => null);
    if (!blob || shown !== key) return;
    if (!image) { mountEl(box, h('pre', {}, (await blob.slice(0, 1500).text()) || 'Empty')); return; }
    const url = URL.createObjectURL(blob);
    mountEl(box, h('img', { src: url, alt: '', onload: () => URL.revokeObjectURL(url), onerror: () => URL.revokeObjectURL(url) }));
  }

  function paint() {
    if (!loaded) return;
    if (!vfs.get(cwd)) { cwd = ROOT; selected = new Set(); } // removed in another window
    paintSide();
    paintCrumbs();
    const list = items();
    const wide = ui.view === 'list';
    viewBtn.replaceChildren(icon(wide ? 'grid' : 'list'));
    viewBtn.setAttribute('aria-label', wide ? 'Large icons' : 'List');
    viewBtn.dataset.tip = wide ? 'Large icons' : 'List';
    content.className = `fm-content ${ui.view}`;
    if (!list.length) mountEl(content, h('div', { class: 'pb-empty' }, icon(find ? 'search' : 'folder'), h('p', {}, find ? `Nothing here is called "${find}".` : 'This folder is empty.'), find ? null : h('p', { class: 'hint' }, 'Drop files here, or press Upload.')));
    else {
      const head = wide ? h('div', { class: 'fm-head' }, h('span'), COLUMNS.map(([id, label], i) => h('button', { class: i ? 'fm-col' : '', type: 'button', 'aria-label': `Sort by ${label.toLowerCase()}`, 'aria-pressed': String(ui.sort === id), onclick: () => { ui.down = ui.sort === id ? !ui.down : false; ui.sort = id; keepUi(); paint(); } }, label, ui.sort === id ? icon(ui.down ? 'chevron-up' : 'chevron-down') : null))) : null;
      mountEl(content, head, list.map((n) => item(n, list, wide)));
    }
    paintPicked();
  }

  function item(n, list, wide) {
    const where = find && n.parent !== cwd ? vfs.path(n.parent).slice(1).map(shownName).join(' / ') : '';
    const el = wide
      ? h('div', { class: 'fm-row' }, h('span', { class: 'fm-ico' }, n.type === 'dir' ? folderPic(20) : icon(iconFor(n))), h('span', { class: 'fm-two' }, h('span', { class: 'fm-name truncate', translate: n.system ? 'yes' : null }, n.name), where ? h('span', { class: 'fm-where truncate' }, where) : null), h('span', { class: 'fm-col' }, timeAgo(n.modified)), h('span', { class: 'fm-col' }, n.type === 'dir' ? count(vfs.list(n.id).length, 'item') : formatBytes(n.size)), h('span', { class: 'fm-col' }, kindOf(n)))
      : h('div', { class: 'fm-tile', title: n.name }, h('span', { class: 'fm-thumb' }, thumb(n)), h('span', { class: 'fm-name', translate: n.system ? 'yes' : null }, n.name));
    el.dataset.id = n.id;
    el.draggable = true;
    el.setAttribute('role', 'option');
    el.classList.toggle('cut', clip.isCut(n.id));
    const again = () => Date.now() - tapped < 700; // the second tap of two would open what has come under the finger
    el.addEventListener('click', (e) => { select(n, e, list); if ((e.pointerType === 'touch' || matchMedia('(hover: none)').matches) && !again()) { tapped = Date.now(); open(n); } });
    el.addEventListener('dblclick', () => { if (!again()) open(n); });
    el.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); if (!selected.has(n.id)) select(n, {}, list); menu(e.clientX, e.clientY); });
    el.addEventListener('dragstart', (e) => { if (!selected.has(n.id)) select(n, {}, list); e.dataTransfer.setData(NODES, ids().join(',')); e.dataTransfer.effectAllowed = 'move'; });
    if (n.type === 'dir') dropTarget(el, n.id);
    return el;
  }

  function thumb(n) {
    if (/^image\//.test(n.mime) && n.size < 6 * 1048576) {
      const img = h('img', { alt: '', loading: 'lazy', draggable: 'false' });
      vfs.readBlob(n.id).then((b) => { img.src = URL.createObjectURL(b); img.onload = img.onerror = () => URL.revokeObjectURL(img.src); }).catch(() => {});
      return img;
    }
    return n.type === 'dir' ? folderPic(56) : icon(iconFor(n));
  }

  function select(n, e, list) {
    if (e.shiftKey && from) {
      const [a, b] = [list.findIndex((x) => x.id === from), list.findIndex((x) => x.id === n.id)];
      if (a >= 0) selected = new Set(list.slice(Math.min(a, b), Math.max(a, b) + 1).map((x) => x.id));
    } else if (e.ctrlKey || e.metaKey) { if (!selected.delete(n.id)) selected.add(n.id); from = n.id; } else { selected = new Set([n.id]); from = n.id; }
    at = n.id;
    paintPicked();
  }

  // ------------------------------------------------------------------ doing
  function menu(x, y) {
    const list = nodes();
    const one = list.length === 1 ? list[0] : null;
    const own = !list.some((n) => n.system);
    contextMenu([
      one ? { label: 'Open', icon: 'external', hint: 'Enter', onClick: () => open(one) } : null,
      one?.type === 'dir' ? { label: 'Open in a new window', icon: 'plus', onClick: () => os.desktop.launch('files', { folder: one.id }, { fresh: true }) } : null,
      list.some((n) => n.type === 'file') ? { label: 'Download', icon: 'download', onClick: () => download(list) } : null,
      one && /^image\//.test(one.mime || '') ? { label: 'Use as wallpaper', icon: 'wallpaper', onClick: () => wallpaper(one) } : null,
      { separator: true },
      own ? { label: 'Cut', icon: 'scissors', hint: 'Ctrl+X', onClick: () => clip.cut(ids()) } : null,
      { label: 'Copy', icon: 'copy', hint: 'Ctrl+C', onClick: () => clip.copy(ids()) },
      one && own ? { label: 'Rename', icon: 'edit', hint: 'F2', onClick: () => rename(one) } : null,
      { label: 'Details', icon: 'info', onClick: () => { ui.details = true; keepUi(); paintPicked(); } },
      own ? { separator: true } : null,
      own ? { label: `Delete${list.length > 1 ? ` ${list.length} items` : ''}`, icon: 'trash', hint: 'Del', danger: true, onClick: () => remove(list) } : null,
    ].filter(Boolean), { x, y });
  }

  async function download(list) { for (const n of list) if (n.type === 'file') downloadBlob(await vfs.readBlob(n.id), n.name); }
  async function wallpaper(n) {
    try {
      const [{ saveCustomWallpaper }, { prefs }] = await Promise.all([import('../wallpapers.js'), import('../../core/prefs.js')]);
      await saveCustomWallpaper(await vfs.readBlob(n.id));
      prefs.set('wallpaper.id', 'ribbons', { silent: true }); // so that choosing "custom" again counts as a change
      prefs.set('wallpaper.id', 'custom');
    } catch (err) { wrong('Could not use that image')(err); }
  }
  async function newFolder() {
    const name = await promptDialog({ title: 'New folder', value: 'New folder', okText: 'Create', validate: (v) => (v.trim() ? null : 'Enter a name') });
    if (name) await pick(vfs.mkdir(cwd, name)).catch(wrong('Could not create the folder'));
  }
  async function newText() {
    const name = await promptDialog({ title: 'New text file', value: 'New file.txt', okText: 'Create', validate: (v) => (v.trim() ? null : 'Enter a name') });
    if (name) await pick(vfs.writeFile(cwd, /\.\w+$/.test(name.trim()) ? name : `${name.trim()}.txt`, '')).catch(wrong('Could not create the file'));
  }
  /** Selects what was just made. */
  async function pick(work) { const n = await work; selected = new Set([n.id]); at = from = n.id; paint(); content.querySelector('.at')?.scrollIntoView({ block: 'nearest' }); }
  async function rename(n) {
    if (!n || n.system) return;
    const name = await promptDialog({ title: 'Rename', value: n.name, okText: 'Rename', validate: (v) => (v.trim() ? null : 'Enter a name') });
    if (name && name !== n.name) await vfs.rename(n.id, name).catch(wrong('Could not rename'));
  }
  async function remove(list) {
    if (!list.length) return;
    if (!(await confirmDialog({ title: `Delete ${list.length === 1 ? `"${list[0].name}"` : `${list.length} items`}?`, body: list.some((n) => n.type === 'dir') ? 'Folders are deleted with everything in them. This cannot be undone.' : 'This cannot be undone.', confirmText: 'Delete', danger: true }))) return;
    for (const n of list) await vfs.remove(n.id).catch(wrong('Could not delete'));
    selected = new Set();
    paint();
  }
  async function doPaste() { await clip.paste(cwd).catch(wrong('Could not paste')); }

  async function upload(files, into = cwd) {
    let n = 0;
    for (const f of [...files]) { // a copy: the picker empties its own list while the first is saved
      if (f.size > 150 * 1048576) { toast(`${f.name} is too large`, { body: 'The limit is 150 MB per file.', type: 'warn' }); continue; }
      try { await vfs.writeFile(into, f.name, f, f.type); n++; } catch (e) { toast(`Could not save ${f.name}`, { body: e.message, type: 'err' }); }
    }
    if (n) toast(`${count(n, 'file')} added`, { type: 'ok', timeout: 2000 });
  }

  // ------------------------------------------------------------------ keyboard and mouse
  let typed = ''; const forget = debounce(() => { typed = ''; }, 700);
  function step(e) {
    const all = [...content.querySelectorAll('[data-id]')];
    if (!all.length) return;
    const i = all.findIndex((el) => el.dataset.id === at);
    const row = ui.view === 'grid' ? all.filter((el) => el.offsetTop === all[0].offsetTop).length : 1;
    const to = { ArrowDown: i + row, ArrowUp: i - row, ArrowRight: ui.view === 'grid' ? i + 1 : i, ArrowLeft: ui.view === 'grid' ? i - 1 : i, Home: 0, End: all.length - 1 }[e.key];
    const next = i < 0 ? all[0] : all[Math.max(0, Math.min(all.length - 1, to))];
    e.preventDefault();
    select(vfs.get(next.dataset.id), { shiftKey: e.shiftKey }, items());
    next.scrollIntoView({ block: 'nearest' });
  }

  fileInput.addEventListener('change', () => { if (fileInput.files?.length) upload(fileInput.files); fileInput.value = ''; });
  content.addEventListener('dragover', (e) => { e.preventDefault(); });
  content.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); if (e.dataTransfer.files?.length) upload(e.dataTransfer.files); else if (!find) /* search results are not a place */ moveTo((e.dataTransfer.getData(NODES) || '').split(',').filter(Boolean), cwd); });
  content.addEventListener('click', (e) => { if (!e.target.closest('[data-id], .fm-head')) { selected = new Set(); at = ''; paintPicked(); } });
  content.addEventListener('contextmenu', (e) => {
    if (e.target.closest('.fm-head')) return;
    e.preventDefault();
    selected = new Set(); at = ''; paintPicked();
    contextMenu([
      { label: 'New folder', icon: 'folder-plus', onClick: newFolder }, { label: 'New text file', icon: 'file-text', onClick: newText }, { label: 'Upload files', icon: 'upload', onClick: () => fileInput.click() },
      { separator: true },
      { label: 'Paste', icon: 'clipboard', hint: 'Ctrl+V', disabled: !clip.full, onClick: doPaste },
      { label: 'Select all', icon: 'check', hint: 'Ctrl+A', onClick: selectAll },
      { separator: true },
      ...COLUMNS.map(([id, label]) => ({ label: `Sort by ${label.toLowerCase()}`, icon: ui.sort === id ? 'check' : 'blank', onClick: () => { ui.sort = id; ui.down = false; keepUi(); paint(); } })),
    ], { x: e.clientX, y: e.clientY });
  });
  function selectAll() { const list = items(); selected = new Set(list.map((n) => n.id)); at = at || list[0]?.id || ''; paintPicked(); }
  content.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (e.target !== content) return;
    if (/^(Arrow|Home|End)/.test(e.key) && !e.altKey) step(e);
    else if (e.key === 'Delete') remove(nodes().filter((n) => !n.system));
    else if (e.key === 'F2' && nodes().length === 1) rename(nodes()[0]);
    else if (e.key === 'Enter' && nodes().length) { e.preventDefault(); if (nodes().length === 1) open(nodes()[0]); }
    else if (e.key === 'Backspace') up();
    else if (e.key === 'Escape' && selected.size) { selected = new Set(); paintPicked(); }
    else if (mod && key === 'a') { e.preventDefault(); selectAll(); }
    else if (mod && key === 'c' && selected.size) clip.copy(ids());
    else if (mod && key === 'x' && selected.size) clip.cut(ids());
    else if (mod && key === 'v') doPaste();
    else if (mod && key === 'f') { e.preventDefault(); search.focus(); }
    else if (e.key.length === 1 && !mod && !e.altKey) { // typing a name goes to it
      typed += key; forget();
      const list = items(); const n = list.find((x) => shownName(x).toLowerCase().startsWith(typed));
      if (n) { select(n, {}, list); content.querySelector('.at')?.scrollIntoView({ block: 'nearest' }); }
    }
  });
  search.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { content.focus(); step(e); } else if (e.key === 'Escape' && search.value) { e.stopPropagation(); search.value = find = ''; paint(); } });
  root.addEventListener('keydown', (e) => { if (e.altKey && !e.ctrlKey && (e.key === 'p' || e.key === 'P')) { e.preventDefault(); infoBtn.click(); } });
  const off = vfs.on('change', () => paint());
  load().catch((err) => mountEl(body, h('div', { class: 'notice err', style: { margin: '1rem' } }, icon('alert'), h('div', {}, `The file system could not start: ${err.message}`))));
  return { destroy: off, onLaunchArgs(args) { if (args.folder) go(args.folder); }, onFocus() { if (!root.contains(document.activeElement)) content.focus({ preventScroll: true }); }, getState: () => ({ folder: cwd }) };
}
