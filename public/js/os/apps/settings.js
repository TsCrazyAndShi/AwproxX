/* Settings app: the shared searchable panel plus the OS-only controls (wallpaper, dock, startup apps, PIN). */
import { h, mount as mountEl } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { prefs } from '../../core/prefs.js';
import { toast, modal, confirmDialog } from '../../core/ui.js';
import { createSettingsPanel, registerSettingRenderer, registerSettingAction } from '../../ui/settings-panel.js';
import '../../ui/settings-actions.js';
import '../../ui/account.js';
import { APPS, APP_BY_ID, appTile } from '../apps.js';
import { WALLPAPERS, wallpaperUrl, saveCustomWallpaper, clearCustomWallpaper, loadCustomWallpaper } from '../wallpapers.js';
import { profile } from '../profile.js';
import { vfs } from '../vfs.js';

let osRef = null;

// ---------------------------------------------------------------- wallpaper picker (also used by the wizard)
export function wallpaperPicker({ onPick } = {}) {
  const root = h('div', { class: 'wp-picker' });
  const input = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const paint = async () => {
    const cur = prefs.get('wallpaper.id');
    const custom = await loadCustomWallpaper();
    const tile = (id, name, url) => h('button', { class: `wp-tile ${cur === id ? 'on' : ''}`, type: 'button', 'aria-pressed': String(cur === id), 'aria-label': name, onclick: () => { prefs.set('wallpaper.id', id); onPick?.(id); }, style: { backgroundImage: `url("${url}")` } }, h('span', { class: 'wp-name' }, name), cur === id ? h('span', { class: 'wp-check' }, icon('check')) : null);
    mountEl(root,
      h('div', { class: 'wp-grid' }, WALLPAPERS.map((w) => tile(w.id, w.name, wallpaperUrl(w.id))), custom ? tile('custom', 'Your image', custom) : null),
      h('div', { class: 'row', style: { marginTop: '0.7rem', flexWrap: 'wrap' } },
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => input.click() }, icon('upload'), 'Use your own image'),
        custom ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => { await clearCustomWallpaper(); if (prefs.get('wallpaper.id') === 'custom') prefs.set('wallpaper.id', 'ember'); paint(); } }, 'Remove my image') : null,
        h('span', { class: 'hint' }, 'Images stay on this device.')), input);
  };
  input.addEventListener('change', async () => {
    const f = input.files?.[0];
    if (!f) return;
    try { await saveCustomWallpaper(f); prefs.set('wallpaper.id', 'custom'); onPick?.('custom'); paint(); toast('Wallpaper set', { type: 'ok', timeout: 1800 }); } catch (e) { toast('Could not use that image', { body: e.message, type: 'err' }); }
  });
  paint();
  const off = prefs.on('change:wallpaper.id', paint);
  root.destroy = off;
  return root;
}

registerSettingRenderer('wallpaper', () => wallpaperPicker());

// ---------------------------------------------------------------- dock + startup lists
registerSettingRenderer('dock-pinned', (item) => {
  const root = h('div', { class: 'app-list' });
  const paint = () => {
    const pinned = prefs.get(item.id).filter((id) => APP_BY_ID.has(id)); // sites pinned from the taskbar too (apps.js siteApp)
    const rest = APPS.filter((a) => !pinned.includes(a.id));
    const row = (a, i, on) => h('div', { class: 'app-list-row' }, appTile(a, 28), h('span', { class: 'grow' }, a.name),
      on ? h('button', { class: 'btn btn-icon btn-sm btn-ghost', type: 'button', 'aria-label': `Move ${a.name} up`, disabled: i === 0, onclick: () => { const p = [...pinned]; [p[i - 1], p[i]] = [p[i], p[i - 1]]; prefs.set(item.id, p); paint(); } }, icon('arrow-up')) : null,
      on ? h('button', { class: 'btn btn-icon btn-sm btn-ghost', type: 'button', 'aria-label': `Move ${a.name} down`, disabled: i === pinned.length - 1, onclick: () => { const p = [...pinned]; [p[i + 1], p[i]] = [p[i], p[i + 1]]; prefs.set(item.id, p); paint(); } }, icon('arrow-down')) : null,
      h('button', { class: `btn btn-sm ${on ? '' : 'btn-primary'}`, type: 'button', onclick: () => { prefs.set(item.id, on ? pinned.filter((x) => x !== a.id) : [...pinned, a.id]); paint(); } }, on ? 'Unpin' : 'Pin'));
    mountEl(root, h('div', { class: 'dim', style: { fontSize: '0.78rem', margin: '0 0 0.3rem' } }, 'In the dock'), ...pinned.map((id, i) => row(APP_BY_ID.get(id), i, true)), rest.length ? h('div', { class: 'dim', style: { fontSize: '0.78rem', margin: '0.7rem 0 0.3rem' } }, 'Not pinned') : null, ...rest.map((a, i) => row(a, i, false)));
  };
  paint();
  return root;
});

