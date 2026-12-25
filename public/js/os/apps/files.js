/* Files: browse, create, upload, rename, move (drag and drop), delete and preview files in the on-device file system. */
import { h, mount as mountEl, formatBytes, downloadBlob, timeAgo } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { toast, modal, confirmDialog, promptDialog, contextMenu } from '../../core/ui.js';
import { vfs, ROOT } from '../vfs.js';

const folderPic = (size) => h('img', { class: 'fm-pic', src: '/img/apps/files.webp', alt: '', width: size, height: size, draggable: 'false' });
const iconFor = (n) => (n.type === 'dir' ? 'folder' : /^image\//.test(n.mime) ? 'image' : /^audio\//.test(n.mime) ? 'music' : /^video\//.test(n.mime) ? 'video' : /pdf/.test(n.mime) ? 'pdf' : /^text\/|json|markdown/.test(n.mime) ? 'file-text' : 'file');
const kindOf = (n) => (n.type === 'dir' ? 'Folder' : n.mime?.split('/')[1]?.split(';')[0]?.toUpperCase() || 'File');
const PLACES = [['Documents', 'file-text'], ['Pictures', 'image'], ['Music', 'music'], ['Videos', 'video'], ['Downloads', 'download'], ['Notes', 'note']];

/** Opens a file with the right viewer. Shared with the launcher. */
export async function openFile(os, node) {
  if (!node) return;
  if (node.type === 'dir') return os.desktop.launch('files', { folder: node.id });
  if (/^text\/|json|markdown/.test(node.mime) || /\.(md|txt)$/i.test(node.name)) return os.desktop.launch('notes', { fileId: node.id });
  const stored = await vfs.readBlob(node.id);
  const pdf = /pdf/.test(node.mime);
  const blob = pdf ? new Blob([stored], { type: 'application/pdf' }) : stored; // whatever is in it: shown as a PDF it cannot run
  const url = URL.createObjectURL(blob);
  let content;
  if (/^image\//.test(node.mime)) content = h('img', { src: url, alt: node.name, style: { maxWidth: '100%', maxHeight: '70vh', borderRadius: '10px', display: 'block', margin: '0 auto' } });
  else if (/^audio\//.test(node.mime)) content = h('audio', { src: url, controls: true, autoplay: true, style: { width: '100%' } });
  else if (/^video\//.test(node.mime)) content = h('video', { src: url, controls: true, autoplay: true, style: { width: '100%', maxHeight: '70vh', borderRadius: '10px' } });
  else if (pdf) content = h('iframe', { src: url, title: node.name, style: { width: '100%', height: '70vh', border: 0, borderRadius: '10px', background: '#fff' } });
  else { downloadBlob(blob, node.name); URL.revokeObjectURL(url); toast(`${node.name} was downloaded`, { body: 'This file type has no built-in viewer.', type: 'info' }); return; }
  modal(content, { title: node.name, width: 'min(60rem, 100%)', actions: [{ label: 'Download', onClick: () => { downloadBlob(blob, node.name); return false; } }, { label: 'Close', primary: true }], onClose: () => URL.revokeObjectURL(url) });
}

export function mount(body, ctx) {
  const os = ctx.os;
  let cwd = ROOT;
  const back = [];
  const fwd = [];
  let selected = new Set();
  let lastIndex = -1;
  let view = 'list';
  let filter = '';
  let sort = 'name';
  let loaded = false;
  let tapped = 0; // when a tap last opened something

  const side = h('aside', { class: 'fm-side' });
  const crumbs = h('div', { class: 'fm-crumbs' });
  const content = h('div', { class: 'fm-content', tabindex: 0 });
  const status = h('div', { class: 'fm-status' });
  const fileInput = h('input', { type: 'file', multiple: true, hidden: true });
  const btn = (name, label, fn, extra = {}) => h('button', { class: 'btn btn-icon btn-sm btn-ghost', type: 'button', 'aria-label': label, 'data-tip': label, onclick: fn, ...extra }, icon(name));
  const backBtn = btn('arrow-left', 'Back', () => go(back.pop(), { push: false, toFwd: true }));
  const fwdBtn = btn('arrow-right', 'Forward', () => go(fwd.pop(), { push: false, toBack: true }));
  const upBtn = btn('arrow-up', 'Up one folder', () => { const n = vfs.get(cwd); if (n?.parent) go(n.parent); });
  const toolbar = h('div', { class: 'fm-toolbar' }, backBtn, fwdBtn, upBtn, crumbs,
    h('input', { class: 'input fm-filter', type: 'search', placeholder: 'Filter this folder', 'aria-label': 'Filter', oninput: (e) => { filter = e.target.value.toLowerCase(); paint(); } }),
    h('select', { class: 'select fm-sort', 'aria-label': 'Sort', onchange: (e) => { sort = e.target.value; paint(); } }, [['name', 'Name'], ['modified', 'Modified'], ['size', 'Size'], ['kind', 'Type']].map(([v, l]) => h('option', { value: v }, l))),
    btn('grid', 'Switch view', () => { view = view === 'list' ? 'grid' : 'list'; paint(); }),
    btn('folder-plus', 'New folder', newFolder), btn('upload', 'Upload files', () => fileInput.click()));
  const root = h('div', { class: 'fm' }, side, h('section', { class: 'fm-main' }, toolbar, content, status), fileInput);
  body.append(root);

  async function load() {
    await vfs.init();
    loaded = true;
    cwd = ctx.args?.folder && vfs.get(ctx.args.folder) ? ctx.args.folder : cwd;
    paint();
  }

  function go(id, { push = true, toFwd = false, toBack = false } = {}) {
    if (!id || !vfs.get(id)) return;
    if (push) { back.push(cwd); fwd.length = 0; }
    if (toFwd) fwd.push(cwd);
    if (toBack) back.push(cwd);
    cwd = id;
    selected = new Set();
    lastIndex = -1;
    paint();
  }

  function items() {
    let list = vfs.list(cwd).filter((n) => !filter || n.name.toLowerCase().includes(filter));
    const cmp = { name: (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }), modified: (a, b) => b.modified - a.modified, size: (a, b) => (b.size || 0) - (a.size || 0), kind: (a, b) => kindOf(a).localeCompare(kindOf(b)) }[sort];
    list = [...list].sort((a, b) => (a.type === b.type ? cmp(a, b) : a.type === 'dir' ? -1 : 1));
    return list;
  }

  function paintSide() {
    mountEl(side, h('div', { class: 'fm-side-label' }, 'Places'),
      h('button', { class: `fm-place ${cwd === ROOT ? 'on' : ''}`, type: 'button', onclick: () => go(ROOT) }, icon('drive'), 'This device'),
      ...PLACES.map(([name, ic]) => { const d = vfs.dir(name); return d ? place(d, ic) : null; }),
      h('div', { class: 'fm-quota' }, h('div', { class: 'dim' }, `${vfs.stats().files} files`), h('div', { class: 'fm-bar' }, h('span', { style: { width: `${Math.min(100, (vfs.stats().bytes / (200 * 1048576)) * 100)}%` } })), h('div', { class: 'dim' }, `${formatBytes(vfs.stats().bytes)} used`), vfs.persistent ? null : h('div', { class: 'notice warn', style: { marginTop: '0.5rem' } }, icon('alert'), h('div', {}, 'Browser storage is full or blocked, so files vanish when you close this tab.'))));
  }

  function place(d, ic) {
    const el = h('button', { class: `fm-place ${cwd === d.id ? 'on' : ''}`, type: 'button', onclick: () => go(d.id) }, icon(ic), d.name);
    dropTarget(el, d.id);
    return el;
  }

  function dropTarget(el, folderId) {
    el.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = e.dataTransfer.types.includes('Files') ? 'copy' : 'move'; el.classList.add('drop'); });
    el.addEventListener('dragleave', () => el.classList.remove('drop'));
    el.addEventListener('drop', async (e) => {
      e.preventDefault(); e.stopPropagation(); el.classList.remove('drop');
      if (e.dataTransfer.files?.length) return upload(e.dataTransfer.files, folderId);
      const ids = (e.dataTransfer.getData('text/x-awx-nodes') || '').split(',').filter(Boolean);
      try { for (const id of ids) if (id !== folderId) await vfs.move(id, folderId); paint(); } catch (err) { toast('Could not move', { body: err.message, type: 'err' }); }
    });
  }

  function paintCrumbs() {
    const path = vfs.path(cwd);
    mountEl(crumbs, path.flatMap((n, i) => [i ? icon('chevron-right') : null, h('button', { class: 'fm-crumb', type: 'button', onclick: () => go(n.id) }, n.name)]).filter(Boolean));
    backBtn.disabled = !back.length;
    fwdBtn.disabled = !fwd.length;
    upBtn.disabled = !vfs.get(cwd)?.parent;
    ctx.setTitle(`Files - ${vfs.get(cwd)?.name || ''}`);
  }

  function paint() {
    if (!loaded) return;
    paintSide();
    paintCrumbs();
    const list = items();
    content.className = `fm-content ${view}`;
    if (!list.length) {
      mountEl(content, h('div', { class: 'pb-empty' }, icon('folder'), h('p', {}, filter ? 'No items match the filter.' : 'This folder is empty. Drop files here or press upload.')));
    } else {
      const rows = list.map((n, i) => {
        const el = view === 'list'
          ? h('div', { class: 'fm-row', 'data-id': n.id, draggable: 'true' }, h('span', { class: 'fm-ico' }, n.type === 'dir' ? folderPic(20) : icon(iconFor(n))), h('span', { class: 'fm-name truncate' }, n.name), h('span', { class: 'fm-col dim' }, timeAgo(n.modified)), h('span', { class: 'fm-col dim' }, n.type === 'dir' ? `${vfs.list(n.id).length} items` : formatBytes(n.size)), h('span', { class: 'fm-col dim' }, kindOf(n)))
          : h('div', { class: 'fm-tile', 'data-id': n.id, draggable: 'true' }, h('span', { class: 'fm-thumb' }, thumb(n)), h('span', { class: 'fm-name truncate' }, n.name));
        el.classList.toggle('sel', selected.has(n.id));
        const open = () => (n.type === 'dir' ? go(n.id) : openFile(os, n).catch((err) => toast(err.message, { type: 'err' })));
        const again = () => Date.now() - tapped < 700; // the second tap of two would open what has come under the finger
        el.addEventListener('click', (e) => { select(n, i, e, list); if ((e.pointerType === 'touch' || matchMedia('(hover: none)').matches) && !again()) { tapped = Date.now(); open(); } });
        el.addEventListener('dblclick', () => { if (!again()) open(); });
        el.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!selected.has(n.id)) select(n, i, {}, list); menu(e.clientX, e.clientY); });
        el.addEventListener('dragstart', (e) => { if (!selected.has(n.id)) { selected = new Set([n.id]); paint(); } e.dataTransfer.setData('text/x-awx-nodes', [...selected].join(',')); e.dataTransfer.effectAllowed = 'move'; });
        if (n.type === 'dir') dropTarget(el, n.id);
        return el;
      });
      mountEl(content, view === 'list' ? h('div', { class: 'fm-head' }, h('span', {}), h('span', {}, 'Name'), h('span', { class: 'fm-col' }, 'Modified'), h('span', { class: 'fm-col' }, 'Size'), h('span', { class: 'fm-col' }, 'Type')) : null, rows);
    }
    status.textContent = `${list.length} item${list.length === 1 ? '' : 's'}${selected.size ? ` · ${selected.size} selected` : ''}`;
  }

  function thumb(n) {
    if (/^image\//.test(n.mime) && n.size < 6 * 1048576) {
      const img = h('img', { alt: '', loading: 'lazy' });
      vfs.readBlob(n.id).then((b) => { img.src = URL.createObjectURL(b); img.onload = () => URL.revokeObjectURL(img.src); }).catch(() => {});
      return img;
    }
    return n.type === 'dir' ? folderPic(48) : icon(iconFor(n));
  }

  function select(n, i, e, list) {
    if (e.shiftKey && lastIndex >= 0) { selected = new Set(list.slice(Math.min(lastIndex, i), Math.max(lastIndex, i) + 1).map((x) => x.id)); }
    else if (e.ctrlKey || e.metaKey) { if (!selected.delete(n.id)) selected.add(n.id); lastIndex = i; }
    else { selected = new Set([n.id]); lastIndex = i; }
    content.querySelectorAll('[data-id]').forEach((el) => el.classList.toggle('sel', selected.has(el.dataset.id)));
    status.textContent = `${list.length} items · ${selected.size} selected`;
  }

  function menu(x, y) {
    const nodes = [...selected].map((id) => vfs.get(id)).filter(Boolean);
    const one = nodes.length === 1 ? nodes[0] : null;
    contextMenu([
      one ? { label: 'Open', icon: 'external', onClick: () => (one.type === 'dir' ? go(one.id) : openFile(os, one)) } : null,
      one && one.type === 'file' ? { label: 'Download', icon: 'download', onClick: async () => downloadBlob(await vfs.readBlob(one.id), one.name) } : null,
      one ? { label: 'Rename', icon: 'edit', hint: 'F2', onClick: () => rename(one) } : null,
      { label: 'New folder', icon: 'folder-plus', onClick: newFolder },
      { separator: true },
      { label: `Delete${nodes.length > 1 ? ` ${nodes.length} items` : ''}`, icon: 'trash', hint: 'Del', danger: true, onClick: () => del(nodes) },
    ], { x, y });
  }

  async function newFolder() {
    const name = await promptDialog({ title: 'New folder', value: 'New folder', okText: 'Create', validate: (v) => (v.trim() ? null : 'Enter a name') });
    if (name) { try { await vfs.mkdir(cwd, name); paint(); } catch (e) { toast(e.message, { type: 'err' }); } }
  }

  async function rename(n) {
    const name = await promptDialog({ title: 'Rename', value: n.name, okText: 'Rename', validate: (v) => (v.trim() ? null : 'Enter a name') });
    if (name) { try { await vfs.rename(n.id, name); paint(); } catch (e) { toast(e.message, { type: 'err' }); } }
  }

  async function del(nodes) {
    if (!nodes.length) return;
    if (!(await confirmDialog({ title: `Delete ${nodes.length === 1 ? `"${nodes[0].name}"` : `${nodes.length} items`}?`, body: 'This cannot be undone.', confirmText: 'Delete', danger: true }))) return;
    for (const n of nodes) { try { await vfs.remove(n.id); } catch (e) { toast(e.message, { type: 'err' }); } }
    selected = new Set();
    paint();
  }

  async function upload(files, into = cwd) {
    let n = 0;
    for (const f of [...files]) { // a copy: the picker empties its own list while the first is saved
      if (f.size > 150 * 1048576) { toast(`${f.name} is too large`, { body: 'The limit is 150 MB per file.', type: 'warn' }); continue; }
      try { await vfs.writeFile(into, f.name, f, f.type); n++; } catch (e) { toast(`Could not save ${f.name}`, { body: e.message, type: 'err' }); }
    }
    if (n) toast(`${n} file${n === 1 ? '' : 's'} added`, { type: 'ok', timeout: 2000 });
    paint();
  }

  fileInput.addEventListener('change', () => { if (fileInput.files?.length) upload(fileInput.files); fileInput.value = ''; });
  content.addEventListener('dragover', (e) => { e.preventDefault(); });
  content.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files?.length) upload(e.dataTransfer.files); });
  content.addEventListener('click', (e) => { if (e.target === content) { selected = new Set(); paint(); } });
  content.addEventListener('keydown', (e) => {
    const nodes = [...selected].map((id) => vfs.get(id)).filter(Boolean);
    if (e.key === 'Delete') del(nodes);
    else if (e.key === 'F2' && nodes.length === 1) rename(nodes[0]);
    else if (e.key === 'Enter' && nodes.length === 1) (nodes[0].type === 'dir' ? go(nodes[0].id) : openFile(os, nodes[0]));
    else if ((e.ctrlKey || e.metaKey) && e.key === 'a') { e.preventDefault(); selected = new Set(items().map((n) => n.id)); paint(); }
    else if (e.key === 'Backspace') { const n = vfs.get(cwd); if (n?.parent) go(n.parent); }
  });
  const off = vfs.on('change', () => paint());
  load().catch((err) => mountEl(body, h('div', { class: 'notice err', style: { margin: '1rem' } }, icon('alert'), h('div', {}, `The file system could not start: ${err.message}`))));
  return { destroy: off, onLaunchArgs(args) { if (args.folder) go(args.folder); }, getState: () => ({ folder: cwd }) };
}
