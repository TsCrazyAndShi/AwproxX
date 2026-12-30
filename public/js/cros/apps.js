/* The windows and apps of the backup key's Chromebook-style screen (../core/cros-screen.js fetches this file while the screen is
 * already up). What the apps save stays in this browser, in a store of its own: nothing on this screen touches AWprox's files. */
import { WindowManager } from '../os/wm.js';
import { evaluate, fmt } from '../os/apps/calculator.js';
import { debounce, downloadBlob, mount as fill, formatBytes, h, uid } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { createIdbStore, local } from '../core/storage.js';
import { APPS, clock, get, line, note, refresh, says, set, setPanel, trayPage } from '../core/cros-screen.js';
import { CSS as SETTINGS, TRAY, findSettings, mountSettings, trayCards } from './settings.js';

const CSS = `
.cros .wm-win{position:absolute;display:flex;flex-direction:column;box-sizing:border-box;border:0;border-radius:12px;overflow:hidden;background:var(--page);color:var(--text);box-shadow:0 1px 3px rgba(0,0,0,.3),0 8px 28px rgba(0,0,0,.35);opacity:0;transform:scale(.94);transition:opacity .15s,transform .2s}
.cros .wm-win.shown{opacity:1;transform:none}
.cros .wm-win:is(::before,::after){content:none}
.cros .wm-win:is(.closing,.minimizing){pointer-events:none;animation:none;opacity:0;transition:opacity .2s,transform .2s}
.cros .wm-win.minimizing{transform:translate(var(--to-x),var(--to-y)) scale(.12);transition:opacity .3s,transform .3s}
.cros .wm-win.min{display:none}
.cros .wm-win.maximized{border-radius:0;box-shadow:none}
.cros .wm-win:focus-visible{outline:none}
.cros :is(.wm-edge,.wm-icon,.wm-title,.wm-btn.fs){display:none}
.cros .wm-bar{flex:none;display:flex;justify-content:flex-end;height:32px;padding:0 4px;border-radius:0;background:var(--bar-off);zoom:var(--z);touch-action:none}
.cros .wm-win.active .wm-bar{background:var(--bar)}
.cros .wm-ctrls{display:flex;gap:4px}
.cros .wm-btn{width:32px;height:32px;display:grid;place-items:center;border-radius:50%;background:none;color:var(--text)}
.cros .wm-btn:hover{background:var(--hover);color:var(--text)}
.cros .wm-btn .icon{width:16px;height:16px}
.cros .wm-body{position:relative;flex:1;min-height:0;overflow:hidden;border-radius:0;background:var(--page);container-type:inline-size;zoom:var(--z);font-size:14px}
.cros .wm-rs{position:absolute;z-index:3;touch-action:none}
.cros :is(.wm-rs-n,.wm-rs-s){left:12px;right:12px;height:5px;cursor:ns-resize}
.cros :is(.wm-rs-e,.wm-rs-w){top:12px;bottom:12px;width:5px;cursor:ew-resize}
.cros :is(.wm-rs-ne,.wm-rs-nw,.wm-rs-se,.wm-rs-sw){width:12px;height:12px}
.cros :is(.wm-rs-ne,.wm-rs-sw){cursor:nesw-resize}
.cros :is(.wm-rs-nw,.wm-rs-se){cursor:nwse-resize}
.cros :is(.wm-rs-n,.wm-rs-ne,.wm-rs-nw){top:0}
.cros :is(.wm-rs-s,.wm-rs-se,.wm-rs-sw){bottom:0}
.cros :is(.wm-rs-e,.wm-rs-ne,.wm-rs-se){right:0}
.cros :is(.wm-rs-w,.wm-rs-nw,.wm-rs-sw){left:0}
.cros .wm-win.maximized .wm-rs{display:none}
.cros .wm-shield{position:absolute;inset:0;z-index:2147483000}
.cros .wm-snap{position:absolute;z-index:2147482999;border:0;border-radius:12px;background:rgba(168,199,250,.35);pointer-events:none}
@media (max-width:700px){.cros .wm-btn.max{display:none}}
.cros-two{display:flex;height:100%}
.cros-side{flex:none;width:200px;box-sizing:border-box;padding:12px 8px;overflow-y:auto;display:flex;flex-direction:column;gap:2px}
.cros .cros-side button{flex:none;display:flex;align-items:center;gap:12px;height:40px;padding:0 16px;border-radius:20px;white-space:nowrap}
.cros .cros-side button.in{padding-left:32px}
.cros .cros-side button:hover{background:var(--hover)}
.cros .cros-side [aria-current]{background:var(--pri);color:var(--onpri)}
.cros-main{flex:1;min-width:0;display:flex;flex-direction:column;background:var(--card)}
.cros-tools{flex:none;display:flex;align-items:center;gap:4px;height:48px;padding:0 8px 0 16px}
.cros .cros-tools h2{flex:1;min-width:0;font-size:16px;font-weight:500;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.cros .cros-tool{flex:none;display:grid;place-items:center;width:36px;height:36px;border-radius:50%}
.cros .cros-tool:hover{background:var(--hover)}
.cros .cros-tool[aria-checked=true]{background:var(--pri);color:var(--onpri)}
.cros-empty{margin:auto;padding:24px;display:grid;justify-items:center;gap:12px;text-align:center;color:var(--text2)}
.cros-empty:empty{display:none}
.cros-files{flex:1;overflow-y:auto;padding:0 8px 8px;display:flex;flex-direction:column}
.cros .cros-file{flex:none;display:grid;grid-template-columns:20px minmax(0,1fr) 80px 80px 128px;align-items:center;gap:16px;width:100%;box-sizing:border-box;height:48px;padding:0 12px;border-radius:12px;color:var(--text2)}
.cros .cros-file:focus-visible{outline-offset:-2px}
.cros .cros-paper:focus-visible{outline:none}
.cros .cros-file:hover{background:var(--hover)}
.cros .cros-file[aria-pressed=true]{background:var(--pri);color:var(--onpri)}
.cros .cros-file>img{width:20px;height:20px;border-radius:4px;object-fit:cover}
.cros-file>span,.cros-file form{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;margin:0}
.cros-file-name{color:var(--text)}
.cros .cros-file[aria-pressed=true] .cros-file-name{color:inherit}
.cros .cros-file .cros-field{width:100%}
.cros .cros-paper{flex:1;min-height:0;box-sizing:border-box;width:100%;padding:8px 24px 24px;border:0;outline:none;resize:none;background:none;color:var(--text);font:14px/1.6 "Roboto Mono",Consolas,monospace;-webkit-user-select:text;user-select:text}
.cros-view{flex:1;min-height:0;display:flex;background:var(--page)}
.cros .cros-view>:is(img,video){width:100%;height:100%;object-fit:contain}
.cros-strip{flex:none;display:flex;gap:8px;overflow-x:auto;padding:8px}
.cros-strip:empty{display:none}
.cros .cros-strip button{flex:none;width:64px;height:48px;border-radius:8px;overflow:hidden;display:grid;place-items:center;background:var(--page)}
.cros .cros-strip [aria-current]{outline:2px solid var(--pri);outline-offset:2px}
.cros .cros-strip img{width:64px;height:48px;object-fit:cover}
.cros-sheet{display:block;width:100%;flex:1;min-height:0;object-fit:contain;touch-action:none;cursor:crosshair}
.cros-inks{display:flex;gap:6px;margin-right:auto;padding:0 4px;overflow:hidden}
.cros .cros-inks button{width:24px;height:24px;margin:4px 2px;border-radius:50%;border:1px solid var(--line)}
.cros .cros-inks [aria-checked=true]{outline:2px solid var(--pri);outline-offset:2px}
.cros-cam{position:relative;height:100%;display:flex;background:#000;color:#fff}
.cros .cros-cam>video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
.cros-cam:has([data-k=mirror][aria-pressed=true])>video{transform:scaleX(-1)}
.cros .cros-cam .cros-empty{color:#fff;z-index:1}
.cros-cam-bar{position:absolute;inset:auto 0 16px;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;justify-items:center}
.cros .cros-shot{width:56px;height:56px;border-radius:50%;background:#fff;box-shadow:inset 0 0 0 4px #000,0 0 0 4px #fff}
.cros .cros-shot[hidden]{display:block!important;visibility:hidden}
.cros .cros-cam-bar .cros-tool{width:44px;height:44px;background:rgba(60,64,67,.8);overflow:hidden}
.cros .cros-cam-bar .cros-tool[aria-pressed=true]{background:#a8c7fa;color:#041e49}
.cros .cros-cam-bar img{width:44px;height:44px;object-fit:cover}
.cros-cam.flash::after{content:"";position:absolute;inset:0;background:#fff;pointer-events:none;animation:cros-flash .3s forwards}
@keyframes cros-flash{to{opacity:0}}
.cros-calc{height:100%;box-sizing:border-box;padding:12px;display:grid;grid-template-rows:1fr auto;gap:12px}
.cros-calc-top{display:flex;align-items:flex-end;gap:8px;min-width:0}
.cros .cros-calc-out{flex:1;min-width:0;overflow-x:auto;text-align:right;font-size:36px;white-space:nowrap}
.cros-calc-keys{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.cros .cros-calc-keys button{height:52px;border-radius:26px;background:var(--card);text-align:center;font-size:18px}
.cros .cros-calc-keys button:nth-child(4n){background:var(--pri);color:var(--onpri)}
.cros .cros-calc-keys button:hover{opacity:.85}
.cros-clock{flex:1;overflow-y:auto;display:flex;flex-direction:column;align-items:center;gap:16px;padding:24px 16px}
.cros-face{font-size:56px;font-weight:300;font-variant-numeric:tabular-nums}
.cros-clock .cros-card{width:min(360px,100%);background:var(--page)}
.cros-fields{display:flex;gap:12px}
.cros .cros-fields .cros-field{display:block;width:104px;height:72px;margin-bottom:4px;border-radius:12px;font-size:40px;text-align:center}
.cros-laps{display:grid;gap:4px;font-variant-numeric:tabular-nums}
.cros-tiles2{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;padding:0 16px 16px;overflow-y:auto}
.cros .cros-tiles2 button{display:grid;align-content:start;gap:8px;min-height:120px;padding:16px;border-radius:16px;background:var(--page)}
.cros .cros-tiles2 button:hover{box-shadow:inset 0 0 0 99px var(--hover)}
.cros .cros-tiles2 .icon{color:var(--pri);width:24px;height:24px}
.cros .cros-tiles2 b{font-weight:500}
.cros-main>.cros-card{margin:0 16px 16px;overflow-y:auto;background:var(--page)}
.cros .cros-row kbd{font:inherit;font-size:12px;line-height:1;color:inherit;padding:6px 8px;border:0;border-radius:6px;background:var(--card)}
.cros-caption{position:absolute;left:50%;bottom:calc(64px*var(--z));transform:translateX(-50%);max-width:min(600px,calc(100% - 32px));padding:10px 16px;border-radius:12px;background:rgba(32,33,36,.94);color:#fff;font-size:calc(18px*var(--z));pointer-events:none}
@container (max-width:560px){
.cros-side{width:56px}
.cros .cros-side button,.cros .cros-side button.in{padding:0;justify-content:center}
.cros-side span{display:none}
.cros .cros-file{grid-template-columns:20px minmax(0,1fr) 80px}
.cros-file>:nth-child(n+4){display:none}
}`;

