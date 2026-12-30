/* Home messages: post notes and photos that visitors see on the home screen, and manage what is there. */
import { h, timeAgo } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast, confirmDialog, promptDialog } from '../core/ui.js';

const ROLE = { owner: 'Owner', coowner: 'Co-owner', admin: 'Admin', team: 'Team' };
const MAX_SIDE = 1600;

/** Shrinks a photo and removes its hidden data (such as the GPS location phones add). Animated GIFs are left as they are. */
export async function preparePhoto(file) {
  if (file.type === 'image/gif') return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.86));
  if (blob?.type === 'image/webp') return blob;
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
}

export async function messagesView(call, done) {
  const { messages, enabled } = await call('/messages');
  const text = h('textarea', { class: 'input', rows: 3, maxlength: 280, placeholder: 'Say something to everyone (280 characters). With a photo, this is the caption.', 'aria-label': 'Message' });
  const left = h('span', { class: 'dim' }, '280 left');
  text.addEventListener('input', () => { left.textContent = `${280 - text.value.length} left`; });
  const preview = h('div', { class: 'msg-preview', hidden: true });
  let photo = null;
  const clearPhoto = () => { photo = null; preview.hidden = true; preview.replaceChildren(); };
  const file = h('input', { type: 'file', hidden: true, accept: 'image/png,image/jpeg,image/webp,image/gif', 'aria-label': 'Choose a photo', onchange: async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    try {
      const out = await preparePhoto(f);
      if (!out || out.size > 4 * 1024 * 1024) { toast('That photo is too large', { body: 'The limit is 4 MB.', type: 'err' }); return; }
      photo = out;
      const url = URL.createObjectURL(out);
      preview.replaceChildren(h('img', { src: url, alt: 'Photo to post', onload: () => URL.revokeObjectURL(url) }), h('button', { class: 'btn btn-sm', type: 'button', onclick: clearPhoto }, icon('x'), 'Remove'));
      preview.hidden = false;
    } catch { toast('That file could not be read as an image', { type: 'err' }); }
  } });
  const post = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    const words = text.value.trim();
    if (!words && !photo) { toast('Write something or add a photo', { type: 'warn', timeout: 2200 }); return; }
    post.disabled = true;
    try {
      if (photo) await call(`/messages/photo?text=${encodeURIComponent(words)}`, { method: 'POST', body: photo, headers: { 'Content-Type': photo.type }, timeout: 45000 });
      else await call('/messages', { method: 'POST', body: { text: words } });
      done(Promise.resolve(), 'Posted to the home screen');
    } catch (e) { toast('Could not post', { body: e.message, type: 'err' }); post.disabled = false; }
  } }, icon('send'), 'Post');

  const item = (m) => h('article', { class: 'msg-item card', 'data-id': m.id },
    m.photo ? h('img', { src: m.photo, alt: `Photo from ${m.by.name}`, loading: 'lazy' }) : null,
    m.text ? h('p', { class: 'msg-text' }, m.text) : null,
    h('div', { class: 'msg-meta' }, h('span', { class: 'chip' }, ROLE[m.by.role] || 'Staff'), h('span', { class: 'dim' }, h('span', { translate: 'no' }, m.by.name), ` · ${timeAgo(m.at)}`)),
    m.canEdit ? h('div', { class: 'row-actions' },
      h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => {
        const v = await promptDialog({ title: 'Edit message', value: m.text, okText: 'Save', validate: (x) => (x.trim() || m.photo ? (x.length > 280 ? 'Keep it to 280 characters.' : null) : 'Write something.') });
        if (v !== null) done(call(`/messages/${m.id}`, { method: 'PATCH', body: { text: v } }), 'Saved');
      } }, 'Edit'),
      h('button', { class: 'btn btn-sm btn-danger', type: 'button', onclick: async () => { if (await confirmDialog({ title: 'Delete this message?', body: m.text ? h('p', { class: 'muted', translate: 'no' }, m.text) : 'This photo', confirmText: 'Delete', danger: true })) done(call(`/messages/${m.id}`, { method: 'DELETE' }), 'Deleted'); } }, 'Delete')) : null);

  return h('div', {},
    enabled ? null : h('div', { class: 'notice warn' }, icon('alert'), h('div', {}, 'Home messages are turned off in Site controls, so visitors do not see these right now.')),
    h('section', { class: 'adm-section card stack-sm' }, h('h2', {}, 'New message'), text, preview, h('div', { class: 'row', style: { gap: '.5rem', flexWrap: 'wrap' } }, post, h('button', { class: 'btn', type: 'button', onclick: () => file.click() }, icon('image'), 'Add photo'), file, left),
      h('p', { class: 'dim' }, 'Everyone on the site can see what you post. Photos are shrunk and their hidden location data is removed first.')),
    h('section', { class: 'adm-section' }, h('h2', {}, `On the home screen (${messages.length})`), messages.length ? h('div', { class: 'msg-grid' }, messages.map(item)) : h('p', { class: 'dim' }, 'Nothing yet.')));
}
