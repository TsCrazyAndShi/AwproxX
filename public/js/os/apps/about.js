/* About / System: device information that is read from the real environment, not made up. */
import { h, mount, formatBytes } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { logoEl } from '../../core/brand.js';
import { auth } from '../../core/auth.js';
import { get } from '../../core/api.js';
import { toast, promptDialog, confirmDialog } from '../../core/ui.js';
import { runtime } from '../../proxy/runtime.js';
import { vfs } from '../vfs.js';
import { profile } from '../profile.js';

const OS_VERSION = '1.0.0';

export function mount_(body, ctx) {
  const root = h('div', { class: 'about' });
  body.append(root);
  const started = Date.now();

  async function paint() {
    const est = (await navigator.storage?.estimate?.().catch(() => null)) || null;
    let server = null;
    try { server = await get('/api/health', { timeout: 4000 }); } catch { /* offline */ }
    const vs = vfs.stats();
    const rows = [
      ['Device name', profile.data.deviceName],
      ['Profile', auth.user ? `${auth.user.displayName} (${auth.user.isGuest ? 'guest' : `@${auth.user.username}`})` : `${profile.data.displayName || 'Local user'} (local)`],
      ['AWprox OS', `${OS_VERSION}`],
      ['Server', server ? 'Online' : 'Not reachable'],
      ['Proxy', runtime.status === 'ready' ? `Connected via ${runtime.engine}${runtime.latencyMs != null ? ` (${runtime.latencyMs} ms)` : ''}` : runtime.status === 'idle' ? 'Not connected' : runtime.status],
      ['Accounts', auth.offline ? 'Unavailable' : auth.features.signups ? 'Sign-ups open' : 'Sign-ups closed'],
      ['Files', `${vs.files} file(s), ${formatBytes(vs.bytes)}${vfs.persistent ? '' : ' (not persistent: browser storage is blocked)'}`],
      ['Browser storage', est ? `${formatBytes(est.usage || 0)} of ${formatBytes(est.quota || 0)}` : 'Unknown'],
      ['Secure context', window.isSecureContext ? 'Yes' : 'No (service workers and calls need https)'],
      ['Screen', `${screen.width} x ${screen.height} @${window.devicePixelRatio}x`],
      ['Browser', navigator.userAgent.slice(0, 90)],
      ['Session time', `${Math.max(1, Math.round((Date.now() - started) / 60000))} min`],
    ];
    mount(root,
      h('div', { class: 'about-hero' }, logoEl(64), h('div', {}, h('h2', {}, 'AWprox OS'), h('div', { class: 'muted' }, 'A WebOS that runs in your browser.'))),
      h('dl', { class: 'kv about-kv' }, rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
      h('div', { class: 'row', style: { flexWrap: 'wrap' } },
        h('button', { class: 'btn', type: 'button', onclick: async () => { const n = await promptDialog({ title: 'Rename this device', value: profile.data.deviceName, validate: (v) => (/^[A-Za-z0-9-]{1,15}$/.test(v.trim()) ? null : 'Use 1-15 letters, numbers or dashes.') }); if (n) { profile.patch({ deviceName: n.trim() }); toast('Device renamed', { type: 'ok' }); paint(); } } }, icon('edit'), 'Rename device'),
        h('button', { class: 'btn', type: 'button', onclick: async () => { if (await confirmDialog({ title: 'Restart setup?', body: 'The setup wizard runs again. Your files, notes and bookmarks are kept.', confirmText: 'Restart setup' })) ctx.os.restartSetup(); } }, icon('refresh'), 'Restart setup'),
        h('button', { class: 'btn btn-danger', type: 'button', onclick: () => ctx.os.recovery() }, icon('shield'), 'Recovery mode')),
      h('p', { class: 'hint' }, 'AWprox X uses open-source proxy components: Scramjet, Ultraviolet, Rammerhead, Epoxy, libcurl.js, Wisp and Bare. Proxies do not guarantee anonymity.'));
  }
  paint();
  return { destroy() {} };
}

export { mount_ as mount };