let root;
let wm;
/** Calls this hook of every open app that has it. */
const tell = (hook, ...what) => { for (const w of wm.list) w.app?.[hook]?.(...what); };
const button = (name, look, run) => h('button', { class: 'cros-tool', type: 'button', title: name, 'aria-label': name, ...(typeof run === 'string' ? { 'data-go': run } : { onclick: run }) }, typeof look === 'string' ? icon(look) : look);
const wordy = (name, run, quiet) => h('button', { class: ['cros-btn', quiet && 'quiet'], type: 'button', ...(typeof run === 'string' ? { 'data-go': run } : { onclick: run }) }, name);
const nothing = (words, ...more) => h('div', { class: 'cros-empty' }, words, ...more);
const current = (b, on) => { if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); };

// ------------------------------------------------------------------ files
const store = createIdbStore('cros-files');
/** All of them, so that a press shows its result at once: { id, name, type, at, from, trash, data: words or a Blob }. */
const files = new Map();
const urls = new Map();
const urlOf = (f) => { if (!urls.has(f.id)) urls.set(f.id, URL.createObjectURL(f.data)); return urls.get(f.id); };
const isText = (f) => typeof f.data === 'string';
const isPicture = (f) => !isText(f) && f.type.startsWith('image/');
const isMedia = (f) => !isText(f) && /^(?:image|video|audio)\//.test(f.type);
const blobOf = (f) => (isText(f) ? new Blob([f.data], { type: 'text/plain' }) : f.data);
const newest = () => [...files.values()].sort((a, b) => b.at - a.at);
says.files = () => formatBytes(newest().reduce((sum, f) => sum + blobOf(f).size, 0));

