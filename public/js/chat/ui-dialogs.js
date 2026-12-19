/* Messenger dialogs: report, and start a chat or group. */
import { h, mount, debounce } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { modal, toast } from '../core/ui.js';
import { avatarEl, userTags } from '../ui/account.js';

const REASONS = [['spam', 'Spam'], ['harassment', 'Harassment or bullying'], ['inappropriate', 'Inappropriate content'], ['other', 'Something else']];

export function reportDialog(chat, target) {
  const sel = h('select', { class: 'select', 'aria-label': 'Reason' }, REASONS.map(([v, l]) => h('option', { value: v }, l)));
  const details = h('textarea', { class: 'textarea', maxlength: 500, placeholder: 'Anything else the moderators should know? (optional)' });
  return modal(h('div', { class: 'stack-sm' }, h('p', { class: 'muted' }, "Reports go to this server's moderators. They can see the reported message and the conversation it is in."), sel, details), {
    title: 'Report',
    actions: [{ label: 'Cancel' }, { label: 'Send report', primary: true, onClick: async () => {
      try { await chat.report({ ...target, reason: sel.value, details: details.value }); toast('Report sent', { body: 'Thank you. A moderator will review it.', type: 'ok' }); } catch (e) { toast('Could not send the report', { body: e.message, type: 'err' }); return false; }
      return undefined;
    } }],
  });
}

export function personRow(u, right) {
  return h('div', { class: 'person' }, avatarEl(u, { size: 'sm' }), h('div', { class: 'grow' }, h('strong', {}, u.displayName, userTags(u)), h('div', { class: 'dim' }, `@${u.username}`)), right);
}

/** Search for people. `onPick(user)` is called when one is chosen. */
export function peoplePicker(chat, { onPick, exclude = new Set() }) {
  const results = h('div', { class: 'people-results' });
  const input = h('input', { class: 'input', type: 'search', placeholder: 'Search by name or username (2 letters or more)', 'aria-label': 'Search people', autocomplete: 'off' });
  const run = debounce(async () => {
    const q = input.value.trim();
    if (q.length < 2) { mount(results, h('p', { class: 'dim' }, 'Type at least two letters.')); return; }
    try {
      const users = (await chat.searchUsers(q)).filter((u) => !exclude.has(u.id));
      mount(results, users.length ? users.map((u) => h('button', { class: 'person pick', type: 'button', onclick: () => onPick(u) }, avatarEl(u, { size: 'sm' }), h('div', { class: 'grow' }, h('strong', {}, u.displayName, userTags(u)), h('div', { class: 'dim' }, `@${u.username}`)), icon('plus'))) : h('p', { class: 'dim' }, 'Nobody found. Guests cannot be messaged.'));
    } catch (e) { mount(results, h('p', { class: 'error-text' }, e.message)); }
  }, 250);
  input.addEventListener('input', run);
  mount(results, h('p', { class: 'dim' }, 'Type at least two letters.'));
  return { el: h('div', { class: 'stack-sm' }, input, results), input };
}

/** Starts a direct message or a group. Resolves with a conversation id, or null. */
export function newChatDialog(chat) {
  return new Promise((resolve) => {
    let group = false; const picked = new Map();
    const name = h('input', { class: 'input', maxlength: 60, placeholder: 'Group name', 'aria-label': 'Group name' });
    const chosen = h('div', { class: 'chips' });
    const body = h('div', { class: 'stack-sm' });
    const paintChosen = () => mount(chosen, [...picked.values()].map((u) => h('button', { class: 'chip', type: 'button', 'aria-label': `Remove ${u.displayName}`, onclick: () => { picked.delete(u.id); paintChosen(); } }, `${u.displayName} ✕`)));
    const picker = peoplePicker(chat, { onPick: async (u) => {
      if (!group) { try { const id = await chat.openDm(u.id); dlg.close(); resolve(id); } catch (e) { toast('Could not start the chat', { body: e.message, type: 'err' }); } return; }
      picked.set(u.id, u); paintChosen();
    } });
    const paint = () => mount(body, group ? [name, chosen] : null, picker.el);
    const set = (g, e) => { group = g; mode.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); paint(); };
    const mode = h('div', { class: 'segmented' }, h('button', { type: 'button', 'aria-pressed': 'true', onclick: (e) => set(false, e) }, 'Message'), h('button', { type: 'button', 'aria-pressed': 'false', onclick: (e) => set(true, e) }, 'New group'));
    paint();
    const dlg = modal(h('div', { class: 'stack-sm' }, mode, body), { title: 'New conversation', actions: [{ label: 'Cancel' }, { label: 'Create group', primary: true, onClick: async () => {
      if (!group) { toast('Pick a person to message', { type: 'info' }); return false; }
      if (!name.value.trim() || !picked.size) { toast('Add a name and at least one person', { type: 'warn' }); return false; }
      try { resolve(await chat.createGroup(name.value.trim(), [...picked.keys()])); } catch (e) { toast('Could not create the group', { body: e.message, type: 'err' }); return false; }
      return undefined;
    } }] });
    dlg.closed.then(() => resolve(null));
  });
}
