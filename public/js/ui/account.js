/* Account UI: sign in / create account / reset dialogs, profile editor and the Settings "account" panel. */
import { h, mount, initials, hueFrom } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { auth } from '../core/auth.js';
import { toast, modal, confirmDialog, selectInput } from '../core/ui.js';
import { registerSettingRenderer, registerSettingAction } from './settings-panel.js';
import { viewUrl, setViewUrl } from '../core/views.js';
import { PANELS } from '../admin/menu.js';
import { locale } from '../core/i18n.js';

/** Round avatar: uploaded image when there is one, otherwise a coloured tile with initials. */
const OG_TAG = { tag: 'OG', colors: ['#38bdf8', '#0369a1'], title: 'Here since versions 1.0.0 - 1.1.0' };
/** Tags after a person's name: their staff role (label and colors from the staff panel), OG, and tags the staff gave them. */
export const userTags = (u) => [PANELS[u?.role], u?.og && OG_TAG, ...(u?.tags || []).map((t) => ({ tag: t.name, colors: t.colors }))].filter(Boolean)
  .map((t) => h('span', { class: 'utag', title: t.title, style: { '--tag': t.colors[0], '--tag-dark': t.colors[1] } }, t.tag));

export function avatarEl(user, { size = '' } = {}) {
  const el = h('span', { class: `avatar ${size}`, 'aria-hidden': 'true' });
  if (user?.avatarUrl) el.appendChild(h('img', { src: user.avatarUrl, alt: '' }));
  else {
    el.textContent = initials(user?.displayName || user?.username || '?');
    el.style.background = `linear-gradient(135deg, hsl(${user?.avatarColor ?? hueFrom(user?.username || '?')} 65% 48%), hsl(${((user?.avatarColor ?? 0) + 40) % 360} 60% 30%))`;
  }
  return el;
}

const errorBox = () => h('div', { class: 'notice err', hidden: true }, icon('alert'), h('div', { class: 'grow' }));
function showError(box, message) {
  box.hidden = !message;
  box.lastChild.textContent = message || '';
}

/**
 * Opens the sign in / sign up dialog.
 * @param {{tab?: 'login'|'signup'|'forgot'|'reset', reason?: string, resetToken?: string}} opts
 * @returns {Promise<object|null>} the signed-in user, or null when dismissed
 */
