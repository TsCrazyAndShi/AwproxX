/* Viewer: pictures, music, videos and PDFs out of Files, each in a window of its own. The arrow keys go on to the folder's next picture. */
import { h, mount as fill, clamp, formatBytes, downloadBlob } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { vfs } from '../vfs.js';

const isImage = (n) => n.type === 'file' && /^image\//.test(n.mime);

export function mount(body, ctx) {
  let node = null;
  let url = '';
  let zoom = 0; // 0: as big as fits
  let img = null;
  const stage = h('div', { class: 'vw-stage', tabindex: 0 });
  const info = h('span', { class: 'grow truncate dim' });
  const btn = (name, label, fn) => h('button', { class: 'btn btn-icon btn-sm btn-ghost', type: 'button', 'aria-label': label, 'data-tip': label, onclick: fn }, icon(name));
  const pictures = h('div', { class: 'row', style: { gap: '2px' } }, btn('chevron-left', 'Previous picture', () => turn(-1)), btn('chevron-right', 'Next picture', () => turn(1)), btn('minus', 'Smaller', () => scale(1 / 1.25)), btn('plus', 'Larger', () => scale(1.25)), btn('fullscreen', 'Fit to the window', () => { zoom = 0; size(); }));
  body.append(h('div', { class: 'vw' }, stage, h('div', { class: 'vw-bar' }, info, pictures, btn('download', 'Download', async () => { if (node) downloadBlob(await vfs.readBlob(node.id), node.name); }))));

  const free = () => { if (url) URL.revokeObjectURL(url); url = ''; };
  const say = (title, detail) => fill(stage, h('div', { class: 'pb-empty' }, icon('image'), h('p', {}, title), h('p', { class: 'hint' }, detail)));

  async function show(id) {
    await vfs.init();
    const n = vfs.get(id);
    if (!n || n.type !== 'file') { say('This file is gone', 'It was moved or deleted.'); return; }
    let stored;
    try { stored = await vfs.readBlob(id); } catch (err) { say('This file cannot be read', err.message); return; }
    node = n;
    free();
    const pdf = /pdf/.test(n.mime);
    url = URL.createObjectURL(pdf ? new Blob([stored], { type: 'application/pdf' }) : stored); // whatever is in it: shown as a PDF it cannot run
    zoom = 0;
    img = null;
    pictures.hidden = !isImage(n);
    ctx.setTitle(n.name);
    info.textContent = formatBytes(n.size);
    if (isImage(n)) {
      img = h('img', { src: url, alt: n.name, draggable: 'false', onload: () => { info.textContent = `${img.naturalWidth} x ${img.naturalHeight}, ${formatBytes(n.size)}`; size(); }, onerror: () => say('This picture cannot be shown', 'The file is damaged or of a kind this browser does not know.') });
      fill(stage, img);
    } else if (pdf) fill(stage, h('iframe', { src: url, title: n.name }));
    else fill(stage, h(/^audio\//.test(n.mime) ? 'audio' : 'video', { src: url, controls: true, autoplay: true }));
  }

  /** The picture as big as fits, or `zoom` times that. */
  function size() {
    if (!img?.naturalWidth) return;
    const fit = Math.min(1, (stage.clientWidth - 24) / img.naturalWidth, (stage.clientHeight - 24) / img.naturalHeight);
    const w = img.naturalWidth * fit * (zoom || 1);
    Object.assign(img.style, { width: `${w}px`, height: `${(w * img.naturalHeight) / img.naturalWidth}px` });
  }
  function scale(by) { zoom = clamp((zoom || 1) * by, 0.2, 12); size(); }
  function turn(by) {
    const all = node ? vfs.list(node.parent).filter(isImage) : [];
    if (all.length > 1) show(all[(all.findIndex((n) => n.id === node.id) + by + all.length) % all.length].id);
  }

  stage.addEventListener('wheel', (e) => { if (img && (e.ctrlKey || e.metaKey)) { e.preventDefault(); scale(e.deltaY < 0 ? 1.12 : 1 / 1.12); } }, { passive: false });
  stage.addEventListener('dblclick', () => { if (img) { zoom = zoom ? 0 : 2; size(); } });
  stage.addEventListener('keydown', (e) => {
    const run = isImage(node || {}) && { ArrowLeft: () => turn(-1), ArrowRight: () => turn(1), '+': () => scale(1.25), '=': () => scale(1.25), '-': () => scale(1 / 1.25), 0: () => { zoom = 0; size(); } }[e.key];
    if (run && !e.altKey) { e.preventDefault(); run(); }
  });
  show(ctx.args?.fileId || ctx.args?.restored?.fileId).then(() => stage.focus({ preventScroll: true }));
  return { destroy: free, onResize: size, onLaunchArgs(args) { if (args.fileId) show(args.fileId); }, getState: () => ({ fileId: node?.id }) };
}
