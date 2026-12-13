/* Owner screens: Site controls and the Admin apps hub (the owner's way into every other staff app). */
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast, toggle } from '../core/ui.js';
import { PANELS } from './menu.js';

const section = (title, ...body) => h('section', { class: 'adm-section' }, h('h2', {}, title), ...body);

const SWITCHES = [
  ['signups', 'Sign-ups', 'New accounts can be created.'],
  ['guests', 'Guest sessions', 'People can try account features as a guest.'],
  ['ai', 'AI', 'The AI app and page work.'],
  ['messages', 'Home messages', 'Staff messages show on the home screen.'],
  ['effects', 'Admin events', 'Staff can run screen effects. Turning this off ends any that are running.'],
  ['maintenance', 'Maintenance mode', 'Everyone except staff sees a "back soon" page and the proxy stops for them. The landing page and this console stay up.'],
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

const TOOLS = [['users', 'users', 'Users'], ['abuse', 'zap', 'Admin abuse'], ['messages', 'message', 'Home messages'], ['broadcast', 'send', 'Broadcast'], ['reports', 'flag', 'Reports'], ['updates', 'bell', 'Updates'], ['staff', 'shield-check', 'Staff and roles'], ['audit', 'list', 'Audit log'], ['site', 'sliders', 'Site controls'], ['server', 'server', 'Server']];

export function appsView(_call, _done, ctx) {
  const tile = (label, ic, sub, as, view, colors) => h('button', { class: 'adm-app', type: 'button', 'data-open': `${as}:${view}`, onclick: () => ctx.open(as, view) },
    h('span', { class: 'adm-tile', style: colors ? { background: `linear-gradient(145deg, ${colors[0]}, ${colors[1]})` } : null }, icon(ic)), h('strong', {}, label), sub ? h('span', { class: 'dim' }, sub) : null);
  return h('div', {},
    section('Panels', h('div', { class: 'adm-apps' }, tile(PANELS.admin.title, 'shield-check', 'Exactly what admins see', 'admin', 'overview', PANELS.admin.colors), tile(PANELS.coowner.title, 'shield-check', 'Exactly what co-owners see', 'coowner', 'overview', PANELS.coowner.colors))),
    section('Tools', h('div', { class: 'adm-apps' }, TOOLS.map(([view, ic, label]) => tile(label, ic, '', '', view)))),
    h('p', { class: 'dim' }, ctx.embedded ? 'Each one opens in its own window.' : 'Each one opens here. In the OS they open in their own windows.'));
}