registerSettingRenderer('startup-apps', (item) => {
  const root = h('div', { class: 'app-list' });
  const paint = () => {
    const on = new Set(prefs.get(item.id));
    mountEl(root, ...APPS.map((a) => h('label', { class: 'app-list-row checkbox' }, appTile(a, 28), h('span', { class: 'grow' }, a.name), h('input', { type: 'checkbox', checked: on.has(a.id), onchange: (e) => { const next = new Set(prefs.get(item.id)); if (e.target.checked) next.add(a.id); else next.delete(a.id); prefs.set(item.id, [...next]); } }))));
  };
  paint();
  return root;
});

// ---------------------------------------------------------------- OS actions
registerSettingAction('restart-setup', async () => {
  if (await confirmDialog({ title: 'Restart setup?', body: 'The first-run wizard runs again. Files, notes and bookmarks are kept.', confirmText: 'Restart setup' })) osRef.restartSetup();
});

registerSettingAction('wipe-data', async () => {
  if (!(await confirmDialog({ title: 'Erase all AWprox data on this device?', body: 'This deletes settings, files, notes, bookmarks, history and your local profile in this browser. Your server account is not affected. It cannot be undone.', confirmText: 'Erase everything', danger: true }))) return;
  await osRef.wipe();
});

registerSettingAction('set-pin', async () => {
  const digits = (label) => h('input', { class: 'input', type: 'password', inputmode: 'numeric', maxlength: 12, autocomplete: 'off', 'aria-label': label, placeholder: label });
  const cur = digits('Current PIN');
  const a = digits('New PIN (4-12 digits)');
  const b = digits('Repeat new PIN');
  const err = h('div', { class: 'error-text', hidden: true });
  const m = modal(h('div', { class: 'stack' }, profile.hasPin ? h('div', { class: 'field' }, h('label', {}, 'Current PIN'), cur) : null, h('div', { class: 'field' }, h('label', {}, profile.hasPin ? 'New PIN' : 'Choose a PIN'), a), h('div', { class: 'field' }, h('label', {}, 'Repeat PIN'), b), err, h('p', { class: 'hint' }, 'The PIN locks this desktop on this device. It is stored as a salted hash and is separate from your account password. Leave both fields empty and press Save to remove the PIN.')), {
    title: 'Lock screen PIN',
    actions: [{ label: 'Cancel' }, { label: 'Save', primary: true, async onClick() {
      err.hidden = true;
      try {
        if (profile.hasPin && !(await profile.verifyPin(cur.value)).ok) throw new Error('The current PIN is not right.');
        if (!a.value && !b.value) { await profile.setPin(null); toast('PIN removed', { type: 'ok' }); return true; }
        if (a.value !== b.value) throw new Error('The two PINs do not match.');
        await profile.setPin(a.value);
        toast('PIN saved', { type: 'ok' });
        return true;
      } catch (e) { err.textContent = e.message; err.hidden = false; return false; }
    } }],
  });
  void m;
});

registerSettingAction('proxy-diagnostics', async () => {
  osRef.desktop.launch('browser', { diagnostics: true });
});

export function mount(body, ctx) {
  osRef = ctx.os;
  const panel = createSettingsPanel({ initial: ctx.args?.category });
  body.append(h('div', { class: 'os-settings-scroll' }, panel.el));
  if (ctx.args?.query) panel.setQuery(ctx.args.query);
  return {
    destroy: () => panel.destroy(),
    onLaunchArgs(args) { if (args.category) panel.open(args.category); if (args.query) panel.setQuery(args.query); },
  };
}
