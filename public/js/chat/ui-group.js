/* Group settings: rename, members, roles and who may do what. */
import { h, mount } from '../core/dom.js';
import { modal, toast, confirmDialog } from '../core/ui.js';
import { personRow, peoplePicker } from './ui-dialogs.js';

const fail = (what) => (e) => toast(what, { body: e.message, type: 'err' });

export function groupDialog(chat, convId) {
  const first = chat.convs.get(convId);
  if (!first) return;
  const box = h('div', { class: 'stack-sm' });
  const paint = () => {
    const c = chat.convs.get(convId);
    if (!c) { dlg.close(); return; }
    const admin = c.role !== 'member';
    const perm = (key, label) => h('label', { class: 'row' }, h('span', { class: 'grow' }, label),
      h('select', { class: 'select', disabled: !admin, 'aria-label': label, onchange: (e) => chat.setPerms(convId, { [key]: e.target.value }).catch(fail('Could not change')) },
        [['all', 'Everyone'], ['admins', 'Admins only']].map(([v, l]) => h('option', { value: v, selected: c.perms?.[key] === v }, l))));
    const memberRow = (m) => personRow(m.user || { displayName: 'Unknown', username: '?' }, h('div', { class: 'row' }, h('span', { class: 'chip' }, m.role),
      admin && m.userId !== chat.me.id ? [
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => chat.setRole(convId, m.userId, m.role === 'member' ? 'admin' : 'member').catch(fail('Could not change role')) }, m.role === 'member' ? 'Make admin' : 'Remove admin'),
        h('button', { class: 'btn btn-sm btn-danger', type: 'button', onclick: () => chat.removeMember(convId, m.userId).catch(fail('Could not remove')) }, 'Remove'),
      ] : null));
    mount(box,
      h('div', { class: 'row' },
        h('input', { class: 'input', id: 'grp-name', value: c.name, maxlength: 60, disabled: !admin && c.perms?.rename === 'admins', 'aria-label': 'Group name' }),
        h('button', { class: 'btn', type: 'button', onclick: () => chat.rename(convId, box.querySelector('#grp-name').value.trim()).then(() => toast('Renamed', { type: 'ok', timeout: 1500 })).catch(fail('Could not rename')) }, 'Rename')),
      h('div', { class: 'label' }, `${c.members.length} members`),
      c.members.map(memberRow),
      admin || c.perms?.add === 'all' ? h('div', {}, h('div', { class: 'label' }, 'Add people'), peoplePicker(chat, { exclude: new Set(c.members.map((m) => m.userId)), onPick: (u) => chat.addMembers(convId, [u.id]).then(() => toast(`${u.displayName} added`, { type: 'ok', timeout: 1800 })).catch(fail('Could not add')) }).el) : null,
      h('div', { class: 'label' }, 'Who can'), perm('send', 'Send messages'), perm('add', 'Add people'), perm('call', 'Start calls'), perm('rename', 'Rename the group'),
      h('button', { class: 'btn btn-danger', type: 'button', onclick: async () => { if (await confirmDialog({ title: 'Leave this group?', confirmText: 'Leave', danger: true })) { await chat.removeMember(convId, chat.me.id).catch(fail('Could not leave')); dlg.close(); } } }, 'Leave group'));
  };
  const dlg = modal(box, { title: first.name, actions: [{ label: 'Done', primary: true }], width: '34rem' });
  const off = chat.on('change', paint);
  dlg.closed.then(off);
  paint();
}