function keep(f) {
  files.set(f.id, f);
  store.set(f.id, f).catch(() => note('Files', `${f.name} could not be saved`, 'This device may be full.'));
  tell('onFiles');
}
function forget(f) {
  files.delete(f.id);
  store.delete(f.id).catch(() => { /* it is back after the next start, then */ });
  if (urls.has(f.id)) { URL.revokeObjectURL(urls.get(f.id)); urls.delete(f.id); }
  tell('onFiles');
}
/** The name, or the next free one like it: "Drawing (1).png". */
function free(name, own) {
  const [, stem, end = ''] = /^(.+?)(\.[^.]*)?$/.exec(name);
  let it = name;
  for (let n = 1; newest().some((f) => !f.trash && f.id !== own && f.name === it); n++) it = `${stem} (${n})${end}`;
  return it;
}
function add(name, type, data, from = 'Downloads') {
  const f = { id: uid('f'), name: free(name), type, data, from, at: Date.now(), trash: false };
  keep(f);
  return f;
}
/** Takes files from the device, and hands on the last of them. */
function bring(accept, then) {
  h('input', { type: 'file', multiple: true, accept, onchange: async (e) => {
    let last;
    for (const f of [...e.target.files]) last = add(f.name, f.type, /^text\/|\/(?:json|javascript|xml)$/.test(f.type) && f.size < 2e6 ? await f.text() : f);
    if (last) then?.(last);
  } }).click();
}
function openFile(f) {
  if (isText(f)) launch('Text', f.id);
  else if (isMedia(f)) launch('Gallery', f.id);
  else note('Files', `${f.name} cannot be opened here`, 'Save it to this device to open it.');
}

function mountFiles(body) {
  let place = 'Recent'; let chosen = null; let naming = false;
  const side = h('nav', { class: 'cros-side' }, [['Recent', 'clock'], ['My files', 'laptop'], ['Downloads', 'download'], ['Camera', 'camera'], ['Google Drive', 'drive'], ['Trash', 'trash']].map(([name, ico]) => h('button', { class: /^(?:Dow|Cam)/.test(name) && 'in', type: 'button', title: name, ...(name === 'Google Drive' ? { 'data-go': 'app/Drive' } : { onclick: () => visit(name) }) }, icon(ico), h('span', {}, name))));
  const bar = h('div', { class: 'cros-tools' }); const box = h('div', { class: 'cros-files' });
  body.append(h('div', { class: 'cros-two' }, side, h('div', { class: 'cros-main' }, bar, box)));
  const visit = (name) => { place = name; chosen = null; naming = false; paint(); };
  const here = () => newest().filter((f) => (place === 'Trash' ? f.trash : !f.trash && (place === 'Recent' || f.from === place)));
  const rename = () => { naming = true; paint(); const i = box.querySelector('input'); i.focus(); i.setSelectionRange(0, i.value.lastIndexOf('.') > 0 ? i.value.lastIndexOf('.') : i.value.length); };
  const drop = (f) => { chosen = null; keep({ ...f, trash: true }); };
  function named(f, name) {
    if (!naming) return; // done already: the field goes away with it, and says so once more
    naming = false;
    if (name && name !== f.name) keep({ ...f, name: free(name, f.id) }); else paint();
  }
  const row = (f) => {
    const look = isPicture(f) ? h('img', { src: urlOf(f), alt: '' }) : icon(isText(f) ? 'file-text' : isMedia(f) ? 'video' : 'file');
    if (naming && f.id === chosen) return h('div', { class: 'cros-file' }, look, h('form', { onsubmit: (e) => { e.preventDefault(); named(f, e.target.firstChild.value.trim()); } }, h('input', { class: 'cros-field', 'aria-label': 'New name', value: f.name, onblur: (e) => named(f, e.target.value.trim()) })));
    return h('button', { class: 'cros-file', type: 'button', 'aria-pressed': String(f.id === chosen), onclick: (e) => { if (e.detail > 1 && !f.trash) { openFile(f); return; } chosen = f.id === chosen ? null : f.id; paint(); box.querySelector('[aria-pressed=true]')?.focus({ preventScroll: true }); } },
      look, h('span', { class: 'cros-file-name' }, f.name), h('span', {}, formatBytes(blobOf(f).size)), h('span', {}, isText(f) ? 'Text' : isPicture(f) ? 'Image' : isMedia(f) ? 'Media' : 'File'), h('span', {}, new Date(f.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })));
  };
  function paint() {
    for (const b of side.children) current(b, b.title === place);
    const all = here(); const f = all.find((x) => x.id === chosen);
    if (!f) { chosen = null; naming = false; }
    fill(bar, h('h2', {}, place),
      f && !f.trash && [button('Open', 'external', () => openFile(f)), button('Rename', 'edit', rename), button('Save to this device', 'download', () => downloadBlob(blobOf(f), f.name)), button('Delete', 'trash', () => drop(f))],
      f?.trash && [button('Restore from trash', 'history', () => { chosen = null; keep({ ...f, trash: false }); }), button('Delete forever', 'trash', () => forget(f))],
      place === 'Trash' ? all.length > 0 && !f && wordy('Empty trash', () => all.forEach(forget), true) : button('Add files', 'upload', () => bring('', () => visit(place === 'Camera' ? 'Downloads' : place))));
    fill(box, place === 'My files' && ['Downloads', 'Camera'].map((name) => h('button', { class: 'cros-file', type: 'button', onclick: () => visit(name) }, icon('folder'), h('span', { class: 'cros-file-name' }, name))),
      place !== 'My files' && (all.length ? all.map(row) : nothing(place === 'Recent' ? 'No recent items' : 'Nothing to show')));
  }
  paint();
  return {
    onFiles: () => { if (!naming) paint(); },
    onKey(e) {
      const f = files.get(chosen);
      if (e.key === 'Escape' && (naming || f)) { naming = false; if (!e.target.matches('input')) chosen = null; paint(); } else if (naming || !f || e.target.closest('.cros-side,.cros-tools')) return;
      else if (e.key === 'Enter' && !f.trash) { if (e.ctrlKey) rename(); else openFile(f); } else if (e.key === 'F2' && !f.trash) rename();
      else if (e.key === 'Delete' && !f.trash) drop(f); else return;
      e.preventDefault();
    },
  };
}