export function openAuthDialog({ tab = 'login', reason = '', resetToken = '' } = {}) {
  let current = tab;
  const body = h('div', { class: 'stack' });
  const err = errorBox();
  const f = auth.features;
  let m;

  const field = (label, input, hint) => h('div', { class: 'field' }, h('label', {}, label), input, hint ? h('div', { class: 'hint' }, hint) : null);
  const input = (props) => h('input', { class: 'input', autocapitalize: 'off', spellcheck: false, ...props });

  async function run(fn, button) {
    showError(err, '');
    button.disabled = true;
    try {
      const user = await fn();
      if (user !== undefined) m.close(user);
    } catch (e) {
      showError(err, e.message || String(e));
    } finally {
      button.disabled = false;
    }
  }

  function render() {
    showError(err, '');
    const tabs = h('div', { class: 'segmented', role: 'tablist' }, [['login', 'Sign in'], ['signup', f.signups ? 'Create account' : null]].filter(([, l]) => l).map(([id, label]) => h('button', { type: 'button', role: 'tab', 'aria-pressed': String(current === id), onclick: () => { current = id; render(); } }, label)));
    let form;
    if (current === 'login') {
      const id = input({ name: 'identifier', autocomplete: 'username', placeholder: 'Username or email', required: true });
      const pw = input({ name: 'password', type: 'password', autocomplete: 'current-password', placeholder: 'Password', required: true });
      const go = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Sign in');
      form = h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); run(() => auth.login({ identifier: id.value, password: pw.value }), go); } },
        field('Username or email', id), field('Password', pw), go,
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { current = 'forgot'; render(); } }, 'Forgot your password?'));
    } else if (current === 'signup') {
      const name = input({ name: 'username', autocomplete: 'username', placeholder: 'letters, numbers, . _ -', required: true, minlength: 3, maxlength: 24 });
      const email = input({ name: 'email', type: 'email', autocomplete: 'email', placeholder: 'Optional, needed to reset your password' });
      const pw = input({ name: 'password', type: 'password', autocomplete: 'new-password', placeholder: `At least ${f.minPasswordLength} characters`, required: true });
      const go = h('button', { class: 'btn btn-primary', type: 'submit' }, auth.user?.isGuest ? 'Upgrade guest to account' : 'Create account');
      form = h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); run(() => auth.signup({ username: name.value, email: email.value, password: pw.value }), go); } },
        auth.user?.isGuest ? h('div', { class: 'notice' }, icon('info'), h('div', {}, 'Your guest chats and settings are kept when you create an account.')) : null,
        field('Username', name), field('Email (optional)', email, 'Without an email, a forgotten password cannot be recovered.'), field('Password', pw), go,
        h('p', { class: 'hint' }, 'Passwords are hashed on the server with scrypt. They are never stored or sent in plain text after sign-in.'));
    } else if (current === 'forgot') {
      const email = input({ name: 'email', type: 'email', autocomplete: 'email', placeholder: 'The email on your account', required: true });
      const go = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Send reset link');
      const result = h('div', { class: 'notice ok', hidden: true });
      form = h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); showError(err, ''); go.disabled = true; auth.forgot(email.value).then((r) => { result.hidden = false; result.replaceChildren(icon('check'), h('div', {}, r.message)); }).catch((er) => showError(err, er.message)).finally(() => { go.disabled = false; }); } },
        h('p', { class: 'muted' }, f.mail ? 'We will email you a link that lasts 30 minutes.' : 'Email delivery is not configured on this server. The server operator can find the reset link in the server log.'),
        field('Email', email), go, result,
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { current = 'login'; render(); } }, 'Back to sign in'));
    } else {
      const pw = input({ name: 'password', type: 'password', autocomplete: 'new-password', placeholder: `At least ${f.minPasswordLength} characters`, required: true });
      const go = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Set new password');
      form = h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); showError(err, ''); go.disabled = true; auth.reset(resetToken, pw.value).then(() => { toast('Password changed', { body: 'Sign in with your new password.', type: 'ok' }); current = 'login'; history.replaceState(null, '', location.pathname + location.search); render(); }).catch((er) => showError(err, er.message)).finally(() => { go.disabled = false; }); } },
        field('New password', pw), go);
    }
    const guest = (current === 'login' || current === 'signup') && f.guests && !auth.user
      ? h('div', { class: 'stack-sm' }, h('div', { class: 'divider' }), h('button', { class: 'btn', type: 'button', style: { width: '100%' }, onclick: (e) => run(() => auth.guest(), e.currentTarget) }, icon('user'), 'Continue as guest'), h('p', { class: 'hint' }, 'Guests can browse and play. Messenger needs an account.'))
      : null;
    mount(body, reason ? h('p', { class: 'muted' }, reason) : null, current === 'login' || current === 'signup' ? tabs : null, err, form, guest);
  }

  render();
  m = modal(body, { title: current === 'reset' ? 'Choose a new password' : current === 'forgot' ? 'Reset your password' : 'Welcome to AWprox X', width: 'min(26rem, 100%)' });
  return m.closed.then((u) => (u && typeof u === 'object' ? u : null));
}

