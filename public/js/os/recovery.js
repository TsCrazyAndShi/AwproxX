/* Recovery mode: repair and reset tools that still work when something is broken. */
import { h, mount, downloadBlob, formatBytes } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { logoEl } from '../core/brand.js';
import { prefs } from '../core/prefs.js';
import { local, storageStatus } from '../core/storage.js';
import { confirmDialog, toast } from '../core/ui.js';
import { vfs, ROOT } from './vfs.js';
import { profile } from './profile.js';
import { runtime } from '../proxy/runtime.js';
import { locale } from '../core/i18n.js';

const DBS = ['awx-vfs-nodes', 'awx-vfs-blobs', 'awx-wallpaper', 'awx-sounds', 'awx-history', 'awx-site-icons', '__scramjet_controller', '__op', 'uv', 'uv$cookies', 'awx-cros-files'];

async function deleteDb(name) {
  await new Promise((resolve) => { try { const r = indexedDB.deleteDatabase(name); r.onsuccess = r.onerror = r.onblocked = () => resolve(); } catch { resolve(); } });
}

/** Removes everything this origin stored: settings, files, caches, proxy workers. */
export async function eraseEverything() {
  await runtime.clearSiteData().catch(() => { /* websites have their own address, which cannot be reached now */ });
  try { for (const reg of await navigator.serviceWorker?.getRegistrations?.() || []) await reg.unregister(); } catch { /* ignore */ }
  try { for (const k of await caches?.keys?.() || []) await caches.delete(k); } catch { /* ignore */ }
  for (const db of DBS) await deleteDb(db);
  local.clearAll();
  try { sessionStorage.clear(); } catch { /* ignore */ }
}

export const ERASE = { title: 'Erase all AWprox data on this device?', body: 'Settings, files, notes, bookmarks, history and the local profile are deleted. This cannot be undone.' };

async function repairFileSystem() {
  await vfs.init();
  const report = [];
  const ids = new Set(vfs.cache.keys());
  let fixed = 0;
  for (const n of [...vfs.cache.values()]) {
    if (n.id !== ROOT && (!n.parent || !ids.has(n.parent))) {
      const lost = vfs.dir('Recovered files') || (await vfs.mkdir(ROOT, 'Recovered files'));
      await vfs.move(n.id, n.system ? ROOT : lost.id);
      fixed++;
    }
    if (n.type === 'file') { try { await vfs.readBlob(n.id); } catch { await vfs.remove(n.id).catch(() => {}); report.push(`Removed "${n.name}" (its content was missing)`); fixed++; } }
  }
  for (const name of ['Documents', 'Pictures', 'Music', 'Videos', 'Downloads', 'Notes']) if (!vfs.dir(name)) { await vfs.mkdir(ROOT, name); report.push(`Recreated the ${name} folder`); fixed++; }
  return fixed ? report.join('. ') || `Repaired ${fixed} item(s)` : 'No problems found.';
}

async function backup() {
  await vfs.init();
  const notes = [];
  for (const n of vfs.cache.values()) if (n.type === 'file' && /^text\/|markdown|json/.test(n.mime || '') && n.size < 1048576) notes.push({ name: n.name, path: vfs.path(n.parent).map((p) => p.name).join('/'), text: await vfs.readText(n.id).catch(() => '') });
  const data = { app: 'awprox-x-backup', version: 1, at: new Date().toISOString(), prefs: prefs.values, bookmarks: local.get('bookmarks', []), profile: { deviceName: profile.data.deviceName, displayName: profile.data.displayName }, files: notes };
  downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), 'awprox-backup.json');
}

/**
 * @param {HTMLElement} root
 * @param {{results?: object[], onExit: (action: string) => void}} opts
 */