// ------------------------------------------------------------------ Text, Gallery
function mountText(body, ctx, id) {
  let file = null; let saved = '';
  const area = h('textarea', { class: 'cros-paper', 'aria-label': 'Text', 'data-first': true, spellcheck: String(get('spell')), oninput: () => paint() });
  const name = h('h2', {});
  const paint = () => { name.textContent = `${file?.name || 'Untitled.txt'}${area.value === saved ? '' : ' •'}`; };
  function save() {
    const f = file && files.get(file.id);
    saved = area.value;
    if (f && !f.trash) keep(file = { ...f, data: saved, at: Date.now() }); else file = add(file?.name || 'Untitled.txt', 'text/plain', saved);
    paint();
    note('Text', `${file.name} is saved`, 'Files > Downloads', 'app/Files');
  }
  /** Another file, or an empty one. What is not saved yet is saved first. */
  function show(to) {
    if (area.value !== saved) save();
    file = files.get(to) || null;
    area.value = file?.data || '';
    saved = area.value; // the field has line ends of its own
    paint();
    area.focus({ preventScroll: true });
  }
  const act = (text, ico, run) => h('button', { type: 'button', title: text, ...(typeof run === 'string' ? { 'data-go': run } : { onclick: run }) }, icon(ico), h('span', {}, text));
  body.append(h('div', { class: 'cros-two' }, h('nav', { class: 'cros-side' }, act('New', 'plus', () => show(null)), act('Open', 'folder', 'app/Files'), act('Save', 'download', save)), h('div', { class: 'cros-main' }, h('div', { class: 'cros-tools' }, name), area)));
  if (id) show(id); else paint();
  const onHide = () => { if (area.value !== saved) save(); };
  ctx.onClose(onHide);
  return {
    show, onHide, getState: () => file?.id,
    onFiles: () => { const f = file && files.get(file.id); if (f && f.name !== file.name) { file = { ...file, name: f.name }; paint(); } },
    onChange: (k) => { if (k === 'spell') area.spellcheck = get('spell'); },
    onKey: (e) => { if (e.ctrlKey && !e.altKey && e.code === 'KeyS') { e.preventDefault(); save(); } },
  };
}

function mountGallery(body, ctx, id) {
  let at = id; let film = ''; // the one in view: it plays on while other files change
  const bar = h('div', { class: 'cros-tools' }); const view = h('div', { class: 'cros-view' }); const strip = h('div', { class: 'cros-strip' });
  body.append(h('div', { class: 'cros-two' }, h('div', { class: 'cros-main' }, bar, view, strip)));
  const all = () => newest().filter((f) => !f.trash && isMedia(f));
  const loud = () => { for (const v of view.querySelectorAll('video')) { v.muted = get('mute'); v.volume = get('volume') / 100; } };
  function show(to) {
    at = to;
    const list = all(); const f = list.find((x) => x.id === at) || list[0];
    at = f?.id;
    fill(bar, h('h2', {}, f?.name || 'Gallery'), button('Open file', 'folder', () => bring('image/*,video/*,audio/*', (n) => show(n.id))),
      f && [button('Save to this device', 'download', () => downloadBlob(f.data, f.name)), button('Delete', 'trash', () => keep({ ...f, trash: true }))]);
    if (!f || f.id !== film) {
      fill(view, !f ? nothing('No images yet', wordy('Open Camera', 'app/Camera')) : isPicture(f) ? h('img', { src: urlOf(f), alt: f.name }) : h('video', { src: urlOf(f), controls: true }));
      loud();
    }
    film = f && !isPicture(f) ? f.id : '';
    fill(strip, list.length > 1 && list.map((x) => h('button', { type: 'button', title: x.name, 'aria-label': x.name, 'aria-current': x === f && 'true', onclick: () => show(x.id) }, isPicture(x) ? h('img', { src: urlOf(x), alt: '' }) : icon('video'))));
  }
  show(at);
  return {
    show, getState: () => at, onFiles: () => show(at),
    onChange: (k) => { if (k === 'volume' || k === 'mute') loud(); },
    onKey(e) {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; const list = all();
      if (step && list.length && !e.target.matches('video')) { e.preventDefault(); show(list[(list.findIndex((f) => f.id === at) + step + list.length) % list.length].id); }
    },
  };
}

// ------------------------------------------------------------------ Canvas, Camera
/** The canvas as a file, at once (toBlob comes later, and a press should show its result). */
const shot = (c, type) => new Blob([Uint8Array.from(atob(c.toDataURL(type, 0.92).split(',')[1]), (x) => x.charCodeAt(0))], { type });
const strokes = []; // the drawing, line by line: it is still there when its window is opened again
const PENS = { // the icon, how wide, how dense
  Pen: ['M4 20h4l11-11-4-4L4 16zM13.5 6.5l4 4', 4, 1], Marker: ['M4 20.5h16M7.5 11.5 15 4l5 5-7.5 7.500zM7.500 11.500 5.500 16l2.500 2.500 4.500-2', 18, 0.4],
  Eraser: ['M8 20 3.500 15.500 14.500 4.500l6 6L11 20zM9 10l6 6M8 20h12.500', 32, 1],
};
const INKS = [['Black', '#1f1f1f'], ['Blue', '#1a73e8'], ['Red', '#d93025'], ['Green', '#188038'], ['Yellow', '#f9ab00'], ['Purple', '#9334e6'], ['Orange', '#e8710a'], ['Teal', '#12b5cb']];