/** Opens the reset dialog when the page was loaded from an emailed link (#reset=token). */
export function handleResetLink() {
  const m = location.hash.match(/^#reset=([\w-]{20,100})$/);
  if (!m) return;
  const at = viewUrl();
  setViewUrl(at.pathname + at.search); // the link works once: a reload after the new password must not bring it back
  openAuthDialog({ tab: 'reset', resetToken: m[1] });
}

export function openProfileEditor() {
  const u = auth.user;
  if (!u) return;
  const name = h('input', { class: 'input', value: u.displayName, maxlength: 40 });
  const bio = h('textarea', { class: 'textarea', maxlength: 280, rows: 3 }, u.bio || '');
  const err = errorBox();
  const preview = h('div', { class: 'row' }, avatarEl(u, { size: 'lg' }));
  const refreshPreview = () => preview.replaceChildren(avatarEl(auth.user, { size: 'lg' }), h('div', { class: 'col', style: { gap: '0.35rem' } },
    h('div', { class: 'row' },
      h('button', { class: 'btn btn-sm', type: 'button', disabled: u.isGuest, onclick: () => {
        const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' });
        file.addEventListener('change', async () => { const f = file.files?.[0]; if (!f) return; try { await auth.uploadAvatar(f); refreshPreview(); } catch (e) { showError(err, e.message); } });
        file.click();
      } }, icon('upload'), 'Upload photo'),
      auth.user.avatarUrl ? h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: async () => { await auth.removeAvatar(); refreshPreview(); } }, 'Remove') : null),
    u.isGuest ? h('span', { class: 'hint' }, 'Photos need an account.') : h('span', { class: 'hint' }, 'PNG, JPEG or WebP up to 600 KB.')));
  refreshPreview();
  const status = selectInput({ options: [{ value: 'online', label: 'Online' }, { value: 'away', label: 'Away' }, { value: 'invisible', label: 'Appear offline' }], value: u.status });
  const body = h('div', { class: 'stack' }, preview, err,
    h('div', { class: 'field' }, h('label', {}, 'Display name'), name),
    h('div', { class: 'field' }, h('label', {}, 'About you'), bio),
    h('div', { class: 'field' }, h('label', {}, 'Status'), status));
  modal(body, { title: 'Edit profile', actions: [{ label: 'Cancel' }, { label: 'Save', primary: true, async onClick() {
    showError(err, '');
    try { await auth.updateProfile({ displayName: name.value, bio: bio.value, status: status.value }); toast('Profile saved', { type: 'ok' }); return true; } catch (e) { showError(err, e.message); return false; }
  } }] });
}

function openPasswordDialog() {
  const cur = h('input', { class: 'input', type: 'password', autocomplete: 'current-password' });
  const next = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: `At least ${auth.features.minPasswordLength} characters` });
  const err = errorBox();
  modal(h('div', { class: 'stack' }, err, h('div', { class: 'field' }, h('label', {}, 'Current password'), cur), h('div', { class: 'field' }, h('label', {}, 'New password'), next), h('p', { class: 'hint' }, 'Other signed-in devices are signed out when you change it.')), {
    title: 'Change password',
    actions: [{ label: 'Cancel' }, { label: 'Change password', primary: true, async onClick() {
      showError(err, '');
      try { const r = await auth.changePassword(cur.value, next.value); toast(r.message || 'Password changed', { type: 'ok' }); return true; } catch (e) { showError(err, e.message); return false; }
    } }],
  });
}

/** Small button for headers: avatar and name, or "Sign in". */
export function accountChip({ onSignedIn } = {}) {
  const btn = h('button', { class: 'btn btn-ghost', type: 'button' });
  const paint = () => {
    if (!auth.ready) { btn.replaceChildren(h('span', { class: 'spinner' })); return; }
    if (auth.user) btn.replaceChildren(avatarEl(auth.user, { size: 'sm' }), h('span', { class: 'truncate hide-sm', translate: 'no' }, auth.user.displayName));
    else btn.replaceChildren(icon('user'), h('span', { class: 'hide-sm' }, auth.offline ? 'Server offline' : 'Sign in'));
    btn.title = auth.user ? `${auth.user.displayName} (${auth.user.isGuest ? 'guest' : '@' + auth.user.username})` : auth.offline ? auth.error : 'Sign in or create an account';
  };
  btn.addEventListener('click', async () => {
    if (!auth.user) { const u = await openAuthDialog(); if (u) onSignedIn?.(u); return; }
    const { contextMenu } = await import('../core/ui.js');
    contextMenu([
      { label: 'Edit profile', icon: 'user', onClick: openProfileEditor },
      auth.user.isGuest ? { label: 'Create an account', icon: 'user-plus', onClick: () => openAuthDialog({ tab: 'signup' }) } : { label: 'Change password', icon: 'key', onClick: openPasswordDialog },
      { separator: true },
      { label: 'Sign out', icon: 'logout', danger: true, onClick: () => auth.logout() },
    ], { anchor: btn, align: 'right' });
  });
  auth.on('change', paint);
  paint();
  return btn;
}

