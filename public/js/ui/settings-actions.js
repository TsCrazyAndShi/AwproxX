/* Shared handlers for 'action' settings. Importing this module registers them. */
import { h, copyText, downloadBlob, formatBytes } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { prefs } from '../core/prefs.js';
import { get } from '../core/api.js';
import { modal, confirmDialog, toast } from '../core/ui.js';
import { runtime } from '../proxy/runtime.js';
import { history, downloads } from '../proxy/library.js';
import { clearIcons } from '../proxy/site-icons.js';
import { registerSettingAction } from './settings-panel.js';
import './cloak-ui.js';
import './panic-ui.js';
import './sync-ui.js';

registerSettingAction('proxy-diagnostics', async () => {
  const data = await runtime.diagnostics();
  const body = h(
    'div',
    { class: 'stack-sm' },
    h('table', { class: 'table' }, h('tbody', {}, data.items.map((i) => h('tr', {}, h('td', { style: { width: '1.6rem' } }, h('span', { class: `dot ${i.ok === true ? 'ok' : i.ok === false ? 'err' : ''}` })), h('td', {}, i.label), h('td', { class: 'muted mono', style: { wordBreak: 'break-all', fontSize: '0.8rem' } }, i.detail))))),
  );
  const report = ['AWprox X diagnostics', ...data.items.map((i) => `${i.ok === true ? '[ok]' : i.ok === false ? '[FAIL]' : '[info]'} ${i.label}: ${i.detail}`)].join('\n');
  modal(body, { title: 'Proxy diagnostics', width: 'min(44rem, 100%)', actions: [{ label: 'Copy report', onClick: () => { copyText(report).then(() => toast('Report copied', { type: 'ok' })); return false; } }, { label: 'Close', primary: true }] });
});

registerSettingAction('clear-asset-cache', async () => {
  const info = await runtime.assetCacheInfo();
  if (!info.entries) { toast('The speed cache is already empty', { type: 'ok', timeout: 2000 }); return; }
  if (await confirmDialog({ title: 'Clear the speed cache?', body: `${info.entries} files, ${formatBytes(info.bytes)}. Sites will load more slowly the next time you visit them.`, confirmText: 'Clear', danger: true })) {
    await runtime.clearAssetCache();
    toast('Speed cache cleared', { type: 'ok' });
  }
});

registerSettingAction('clear-history', async () => {
  if (await confirmDialog({ title: 'Clear browsing history?', body: 'Every visited page will be removed from this device.', confirmText: 'Clear history', danger: true })) {
    await history.clear();
    toast('History cleared', { type: 'ok' });
  }
});

registerSettingAction('clear-site-data', async () => {
  if (await confirmDialog({ title: 'Clear proxy site data?', body: 'Cookies and storage kept for proxied sites will be removed. You will be signed out of those sites.', confirmText: 'Clear site data', danger: true })) {
    await runtime.clearSiteData();
    await clearIcons();
    toast('Site data cleared', { body: 'Reload open tabs to see the change.', type: 'ok' });
  }
});

registerSettingAction('clear-downloads', async () => {
  downloads.clear();
  toast('Downloads list cleared', { type: 'ok' });
});

registerSettingAction('export-settings', async () => {
  downloadBlob(new Blob([prefs.export()], { type: 'application/json' }), 'awprox-settings.json');
});

registerSettingAction('import-settings', () => new Promise((resolve, reject) => {
  const input = h('input', { type: 'file', accept: 'application/json,.json' });
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return resolve();
    try {
      const n = prefs.import(await file.text());
      toast('Settings imported', { body: `${n} setting${n === 1 ? '' : 's'} changed.`, type: 'ok' });
      resolve();
    } catch (err) { reject(err); }
  });
  input.click();
}));

registerSettingAction('reset-settings', async () => {
  if (await confirmDialog({ title: 'Reset all settings?', body: 'Every setting returns to its default. Files, notes and bookmarks are kept.', confirmText: 'Reset settings', danger: true })) {
    prefs.reset();
    toast('Settings reset', { type: 'ok' });
  }
});

/** Best-effort cleanup when the page is closed, if the user asked for it. */
export function installClearOnExit() {
  window.addEventListener('pagehide', () => {
    if (!prefs.get('privacy.clearOnExit')) return;
    history.clear();
    runtime.clearSiteData();
  });
}