function mountCanvas(body) {
  let pen = 'Pen'; let ink = INKS[0][1]; let now = null;
  const sheet = h('canvas', { class: 'cros-sheet', width: 1200, height: 720, 'aria-label': 'Drawing' });
  const g = sheet.getContext('2d', { willReadFrequently: true });
  const bar = h('div', { class: 'cros-tools' });
  body.append(h('div', { class: 'cros-two' }, h('div', { class: 'cros-main' }, bar, sheet)));
  function draw({ color, size, thin, points }) {
    g.strokeStyle = color; g.lineWidth = size; g.globalAlpha = thin; g.lineCap = g.lineJoin = 'round';
    g.beginPath(); g.moveTo(...points[0]);
    for (const p of points) g.lineTo(...p);
    g.stroke(); g.globalAlpha = 1;
  }
  const redraw = () => { g.fillStyle = '#fff'; g.fillRect(0, 0, sheet.width, sheet.height); strokes.forEach(draw); };
  const pick = (name, on, run, ...look) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(on), title: name, 'aria-label': name, onclick: () => { run(); paint(); }, ...look[0] }, look[1]);
  function paint() {
    fill(bar, Object.entries(PENS).map(([name, [ico]]) => pick(name, name === pen, () => { pen = name; }, { class: 'cros-tool' }, line(ico))),
      h('div', { class: 'cros-inks', role: 'radiogroup', 'aria-label': 'Color' }, INKS.map(([name, color]) => pick(name, color === ink, () => { ink = color; }, { style: { background: color } }))),
      strokes.length > 0 && [button('Undo', line('M8.5 14 4 9.500l4.500-4.500M4 9.500h10a5.500 5.500 0 0 1 0 11h-3.500'), () => { strokes.pop(); redraw(); paint(); }), button('Clear', 'trash', () => { strokes.length = 0; redraw(); paint(); })],
      button('Save', 'download', () => note('Canvas', `${add('Drawing.png', 'image/png', shot(sheet, 'image/png')).name} is saved`, 'Files > Downloads', 'app/Gallery')));
  }
  /** Where on the sheet: it is shown whole in the middle of its place, whatever shape the window has. */
  const point = (e) => {
    const r = sheet.getBoundingClientRect(); const k = Math.max(sheet.width / r.width, sheet.height / r.height);
    return [sheet.width / 2 + (e.clientX - r.left - r.width / 2) * k, sheet.height / 2 + (e.clientY - r.top - r.height / 2) * k];
  };
  sheet.addEventListener('pointerdown', (e) => { if (e.button) return; sheet.setPointerCapture(e.pointerId); const [, size, thin] = PENS[pen]; now = { color: pen === 'Eraser' ? '#fff' : ink, size, thin, points: [point(e)] }; strokes.push(now); redraw(); });
  sheet.addEventListener('pointermove', (e) => { if (now) { now.points.push(...(e.getCoalescedEvents?.() || []).concat(e).map(point)); redraw(); } });
  for (const end of ['pointerup', 'pointercancel']) sheet.addEventListener(end, () => { if (now) { now = null; paint(); } });
  redraw();
  paint();
}

function mountCamera(body, ctx) {
  let stream = null; let turn = 0; let last = null; // turn: a camera that comes after it was switched off again is let go at once
  const video = h('video', { autoplay: true, playsinline: true, onloadeddata: () => { shutter.hidden = false; } });
  video.muted = true;
  const word = nothing('');
  const box = h('div', { class: 'cros-cam' });
  const shutter = h('button', { class: 'cros-shot', type: 'button', title: 'Take photo', 'aria-label': 'Take photo', hidden: true, onclick: () => {
    const c = h('canvas', { width: video.videoWidth, height: video.videoHeight }); const g = c.getContext('2d');
    if (get('mirror')) { g.translate(c.width, 0); g.scale(-1, 1); }
    g.drawImage(video, 0, 0);
    const t = new Date();
    last = add(`IMG_${new Date(t - t.getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '_')}.jpg`, 'image/jpeg', shot(c, 'image/jpeg'), 'Camera');
    fill(gallery, h('img', { src: urlOf(last), alt: '' }));
    box.classList.remove('flash'); void box.offsetWidth; box.classList.add('flash');
  } });
  const gallery = button('Go to gallery', 'image', () => launch('Gallery', last?.id));
  const mirror = button('Mirror', line('M12 3v18M8 7 3 17h5zM16 7l5 10h-5z'));
  mirror.dataset.k = 'mirror';
  box.append(video, word, h('div', { class: 'cros-cam-bar' }, mirror, shutter, gallery));
  body.append(box);
  const letGo = (s) => s?.getTracks().forEach((t) => t.stop());
  function off(...words) { turn += 1; letGo(stream); stream = null; video.srcObject = null; shutter.hidden = true; fill(word, ...words); }
  async function on() {
    if (stream) return;
    if (!get('camera')) { off('Camera access is blocked', wordy('Privacy controls', 'settings/controls')); return; }
    off('Starting the camera...');
    const mine = turn;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 } } });
      if (mine !== turn) { letGo(s); return; }
      stream = s; video.srcObject = s; fill(word);
    } catch { if (mine === turn) off('No camera is available', wordy('Try again', on)); }
  }
  return { onFocus: on, destroy: off, onHide: () => off('The camera is off', wordy('Turn on', on)), onTick: () => { if (stream && ctx.win.state.minimized) off(); }, onChange: (k) => { if (k === 'camera') { off(); on(); } } };
}

