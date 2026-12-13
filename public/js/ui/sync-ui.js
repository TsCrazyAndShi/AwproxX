/* Settings panel for account sync: what syncs, when it last did, storage used, sync now, and delete the server copy. */
import { h, timeAgo, formatBytes } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { auth } from '../core/auth.js';
import { prefs } from '../core/prefs.js';
import { sync } from '../core/sync.js';
import { toast, toggle, confirmDialog } from '../core/ui.js';
import { openAuthDialog } from './account.js';
import { registerSettingRenderer } from './settings-panel.js';

export function syncPanel() {
  const root = h('div', { class: 'stack-sm sync-panel' });
  const body = h('div', { class: 'stack-sm' });
  root.append(body);

  const setEnabled = (key, on) => {
    const off = new Set(prefs.get('account.syncData')?.disabled || []);
    if (on) off.delete(key); else off.add(key);
    prefs.set('account.syncData', { disabled: [...off] });
    if (on) sync.syncNow();
  };

  function paint() {
    if (!auth.isAccount) {
      body.replaceChildren(h('div', { class: 'notice' }, icon('info'), h('div', {}, auth.user ? 'Guest sessions are temporary, so nothing syncs. Create an account to keep your data on every device.' : 'Sign in to keep your notes, bookmarks and more on every device you use.')),
        h('div', {}, h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openAuthDialog({ tab: auth.user ? 'signup' : 'login' }) }, auth.user ? 'Create an account' : 'Sign in')));
      return;
    }
    const s = sync.state;
    const pct = s.quotaBytes ? Math.min(100, Math.round((s.usedBytes / s.quotaBytes) * 100)) : 0;
    const status = s.phase === 'syncing' ? 'Syncing...' : s.phase === 'error' ? `Could not sync: ${s.error}` : 'Up to date when this page last checked.';
    body.replaceChildren(
      h('div', { class: 'row', style: { gap: '0.6rem', flexWrap: 'wrap' } }, h('strong', {}, `Signed in as ${auth.user.displayName || auth.user.username}`), h('span', { class: s.phase === 'error' ? 'chip err' : 'chip ok' }, status)),
      h('div', { class: 'card stack-sm' }, ...sync.snapshot().map((i) => h('div', { class: 'sync-row' },
        toggle({ checked: i.enabled, label: `Sync ${i.label}`, onChange: (v) => setEnabled(i.key, v) }),
        h('div', { class: 'grow' }, h('strong', {}, i.label), h('div', { class: 'dim', style: { fontSize: '0.8rem' } }, i.desc)),
        h('span', { class: i.error ? 'chip err' : 'dim', style: { fontSize: '0.78rem' }, title: i.error }, i.error ? 'Problem' : !i.enabled ? 'Off' : i.last ? timeAgo(i.last) : 'Not yet')))),
      s.quotaBytes ? h('div', { class: 'stack-sm' }, h('div', { class: 'row' }, h('span', { class: 'dim' }, `Storage: ${formatBytes(s.usedBytes)} of ${formatBytes(s.quotaBytes)}`)), h('div', { class: 'sync-bar', role: 'progressbar', 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('span', { style: { width: `${pct}%` } }))) : null,
      h('div', { class: 'row', style: { gap: '0.5rem', flexWrap: 'wrap' } },
        h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => { await sync.syncNow(); toast(sync.state.phase === 'error' ? 'Sync failed' : 'Synced', { body: sync.state.error, type: sync.state.phase === 'error' ? 'err' : 'ok', timeout: 2000 }); } }, icon('refresh'), 'Sync now'),
        h('button', { class: 'btn btn-danger', type: 'button', onclick: async () => { if (await confirmDialog({ title: 'Delete your synced copy?', body: 'This removes what is stored for your account on the server. Each device keeps its own copy, and syncing again would upload it.', confirmText: 'Delete', danger: true })) { await sync.deleteServerCopy(); toast('Synced copy deleted', { type: 'ok' }); } } }, 'Delete server copy')),
      h('div', { class: 'notice' }, h('div', {}, 'Your data is stored under your account on this server, so it is the same on every device you sign in on, whatever the browser or network. Only small text notes sync (not other files). When two devices change the same list, they are combined rather than one replacing the other.')));
  }

  paint();
  const offs = [sync.on('change', paint), auth.on('change', paint), prefs.on('change:account.syncData', paint)];
  root._destroy = () => offs.forEach((o) => o?.());
  return root;
}

registerSettingRenderer('sync-center', () => syncPanel());
