/* The "Manage" dialog for one person: sign out, warn, mute, reset link, name tags and private staff notes. */
import { h, timeAgo, copyText } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { modal, toast, promptDialog } from '../core/ui.js';
import { locale } from '../core/i18n.js';

export async function openUserTools(u, you, call, done) {
  const muted = Number(u.mutedUntil) > Date.now();
  const act = (label, fn, cls = '') => h('button', { class: `btn btn-sm ${cls}`, type: 'button', onclick: async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try { await fn(); } catch (err) { toast(`${label} failed`, { body: err.message, type: 'err' }); } finally { b.disabled = false; }
  } }, label);
  const linkBox = h('div', { class: 'stack-sm', hidden: true });
  const notes = h('div', { class: 'stack-sm' });
  const tagBox = h('div', { class: 'um-tools' });

  /** Name tags from the owner's list (server/user-tags.js): ticking one gives it at once, up to the limit. */
  async function paintTags() {
    const { tags, colors, perUser } = await call('/tags');
    const have = new Set((u.tags || []).map((t) => t.id));
    const boxes = tags.map((t) => h('input', { type: 'checkbox', value: t.id, checked: have.has(t.id), onchange: save }));
    const limit = () => { const full = boxes.filter((b) => b.checked).length >= perUser; boxes.forEach((b) => { b.disabled = full && !b.checked; }); };
    async function save() {
      limit();
      try {
        u.tags = (await call(`/users/${u.id}/tags`, { method: 'PUT', body: { tags: boxes.filter((b) => b.checked).map((b) => b.value) } })).tags;
        done(Promise.resolve(), 'Tags saved');
      } catch (err) { toast('Could not change the tags', { body: err.message, type: 'err' }); paintTags(); }
    }
    tagBox.replaceChildren(...(tags.length
      ? tags.map((t, i) => { const [light, dark] = colors[t.color] || colors.gray; return h('label', { class: 'um-tag' }, boxes[i], h('span', { class: 'utag', style: { '--tag': light, '--tag-dark': dark } }, t.name)); })
      : [h('p', { class: 'dim' }, you.role === 'owner' ? 'No tags yet. Make them on User tags.' : 'No tags yet: the owner makes them.')]));
    limit();
  }
  const noteInput = h('textarea', { class: 'input', rows: 2, maxlength: 500, placeholder: 'Only staff can read notes.', 'aria-label': 'New staff note' });

  async function paintNotes() {
    const r = await call(`/users/${u.id}/notes`);
    notes.replaceChildren(...(r.notes.length ? r.notes.map((n) => h('div', { class: 'um-note' }, n.text, h('div', { class: 'dim', style: { fontSize: '.75rem' } }, `${n.by} · ${timeAgo(n.at)} `, (n.mine || you.rank >= 2) ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => { await call(`/notes/${n.id}`, { method: 'DELETE' }); paintNotes(); } }, 'Delete') : null))) : [h('p', { class: 'dim' }, 'No notes yet.')]));
  }

  const tools = u.manageable ? h('div', { class: 'um-tools' },
    act('Sign out everywhere', async () => { await call(`/users/${u.id}/kick`, { method: 'POST', body: {} }); toast('Signed out', { type: 'ok', timeout: 1600 }); }),
    act('Warn', async () => {
      const text = await promptDialog({ title: `Warn ${u.username}`, label: 'They see this the next time a page is open.', okText: 'Send', validate: (v) => (v.trim().length < 3 ? 'Write a little more.' : v.length > 300 ? 'Keep it to 300 characters.' : null) });
      if (text === null) return;
      const r = await call(`/users/${u.id}/warn`, { method: 'POST', body: { text } });
      toast(r.delivered ? 'Warning delivered' : 'Saved: they will see it when they come back', { type: 'ok' });
    }),
    u.isGuest ? null : muted
      ? act('Unmute', async () => { await call(`/users/${u.id}/mute`, { method: 'DELETE' }); m.close(); done(Promise.resolve(), 'Unmuted'); })
      : act('Mute 1 hour', async () => { await call(`/users/${u.id}/mute`, { method: 'POST', body: { minutes: 60 } }); m.close(); done(Promise.resolve(), 'Muted in Messenger for 1 hour'); }),
    u.isGuest || you.rank < 2 ? null : act('Password reset link', async () => {
      const r = await call(`/users/${u.id}/reset-link`, { method: 'POST', body: {} });
      const box = h('input', { class: 'input um-link', readonly: true, value: r.link, 'aria-label': 'Reset link' });
      linkBox.hidden = false;
      linkBox.replaceChildren(h('p', { class: 'dim' }, `Give this link to ${u.username} privately. It works once and expires in ${r.minutes} minutes. Anyone who has it can change the password.`), box, h('div', {}, h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => { await copyText(r.link); toast('Copied', { type: 'ok', timeout: 1200 }); } }, icon('copy'), 'Copy')));
    })) : h('p', { class: 'dim' }, 'You can only act on people ranked below you.');

  const m = modal(h('div', { class: 'stack-sm' },
    h('div', { class: 'dim' }, `@${u.username}${u.email ? ` · ${u.email}` : ''}${muted ? ` · muted until ${new Date(Number(u.mutedUntil)).toLocaleString(locale())}` : ''}`),
    tools, linkBox,
    ...(u.taggable ? [h('h3', {}, 'Tags'), tagBox] : []),
    h('h3', {}, 'Staff notes'), noteInput,
    h('div', {}, act('Add note', async () => { if (!noteInput.value.trim()) return; await call(`/users/${u.id}/notes`, { method: 'POST', body: { text: noteInput.value } }); noteInput.value = ''; await paintNotes(); })),
    notes), { title: `Manage ${u.displayName || u.username}`, width: 'min(34rem, 94vw)', actions: [{ label: 'Close' }] });
  paintNotes().catch(() => {});
  if (u.taggable) paintTags().catch((err) => tagBox.replaceChildren(h('p', { class: 'dim' }, `Could not load the tags: ${err.message}`)));
}