// ------------------------------------------------------------------ Calculator, Clock, Explore
function mountCalculator(body) {
  let sum = ''; let done = false; // done: what stands there is a result, and the next digit starts anew
  const out = h('output', { class: 'cros-calc-out' }, '0');
  function press(k) {
    if (k === '=') {
      try { sum = fmt(evaluate(sum || '0')); done = true; out.textContent = sum; } catch { out.textContent = 'Error'; }
      return;
    }
    sum = k === 'C' ? '' : k === '⌫' ? (done ? '' : sum.slice(0, -1)) : done && /[\d.(]/.test(k) ? k : sum + k;
    done = false;
    out.textContent = sum || '0';
  }
  body.append(h('div', { class: 'cros-calc' }, h('div', { class: 'cros-calc-top' }, out, button('Backspace', 'arrow-left', () => press('⌫'))), h('div', { class: 'cros-calc-keys' }, [...'C()÷789×456−123+0.%='].map((k) => h('button', { type: 'button', onclick: () => press(k) }, k)))));
  const KEYS = { '*': '×', x: '×', '/': '÷', '-': '−', Enter: '=', Backspace: '⌫', Escape: 'C', Delete: 'C', c: 'C', ',': '.' };
  return { onKey(e) { const k = KEYS[e.key] || e.key; if (e.ctrlKey || e.altKey || k.length > 1 || !'C()÷789×456−123+0.%=⌫^'.includes(k)) return; e.preventDefault(); press(k); } };
}

// The timer and the stopwatch go on while their window is closed: these are points in time.
const timer = { end: 0, left: 0, minutes: 5, seconds: 0 };
const watch = { since: 0, before: 0, laps: [] };
const two = (n) => String(Math.floor(n)).padStart(2, '0');
const passed = () => watch.before + (watch.since && Date.now() - watch.since);
const exact = (ms) => `${two(ms / 60000)}:${two((ms / 1000) % 60)}.${two((ms % 1000) / 10)}`;
const CITIES = [['New York', 'America/New_York'], ['London', 'Europe/London'], ['Tokyo', 'Asia/Tokyo'], ['Sydney', 'Australia/Sydney']];
for (const [city, timeZone] of CITIES) says[city] = () => new Date().toLocaleTimeString([], { timeZone, hour: 'numeric', minute: '2-digit', hour12: !get('h24') });
says.today = () => new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });

function mountClock(body) {
  let tab = timer.end || timer.left ? 'Timer' : watch.since || watch.before ? 'Stopwatch' : 'Clock';
  const side = h('nav', { class: 'cros-side' }, [['Clock', 'clock'], ['Timer', 'bell'], ['Stopwatch', 'history']].map(([name, ico]) => h('button', { type: 'button', title: name, onclick: () => { tab = name; paint(); } }, icon(ico), h('span', {}, name))));
  const box = h('div', { class: 'cros-clock' });
  const face = h('div', { class: 'cros-face', 'data-live': true });
  body.append(h('div', { class: 'cros-two' }, side, h('div', { class: 'cros-main' }, box)));
  function live() {
    const left = Math.ceil((timer.end ? Math.max(0, timer.end - Date.now()) : timer.left) / 1000);
    const text = tab === 'Clock' ? new Date().toLocaleTimeString([], { hour12: !get('h24') }) : tab === 'Timer' ? `${two(left / 60)}:${two(left % 60)}` : exact(passed());
    if (face.textContent !== text) face.textContent = text;
  }
  const does = (name, run, quiet) => wordy(name, () => { run(); paint(); }, quiet);
  const field = (name, k) => h('label', { class: 'cros-sub' }, h('input', { class: 'cros-field', type: 'number', min: 0, max: 99, value: timer[k], 'aria-label': name, oninput: (e) => { timer[k] = Math.max(0, Number(e.target.value) || 0); } }), name);
  function paint() {
    for (const b of side.children) current(b, b.title === tab);
    live();
    if (tab === 'Clock') fill(box, face, h('span', { 'data-say': 'today' }), h('div', { class: 'cros-card' }, CITIES.map(([city]) => h('div', { class: 'cros-row' }, h('span', { class: 'cros-row-text' }, city), h('span', { 'data-say': city })))));
    else if (tab === 'Stopwatch') fill(box, face, h('div', { class: 'cros-acts' },
      watch.since ? [does('Stop', () => { watch.before = passed(); watch.since = 0; }), does('Lap', () => watch.laps.unshift(passed()), true)] : [does('Start', () => { watch.since = Date.now(); }), watch.before > 0 && does('Reset', () => { watch.before = 0; watch.laps = []; }, true)]),
    h('div', { class: 'cros-laps' }, watch.laps.map((ms, i) => h('span', {}, `Lap ${watch.laps.length - i}  ${exact(ms)}`))));
    else if (timer.end || timer.left) fill(box, face, h('div', { class: 'cros-acts' }, timer.end ? does('Pause', () => { timer.left = Math.max(1, timer.end - Date.now()); timer.end = 0; }) : does('Resume', () => { timer.end = Date.now() + timer.left; timer.left = 0; }), does('Cancel', () => { timer.end = timer.left = 0; }, true)));
    else fill(box, h('div', { class: 'cros-fields' }, field('Minutes', 'minutes'), field('Seconds', 'seconds')), h('div', { class: 'cros-acts' }, does('Start', () => { timer.end = Date.now() + (timer.minutes * 60 + timer.seconds) * 1000; })));
    refresh();
  }
  paint();
  const beat = setInterval(() => { if (root.isConnected) live(); }, 47);
  return { destroy: () => clearInterval(beat), onTimer: paint };
}

let sound;
/** The timer's sound, as loud as Volume says. */
function ring() {
  if (get('mute')) return;
  sound ||= new AudioContext();
  sound.resume();
  for (let i = 0; i < 6; i++) {
    const tone = sound.createOscillator(); const gain = sound.createGain(); const t = sound.currentTime + i * 0.25;
    tone.frequency.value = i % 2 ? 1175 : 880;
    gain.gain.setValueAtTime((get('volume') / 100) * 0.4, t); gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    tone.connect(gain).connect(sound.destination);
    tone.start(t); tone.stop(t + 0.2);
  }
}

