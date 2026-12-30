/* Settings app: the shared searchable panel plus the OS-only parts (its first page, wallpaper, taskbar, startup apps, PIN). */
import { h, mount as mountEl, formatBytes } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { prefs } from '../../core/prefs.js';
import { toast, modal, confirmDialog, promptDialog } from '../../core/ui.js';
import { auth } from '../../core/auth.js';
import { storageStatus } from '../../core/storage.js';
import { CATEGORIES } from '../../core/settings-schema.js';
import { createSettingsPanel, registerSettingRenderer, registerSettingAction } from '../../ui/settings-panel.js';
import '../../ui/settings-actions.js';
import { avatarEl, openAuthDialog } from '../../ui/account.js';
import { APPS, APP_BY_ID, appTile } from '../apps.js';
import { miniDesktop } from '../mini.js';
import { WALLPAPERS, wallpaperUrl, saveCustomWallpaper, clearCustomWallpaper, loadCustomWallpaper } from '../wallpapers.js';
import { profile, keep } from '../profile.js';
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
      h('div', { class: 'wp-grid' }, WALLPAPERS.map((w) => tile(w.id, w.name, wallpaperUrl(w.id, prefs.get('appearance.theme')))), custom ? tile('custom', 'Your image', custom) : null),
      h('div', { class: 'row', style: { marginTop: '0.7rem', flexWrap: 'wrap' } },
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => input.click() }, icon('upload'), 'Use your own image'),
        custom ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => { await clearCustomWallpaper(); if (prefs.get('wallpaper.id') === 'custom') prefs.reset(['wallpaper.id']); paint(); } }, 'Remove my image') : null,
        h('span', { class: 'hint' }, 'Images stay on this device.')), input);
  };
  input.addEventListener('change', async () => {
    const f = input.files?.[0];
    if (!f) return;
    try { await saveCustomWallpaper(f); prefs.set('wallpaper.id', 'custom'); onPick?.('custom'); paint(); toast('Wallpaper set', { type: 'ok', timeout: 1800 }); } catch (e) { toast('Could not use that image', { body: e.message, type: 'err' }); }
  });
  paint();
  const offs = [prefs.on('change:wallpaper.id', paint), prefs.on('change:appearance.theme', paint)];
  root.destroy = () => offs.forEach((f) => f());
  return root;
}

registerSettingRenderer('wallpaper', (_item, ctx) => { const el = wallpaperPicker(); ctx.offs.push(el.destroy); return el; });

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
    mountEl(root, h('div', { class: 'dim', style: { fontSize: '0.78rem', margin: '0 0 0.3rem' } }, 'On the taskbar'), ...pinned.map((id, i) => row(APP_BY_ID.get(id), i, true)), rest.length ? h('div', { class: 'dim', style: { fontSize: '0.78rem', margin: '0.7rem 0 0.3rem' } }, 'Not pinned') : null, ...rest.map((a, i) => row(a, i, false)));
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

// ---------------------------------------------------------------- the first page
/** This desktop at a glance: its device, who uses it, how full it is, and the way to what people change most. */
function homePage(panel, ctx) {
  const mini = miniDesktop();
  const screen = h('div', { class: 'sh-screen' }, mini);
  const name = h('span', { class: 'truncate' }, profile.data.deviceName);
  const facts = h('dl', { class: 'sh-facts' });
  const user = h('div', { class: 'set-card sh-user' });
  const paintUser = () => {
    const u = auth.user && !auth.user.isGuest ? auth.user : null;
    const shown = u || { displayName: profile.data.displayName || 'Guest', avatarColor: profile.data.avatarColor };
    mountEl(user, avatarEl(shown), h('div', { class: 'grow' }, h('strong', { translate: keep(shown.displayName) }, shown.displayName), h('div', { class: 'hint' }, u ? `@${u.username}, synced with your account` : 'Everything stays on this device. An account keeps it on every device you use.')),
      u ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => panel.open('account') }, 'Account') : h('button', { class: 'btn btn-sm btn-primary', type: 'button', disabled: auth.offline, onclick: async () => { const got = await openAuthDialog(); if (got) profile.patch({ mode: got.isGuest ? 'guest' : 'account' }); } }, 'Sign in'));
  };
  const paintFacts = async () => {
    const st = await storageStatus();
    const files = vfs.stats();
    mountEl(facts, h('dt', {}, 'System'), h('dd', {}, 'AWprox OS 1.0, in your browser'), h('dt', {}, 'Files'), h('dd', {}, `${files.files} (${formatBytes(files.bytes)})`),
      st.estimate ? [h('dt', {}, 'Storage'), h('dd', {}, `${formatBytes(st.estimate.usage || 0)} of ${formatBytes(st.estimate.quota || 0)} the browser allows`)] : null);
  };
  const rename = async () => {
    const v = await promptDialog({ title: 'Name this device', value: profile.data.deviceName, okText: 'Rename', validate: (x) => (/^[A-Za-z0-9-]{1,15}$/.test(x.trim()) ? null : 'Use 1 to 15 letters, numbers or dashes.') });
    if (v) { profile.patch({ deviceName: v.trim() }); name.textContent = v.trim(); }
  };
  paintUser();
  paintFacts();
  ctx.offs.push(mini.destroy, auth.on('change', paintUser));
  const link = (id) => { const c = CATEGORIES.find((x) => x.id === id); return h('button', { class: 'sh-link', type: 'button', onclick: () => panel.open(id) }, icon(c.icon), h('span', {}, h('strong', {}, c.label), h('span', { class: 'hint' }, c.desc))); };
  return h('div', { class: 'stack' },
    h('div', { class: 'sh-hero' }, screen, h('div', { style: { minWidth: 0 } }, h('div', { class: 'sh-name' }, name, h('button', { class: 'btn btn-icon btn-sm btn-ghost', type: 'button', 'aria-label': 'Rename this device', 'data-tip': 'Rename', onclick: rename }, icon('edit'))), facts)),
    user,
    h('div', { class: 'sh-links' }, ['appearance', 'wallpaper', 'dock', 'proxy', 'cloak', 'security'].map(link)));
}

// ---------------------------------------------------------------- OS actions
registerSettingAction('startup-console', () => { osRef.console(); });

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
  const panel = createSettingsPanel({ initial: ctx.args?.category, home: homePage, fill: true });
  const go = (args) => { if (args?.category) panel.open(args.category); if (args?.query) panel.setQuery(args.query); if (args?.setting) panel.show(args.setting); };
  body.append(panel.el);
  if (ctx.args?.query || ctx.args?.setting) go(ctx.args);
  return {
    destroy: () => panel.destroy(),
    onLaunchArgs: go,
  };
}