// ---------------------------------------------------------------- settings "account" panel
registerSettingRenderer('account', () => {
  const root = h('div', { class: 'stack' });
  const paint = () => {
    const u = auth.user;
    if (!auth.ready) return mount(root, h('div', { class: 'skeleton', style: { height: '5rem' } }));
    if (auth.offline) return mount(root, h('div', { class: 'notice warn' }, icon('wifi-off'), h('div', {}, h('strong', {}, 'The AWprox X server is not reachable. '), auth.error, ' Accounts and Messenger need it; local settings still work.')));
    if (!u) {
      return mount(root, h('div', { class: 'row', style: { flexWrap: 'wrap' } }, h('div', { class: 'grow muted' }, 'You are not signed in. Sign in to sync your settings, use Messenger.'),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openAuthDialog() }, 'Sign in or create account')));
    }
    return mount(root,
      h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '1rem' } }, avatarEl(u, { size: 'lg' }), h('div', { class: 'grow' }, h('div', { style: { fontWeight: 650, fontSize: '1.05rem' }, translate: 'no' }, u.displayName, userTags(u)), h('div', { class: 'muted' }, u.isGuest ? 'Guest session (expires after a few days)' : `@${u.username}${u.email ? ` · ${u.email}` : ''}`), h('div', { class: 'row', style: { marginTop: '0.4rem' } }, u.isGuest ? h('span', { class: 'chip warn' }, 'Guest') : h('span', { class: 'chip ok' }, 'Account'), u.role === 'admin' ? h('span', { class: 'chip accent' }, 'Administrator') : null))),
      h('div', { class: 'row', style: { flexWrap: 'wrap' } },
        h('button', { class: 'btn', type: 'button', onclick: openProfileEditor }, icon('edit'), 'Edit profile'),
        u.isGuest ? h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openAuthDialog({ tab: 'signup' }) }, icon('user-plus'), 'Create account') : h('button', { class: 'btn', type: 'button', onclick: openPasswordDialog }, icon('key'), 'Change password'),
        h('button', { class: 'btn btn-danger', type: 'button', onclick: () => auth.logout() }, icon('logout'), 'Sign out')));
  };
  auth.on('change', paint);
  paint();
  return root;
});

registerSettingAction('sessions', async () => {
  if (!auth.user) throw new Error('Sign in first.');
  const { sessions } = await auth.sessions();
  const rows = sessions.map((s) => h('tr', {}, h('td', {}, s.current ? h('span', { class: 'chip ok' }, 'This device') : ''), h('td', { class: 'muted', style: { fontSize: '0.8rem' } }, (s.userAgent || 'Unknown device').slice(0, 60)), h('td', { class: 'mono dim', style: { fontSize: '0.78rem' } }, s.ip), h('td', { class: 'dim', style: { fontSize: '0.78rem' } }, new Date(s.lastSeenAt).toLocaleString(locale()))));
  modal(h('div', { class: 'stack-sm' }, h('table', { class: 'table' }, h('thead', {}, h('tr', {}, ['', 'Device', 'IP', 'Last active'].map((x) => h('th', {}, x)))), h('tbody', {}, rows))), {
    title: 'Signed-in devices', width: 'min(42rem, 100%)',
    actions: [{ label: 'Sign out other devices', danger: true, async onClick() { if (await confirmDialog({ title: 'Sign out other devices?', confirmText: 'Sign out others', danger: true })) { await auth.revokeOthers(); toast('Other devices were signed out', { type: 'ok' }); return true; } return false; } }, { label: 'Close', primary: true }],
  });
});