const TRY = [['palette', 'Personalize your Chromebook', 'Change your wallpaper and theme', 'settings/style'], ['camera', 'Take a photo', 'It is kept in Gallery and Files', 'app/Camera'], ['moon', 'Stay on task with Focus', 'Set a timer and turn on Do Not Disturb', 'qs/focus'], ['note', 'Write it down', 'Text saves plain text files', 'app/Text'], ['edit', 'Draw something', 'Pens, markers and colors in Canvas', 'app/Canvas'], ['columns', 'Split your screen', 'Alt + [ and Alt + ] dock a window', 'app/Explore/keys']];
const HELP = [['help', 'Chromebook Help', 'Articles from Google', 'https://support.google.com/chromebook/'], ['shield', 'Managed by your administrator', 'See which settings are blocked', 'settings/managed'], ['info', 'About ChromeOS', 'Version and diagnostics', 'settings/about']];
const KEYS = [['Open an app on the shelf', 'Alt', '1 to 8'], ['Open the last app on the shelf', 'Alt', '9'], ['Open or close Quick Settings', 'Alt', 'Shift', 'S'], ['Open or close notifications', 'Alt', 'Shift', 'N'], ['Dock a window on the left', 'Alt', '['], ['Dock a window on the right', 'Alt', ']'], ['Maximize or restore a window', 'Alt', '='], ['Minimize a window', 'Alt', '-'], ['Save in Text', 'Ctrl', 'S'], ['Close a menu or a panel', 'Esc']];

function mountExplore(body, ctx, part) {
  const PARTS = { discover: ['Discover', 'compass', TRY], keys: ['Keyboard shortcuts', 'keyboard'], help: ['Help', 'help', HELP] };
  const side = h('nav', { class: 'cros-side' }, Object.entries(PARTS).map(([id, [name, ico]]) => h('button', { type: 'button', title: name, onclick: () => show(id) }, icon(ico), h('span', {}, name))));
  const main = h('div', { class: 'cros-main' });
  body.append(h('div', { class: 'cros-two' }, side, main));
  let now;
  function show(id) {
    now = PARTS[id] ? id : 'discover';
    const [name, , tiles] = PARTS[now];
    for (const b of side.children) current(b, b.title === name);
    fill(main, h('div', { class: 'cros-tools' }, h('h2', {}, name)), tiles
      ? h('div', { class: 'cros-tiles2' }, tiles.map(([ico, title, words, where]) => h('button', { type: 'button', 'data-go': where }, icon(ico), h('b', {}, title), h('span', { class: 'cros-sub' }, words))))
      : h('div', { class: 'cros-card' }, KEYS.map(([what, ...keys]) => h('div', { class: 'cros-row' }, h('span', { class: 'cros-row-text' }, what), h('span', {}, keys.flatMap((k, i) => [i > 0 && ' + ', h('kbd', {}, k)]))))));
  }
  show(part);
  return { show, getState: () => now };
}

// ------------------------------------------------------------------ windows
const MAKE = { // how an app fills its window, and that window's size
  Files: [mountFiles, 960, 600], Text: [mountText, 820, 560], Camera: [mountCamera, 760, 560], Settings: [mountSettings, 1040, 680], Calculator: [mountCalculator, 320, 480],
  Gallery: [mountGallery, 900, 620], Canvas: [mountCanvas, 960, 640], Clock: [mountClock, 640, 480], Explore: [mountExplore, 920, 600],
};
const before = local.get('cros.windows', []) || []; // the windows of the last time
const remember = debounce(() => { if (get('restore') === 'no') local.remove('cros.windows'); else local.set('cros.windows', wm.snapshot()); }, 400);

function openWindow(name, part, { x, y, w, h: tall, maximized } = {}) {
  const [make, width, height] = MAKE[name]; const { right, bottom } = wm.getBounds(); const step = (wm.list.length % 5) * 24;
  const win = wm.open({ appId: name, title: name, icon: APPS.find((a) => a[0] === name)[1], size: [w || width, tall || height], minSize: [300, 240], x: x ?? Math.max(0, (right - width) / 2 + step), y: y ?? Math.max(0, (bottom - height) / 2 + step), maximized, mount: (body, ctx) => make(body, ctx, part) });
  for (const b of win.el.querySelectorAll('[data-tip]')) { b.title = b.dataset.tip; b.removeAttribute('data-tip'); }
  return win;
}
/** Brings an app to the front, at `part` of it, and starts it first when it does not run. `toggle`: puts it away when it is in front. */
function launch(name, part, toggle) {
  const win = wm.byApp(name)[0];
  if (!win) { if (MAKE[name]) openWindow(name, part); return; }
  if (toggle) wm.toggle(win.id); else wm.focus(win.id);
  if (part) win.app?.show?.(part);
}
function reopen() {
  for (const w of before.splice(0)) if (MAKE[w.appId] && w.appId !== 'Camera' && !wm.byApp(w.appId).length) { const win = openWindow(w.appId, w.app, w); if (w.minimized) wm.minimize(win.id); } // the camera never starts by itself
}

// ------------------------------------------------------------------ Focus, and what this Chromebook says
let page = ''; // the open page of Quick Settings
function tray(id) {
  setPanel('qs');
  page = id;
  trayPage(TRAY[id][0], ...trayCards(id));
  refresh();
}
/** Do Not Disturb for as long as Focus lasts. When it was on before, it stays on. */
function hush(on) {
  if (on ? !get('dnd') : get('hushed')) { set('hushed', on); set('dnd', on); }
}
function focus(to) {
  const long = Math.min(300, Math.max(1, Number(get('minutes')) || 25)) * 60000;
  if (to === 'more') set('focus', get('focus') + 600000);
  else if (get('focus')) {
    set('focus', 0);
    hush(false);
    if (to === 'done') note('System', 'Great job!', 'You can add more time, or end your focus session', 'qs/focus');
  } else {
    if (get('focusDnd')) hush(true);
    set('focus', Date.now() + long);
  }
  if (page === 'focus' && !root.querySelector('.cros-qs-page').hidden) tray('focus');
}

