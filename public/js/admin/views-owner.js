/* Owner screens: Site controls, User tags and the Admin apps hub (the owner's way into every other staff app). */
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast, toggle, confirmDialog } from '../core/ui.js';
import { PANELS } from './menu.js';

const section = (title, ...body) => h('section', { class: 'adm-section' }, h('h2', {}, title), ...body);

const SWITCHES = [
  ['signups', 'Sign-ups', 'New accounts can be created.'],
  ['guests', 'Guest sessions', 'People can try account features as a guest.'],
  ['ai', 'AI', 'The AI app and page work.'],
  ['messages', 'Home messages', 'Staff messages show on the home screen.'],
  ['effects', 'Admin events', 'Staff can run screen effects. Turning this off ends any that are running.'],
  ['maintenance', 'Maintenance mode', 'Everyone except staff sees a "Back soon" page instead of AWprox, and the proxy stops for them. XDS Global and this console stay up.'],
];

export async function siteView(call) {
  let { site, locked } = await call('/site');
  const root = h('div', {});
  const save = async (patch) => {
    try { ({ site, locked } = await call('/site', { method: 'PUT', body: patch })); toast('Saved', { type: 'ok', timeout: 1200 }); } catch (e) { toast('Could not change that', { body: e.message, type: 'err' }); }
    paint();
  };
  function paint() {
    const text = h('input', { class: 'input', maxlength: 200, placeholder: 'We are making some improvements. Please check back shortly.', value: site.maintenanceText || '', 'aria-label': 'Maintenance message', onchange: () => save({ maintenanceText: text.value }) });
    root.replaceChildren(
      section('Switches', h('div', { class: 'card stack-sm' }, SWITCHES.map(([k, label, about]) => h('div', { class: 'adm-switch', 'data-switch': k }, toggle({ checked: Boolean(site[k]), disabled: Boolean(locked[k]), label, onChange: (v) => save({ [k]: v }) }), h('div', { class: 'grow' }, h('strong', {}, label), h('div', { class: 'dim' }, locked[k] ? "Turned off in the server's .env file." : about)))))),
      section('Maintenance message', text),
      h('p', { class: 'dim' }, 'Changes apply at once, to everyone, and are kept after a restart.'));
  }
  paint();
  return root;
}

/** User tags: the owner's list of name tags, which co-owners and the owner give people in Users > Manage (server/user-tags.js). */
export async function tagsView(call) {
  const root = h('div', {});
  const save = async (request, message) => {
    try { await request; toast(message, { type: 'ok', timeout: 1200 }); } catch (e) { toast('Could not change that', { body: e.message, type: 'err' }); }
    await paint();
  };
  async function paint() {
    const { tags, colors, perUser } = await call('/tags');
    const pick = (value, label) => h('select', { class: 'input', 'aria-label': label }, Object.keys(colors).map((c) => h('option', { value: c, selected: c === value }, c[0].toUpperCase() + c.slice(1))));
    const chip = (t) => { const [light, dark] = colors[t.color] || colors.gray; return h('span', { class: 'utag', style: { '--tag': light, '--tag-dark': dark } }, t.name); };
    const row = (t) => {
      const name = h('input', { class: 'input', maxlength: 16, value: t.name, 'aria-label': `Name of the ${t.name} tag` });
      const color = pick(t.color, `Colour of the ${t.name} tag`);
      return h('div', { class: 'adm-tag', 'data-tag': t.id }, chip(t), name, color,
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => save(call(`/tags/${t.id}`, { method: 'PUT', body: { name: name.value, color: color.value } }), 'Saved') }, 'Save'),
        h('button', { class: 'btn btn-sm btn-danger', type: 'button', onclick: async () => { if (await confirmDialog({ title: `Delete the ${t.name} tag?`, body: 'It comes off everyone who has it.', confirmText: 'Delete', danger: true })) save(call(`/tags/${t.id}`, { method: 'DELETE' }), 'Deleted'); } }, 'Delete'));
    };
    const name = h('input', { class: 'input', maxlength: 16, placeholder: 'VIP', 'aria-label': 'New tag name' });
    const color = pick('blue', 'New tag colour');
    root.replaceChildren(
      section('Tags', tags.length ? h('div', { class: 'card stack-sm' }, tags.map(row)) : h('p', { class: 'dim' }, 'No tags yet. Make the first one below.')),
      section('New tag', h('form', { class: 'adm-tag', onsubmit: (e) => { e.preventDefault(); save(call('/tags', { method: 'POST', body: { name: name.value, color: color.value } }), 'Tag made'); } },
        name, color, h('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, 'Add'))),
      h('p', { class: 'dim' }, `You and the co-owners give these on Users (Manage) to people ranked below you and to yourselves, up to ${perUser} each. Renaming a tag changes it for everyone who has it.`));
  }
  await paint();
  return root;
}

const TOOLS = [['users', 'users', 'Users'], ['abuse', 'zap', 'Admin abuse'], ['messages', 'message', 'Home messages'], ['broadcast', 'send', 'Broadcast'], ['reports', 'flag', 'Reports'], ['updates', 'bell', 'Updates'], ['staff', 'shield-check', 'Staff and roles'], ['audit', 'list', 'Audit log'], ['site', 'sliders', 'Site controls'], ['tags', 'tag', 'User tags'], ['keys', 'key', 'API keys'], ['server', 'server', 'Server']];

export function appsView(_call, _done, ctx) {
  const tile = (label, ic, sub, as, view, colors) => h('button', { class: 'adm-app', type: 'button', 'data-open': `${as}:${view}`, onclick: () => ctx.open(as, view) },
    h('span', { class: 'adm-tile', style: colors ? { background: `linear-gradient(145deg, ${colors[0]}, ${colors[1]})` } : null }, icon(ic)), h('strong', {}, label), sub ? h('span', { class: 'dim' }, sub) : null);
  return h('div', {},
    section('Panels', h('div', { class: 'adm-apps' }, tile(PANELS.admin.title, 'shield-check', 'Exactly what admins see', 'admin', 'overview', PANELS.admin.colors), tile(PANELS.coowner.title, 'shield-check', 'Exactly what co-owners see', 'coowner', 'overview', PANELS.coowner.colors))),
    section('Tools', h('div', { class: 'adm-apps' }, TOOLS.map(([view, ic, label]) => tile(label, ic, '', '', view)))),
    h('p', { class: 'dim' }, ctx.embedded ? 'Each one opens in its own window.' : 'Each one opens here. In the OS they open in their own windows.'));
}
