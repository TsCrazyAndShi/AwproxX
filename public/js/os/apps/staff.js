/* Staff panel app: the Owner, Co-owner or Admin panel (the /admin console, role-aware) in a window.
 * The owner's Admin apps hub opens other panels and tools here as separate windows. */
import { h } from '../../core/dom.js';

const PANEL_NAMES = { admin: 'Admin Panel', coowner: 'Co-owner Panel' };
const TOOL_NAMES = { abuse: 'Admin Abuse', messages: 'Home Messages', broadcast: 'Broadcast', audit: 'Audit Log', users: 'Users', reports: 'Reports', updates: 'Updates', staff: 'Staff and Roles', site: 'Site Controls', tags: 'User Tags', keys: 'API Keys', server: 'Server' };

export function mount(body, ctx) {
  const as = ['admin', 'coowner'].includes(ctx.args?.as) ? ctx.args.as : '';
  const view = /^[a-z]{1,16}$/.test(ctx.args?.view || '') ? ctx.args.view : '';
  const q = new URLSearchParams({ embed: '1' });
  if (as) q.set('as', as);
  const frame = h('iframe', { class: 'app-frame', src: `/admin?${q}${view ? `#${view}` : ''}`, title: 'Staff panel', loading: 'eager', allow: 'clipboard-write' });
  body.append(frame);
  const name = PANEL_NAMES[as] || TOOL_NAMES[view];
  if (name) ctx.setTitle?.(name);
  const onMessage = (e) => {
    if (e.origin !== location.origin || e.source !== frame.contentWindow) return;
    // The console's "Update log" links: the public log opens as the OS's Updates window.
    if (e.data?.type === 'awx:open-app' && e.data.app === 'updates') { ctx.os.desktop.launch('updates'); return; }
    if (e.data?.type !== 'awx:open-staff') return;
    const { as: nextAs = '', view: nextView = '' } = e.data;
    if (typeof nextAs !== 'string' || typeof nextView !== 'string') return;
    ctx.os.desktop.launch('staff', { as: nextAs, view: nextView }, { fresh: true });
  };
  window.addEventListener('message', onMessage);
  return {
    destroy() { window.removeEventListener('message', onMessage); frame.src = 'about:blank'; },
    onFocus() { try { frame.contentWindow?.focus(); } catch { /* ignore */ } },
    getState: () => ({ as, view }),
  };
}