const caption = h('div', { class: 'cros-caption', 'data-live': true, hidden: true });
let captionTimer;
window.speechSynthesis?.getVoices(); // the browser takes a moment to list them
/**
 * Written down while Live Caption is on, and read aloud while ChromeVox is: by a voice on this device, because an online one would send the
 * names of files to its maker. When there is none, the words are written down.
 */
function say(words) {
  const voice = get('speak') && window.speechSynthesis?.getVoices().filter((v) => v.localService).sort((a, b) => b.lang.startsWith('en') - a.lang.startsWith('en') || b.default - a.default)[0];
  if (get('caption') || (get('speak') && !voice)) { caption.textContent = words; caption.hidden = false; clearTimeout(captionTimer); captionTimer = setTimeout(() => { caption.hidden = true; }, 4000); }
  if (!voice) return;
  const it = new SpeechSynthesisUtterance(words);
  it.voice = voice;
  it.volume = get('mute') ? 0 : get('volume') / 100;
  speechSynthesis.cancel();
  speechSynthesis.speak(it);
}

// ------------------------------------------------------------------ for the screen (../core/cros-screen.js)
export const running = () => [...new Set(wm.list.map((w) => w.appId))];
export const front = () => wm.active?.appId;
export const close = (name) => wm.byApp(name).forEach((w) => wm.close(w.id));
export function closeAll() {
  wm.activeId = null; // or each one that closes brings the next to the front, and a camera on
  for (const w of wm.list) wm.close(w.id);
}
export function go(where, toggle) {
  const [kind, id, part] = where.split('/');
  if (kind === 'qs') tray(id);
  else if (kind === 'focus') focus(id);
  else if (kind === 'settings') launch('Settings', id);
  else if (kind === 'file') openFile(files.get(id));
  else if (kind === 'windows') reopen();
  else launch(id, part, toggle);
}
/** For the launcher's search: [icon, name, what it is, where it opens]. */
export const find = (low) => [...newest().filter((f) => !f.trash && f.name.toLowerCase().includes(low)).slice(0, 5).map((f) => [isPicture(f) ? 'image' : 'file-text', f.name, 'File', `file/${f.id}`]), ...findSettings(low).slice(0, 5)];
/** A key the screen has no use for itself. */
export function key(e) {
  const win = wm.active;
  if (!win || root.querySelector('[data-panel]:not([hidden]),.cros-modal')) return;
  const act = e.altKey && !e.ctrlKey && !e.shiftKey && { BracketLeft: () => wm.snap(win, 'left'), BracketRight: () => wm.snap(win, 'right'), Minus: () => wm.minimize(win.id), Equal: () => wm.maximize(win.id) }[e.code];
  if (act) { e.preventDefault(); act(); } else win.app?.onKey?.(e);
}
/** A setting has a new value. */
export function changed(k) {
  tell('onChange', k);
  if (k === 'zoom' || k === 'autohide') wm.refit();
  if (k === 'restore') remember();
  if (k === 'focusDnd' && get('focus')) hush(get(k));
  if (k === 'speak') { if (get('speak')) say('ChromeVox spoken feedback is ready'); else window.speechSynthesis?.cancel(); }
}
/** Every second while the screen is up. */
export function tick() {
  tell('onTick');
  if (get('focus') && Date.now() >= get('focus')) focus('done');
  if (timer.end && Date.now() >= timer.end) { timer.end = 0; tell('onTimer'); note('Clock', "Time's up", clock(new Date()), 'app/Clock'); say("Time's up"); ring(); }
}
/** The page is back: nothing here may be heard, or look through the camera. */
export function hide() {
  tell('onHide');
  for (const m of root.querySelectorAll('.cros-view video')) m.pause();
  window.speechSynthesis?.cancel();
}

export function start(el) {
  root = el;
  const layer = root.querySelector('.cros-windows');
  root.append(h('style', {}, SETTINGS + CSS));
  root.querySelector('.cros-shelf').before(caption);
  let area = { left: 0, top: 0, right: 1280, bottom: 752 };
  wm = new WindowManager(layer, () => {
    if (layer.clientWidth) area = { left: 0, top: 0, right: layer.clientWidth, bottom: layer.clientHeight - (get('autohide') ? 0 : Math.round((48 * get('zoom')) / 100)) };
    return area; // the last one while the screen is away
  });
  wm.buttonFor = (name) => [...root.querySelectorAll('.cros-apps .cros-app')].find((b) => b.title === name);
  wm.on('change', () => { refresh(); remember(); });
  wm.on('focus', (win) => { const now = document.activeElement; if (now === win.el || !win.el.contains(now)) (win.el.querySelector('[data-first]') || win.el).focus({ preventScroll: true }); });
  wm.on('close', () => { if (!wm.active) root.focus({ preventScroll: true }); });
  new ResizeObserver(() => { if (layer.clientWidth) wm.refit(); }).observe(layer);
  addEventListener('pagehide', () => tell('onHide')); // the page goes away with the screen still up
  root.addEventListener('pointermove', (e) => { if (get('magnify')) root.style.setProperty('--at', `${(e.clientX / innerWidth) * 100}% ${(e.clientY / innerHeight) * 100}%`); });
  root.addEventListener('focusin', (e) => { if (get('speak') && !e.target.contains(e.relatedTarget)) say((e.target.getAttribute('aria-label') || e.target.title || e.target.textContent).slice(0, 200)); });
  root.addEventListener('wheel', (e) => { // Reverse scrolling
    if (!get('reverse') || e.ctrlKey) return;
    let box = e.target;
    while (box !== root && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
    if (box !== root) { e.preventDefault(); box.scrollTop -= e.deltaY; }
  }, { passive: false });
  store.entries().then((all) => {
    for (const [id, f] of all) if (!files.has(id)) files.set(id, f);
    tell('onFiles');
    root.querySelector('.cros-search').dispatchEvent(new Event('input')); // its hits may have been waiting for them
    if (before.length && get('restore') === 'always') reopen();
    else if (before.length && get('restore') === 'ask') note('System', 'Welcome Recap', 'Open your previous windows', 'windows/all');
  }, () => { /* this browser keeps nothing: they last as long as the tab */ });
}