export async function showRecovery(root, { results = [], onExit }) {
  const st = await storageStatus();
  const el = h('div', { class: 'recovery', role: 'dialog', 'aria-label': 'Recovery mode' });
  const log = h('pre', { class: 'recovery-log' });
  const say = (msg) => { log.textContent += `${new Date().toLocaleTimeString(locale())}  ${msg}\n`; log.scrollTop = log.scrollHeight; };
  const action = (title, desc, ic, label, fn, { danger = false, confirm } = {}) => h('div', { class: 'rec-card' }, h('div', { class: 'rec-ico' }, icon(ic)), h('div', { class: 'grow' }, h('strong', {}, title), h('div', { class: 'muted', style: { fontSize: '0.85rem' } }, desc)),
    h('button', { class: `btn ${danger ? 'btn-danger' : ''}`, type: 'button', onclick: async ({ currentTarget: button }) => {
      if (confirm && !(await confirmDialog({ title: confirm.title, body: confirm.body, confirmText: label, danger }))) return;
      button.disabled = true;
      try { const r = await fn(); say(`${title}: ${r || 'done'}`); toast(title, { body: r || 'Done', type: 'ok', timeout: 2500 }); } catch (err) { say(`${title} failed: ${err.message}`); toast(`${label} failed`, { body: err.message, type: 'err' }); } finally { button.disabled = false; }
    } }, label));

  mount(el,
    h('div', { class: 'rec-head' }, logoEl(44), h('div', {}, h('h1', {}, 'Recovery mode'), h('div', { class: 'muted' }, 'Repair tools that do not depend on the desktop starting.'))),
    h('div', { class: 'rec-grid' },
      h('section', { class: 'rec-col' },
        h('h2', {}, 'Start'),
        action('Start in safe mode', 'Skips startup apps and saved windows, and turns effects off for this session.', 'shield-check', 'Start safe mode', async () => { onExit('safe'); }),
        action('Restart normally', 'Leave recovery mode and start the desktop as usual.', 'power', 'Restart', async () => { onExit('normal'); }),
        h('h2', {}, 'Repair'),
        action('Close all windows', 'Forgets the saved window layout that might be causing a crash.', 'x', 'Clear session', async () => { local.remove('os.session'); return 'Saved windows cleared.'; }),
        action('Reset settings', 'Restores every setting to its default. Files and notes are kept.', 'sliders', 'Reset settings', async () => { prefs.reset(); return 'Settings restored to defaults.'; }, { confirm: { title: 'Reset all settings?', body: 'Every setting returns to its default.' } }),
        action('Repair the file system', 'Checks every file, recovers orphaned items and recreates the standard folders.', 'drive', 'Repair', repairFileSystem),
        action('Clear proxy data', 'Removes the proxy service worker, cookies and caches for proxied sites.', 'globe', 'Clear proxy data', async () => { await runtime.clearSiteData(); for (const reg of await navigator.serviceWorker?.getRegistrations?.() || []) await reg.unregister(); return 'Proxy workers and site data removed.'; }, { confirm: { title: 'Clear proxy data?', body: 'You will be signed out of proxied sites.' } }),
        action('Run setup again', 'Reopen the first-run wizard. Everything else is kept.', 'refresh', 'Run setup', async () => { profile.patch({ setupDone: false, setupStep: 0, setupDraft: {} }); onExit('normal'); })),
      h('section', { class: 'rec-col' },
        h('h2', {}, 'Back up and erase'),
        action('Back up my data', 'Downloads settings, bookmarks and your text notes as a JSON file.', 'download', 'Download backup', async () => { await backup(); return 'Backup downloaded.'; }),
        action('Erase everything', 'Deletes all AWprox data stored in this browser. Your server account is not affected.', 'trash', 'Erase everything', async () => { await eraseEverything(); onExit('normal'); return 'Erased.'; }, { danger: true, confirm: ERASE }),
        h('h2', {}, 'What was detected'),
        h('div', { class: 'card stack-sm' },
          h('div', { class: 'row' }, h('span', { class: `dot ${st.localStorage ? 'ok' : 'err'}` }), `Settings storage: ${st.localStorage ? 'available' : 'blocked by the browser'}`),
          h('div', { class: 'row' }, h('span', { class: `dot ${st.indexedDB ? 'ok' : 'err'}` }), `File storage: ${st.indexedDB ? 'available' : 'full, or blocked by the browser'}`),
          st.estimate ? h('div', { class: 'dim' }, `Using ${formatBytes(st.estimate.usage || 0)} of ${formatBytes(st.estimate.quota || 0)}`) : null,
          ...results.map((r) => h('div', { class: 'row' }, h('span', { class: `dot ${r.state === 'ok' ? 'ok' : r.state === 'warn' ? 'warn' : 'err'}` }), `${r.label}${r.detail ? `: ${r.detail}` : ''}`))),
        h('h2', {}, 'Activity'), log)));
  root.replaceChildren(el);
  say('Recovery mode opened.');
}
