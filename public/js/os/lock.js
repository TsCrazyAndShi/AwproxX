/* Lock screen: clock, profile, optional PIN, and account sign-in. */
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { auth } from '../core/auth.js';
import { prefs } from '../core/prefs.js';
import { formatTime, formatDate } from '../core/theme.js';
import { confirmDialog } from '../core/ui.js';
import { go } from '../core/views.js';
import { avatarEl, openAuthDialog } from '../ui/account.js';
import { profile, keep } from './profile.js';
import { ERASE } from './recovery.js';
import { wallpaperCss } from './wallpapers.js';

/**
 * Shows the lock screen over everything. Resolves when the user unlocks; it stays until the layer is cleared (kernel.js).
 * `onErase()`: offers to erase everything, in front of recovery mode, for somebody who forgot the PIN.
 */
export function showLockScreen(root, { reason = '', onErase = null } = {}) {
  return new Promise((resolve) => {
    const clock = h('div', { class: 'lock-time' });
    const date = h('div', { class: 'lock-date' });
    const tick = () => { const d = new Date(); clock.textContent = formatTime(d); date.textContent = formatDate(d); };
    tick();
    const timer = setInterval(tick, 1000);
    const pin = h('input', { class: 'lock-pin', type: 'password', inputmode: 'numeric', autocomplete: 'off', maxlength: 12, placeholder: 'PIN', 'aria-label': 'PIN' });
    const msg = h('div', { class: 'lock-msg', 'aria-live': 'polite' }, reason);
    const account = h('div', { class: 'lock-account' });
    const small = (cls, text, onclick) => h('button', { class: `btn btn-sm btn-ghost ${cls}`, type: 'button', onclick }, text);
    const more = h('div', { class: 'lock-more' }, onErase ? small('lock-erase', 'Forgot the PIN? Erase everything', async () => { if (await confirmDialog({ ...ERASE, confirmText: 'Erase everything', danger: true })) await onErase().catch((err) => { msg.textContent = `Nothing was erased. ${err.message}`; }); }) : null);
    const name = auth.user?.displayName || profile.data.displayName || 'Guest';
    const user = { displayName: name, avatarColor: profile.data.avatarColor, avatarUrl: auth.user?.avatarUrl };

    const el = h('div', { class: 'lock', role: 'dialog', 'aria-label': 'Lock screen' },
      h('div', { class: 'lock-bg' }),
      h('div', { class: 'lock-top' }, clock, date),
      h('div', { class: 'lock-card' }, avatarEl(user, { size: 'lg' }), h('div', { class: 'lock-name', translate: keep(name) }, name), h('div', { class: 'lock-dev', translate: 'no' }, profile.data.deviceName),
        profile.hasPin ? h('form', { class: 'lock-form', onsubmit: async (e) => {
          e.preventDefault();
          const r = await profile.verifyPin(pin.value);
          if (r.ok) return finish();
          pin.value = '';
          msg.textContent = r.wait ? `Too many tries. Wait ${r.wait} seconds.` : 'That PIN is not right.';
          if (!more.firstChild) more.append(small('lock-forgot', 'Forgot the PIN?', () => go('/os?recovery=1')));
          pin.classList.remove('shake'); void pin.offsetWidth; pin.classList.add('shake');
          return undefined;
        } }, pin, h('button', { class: 'btn btn-primary btn-icon', type: 'submit', 'aria-label': 'Unlock' }, icon('arrow-right')))
          : h('button', { class: 'btn btn-primary btn-lg lock-open', type: 'button', onclick: finish }, icon('unlock'), 'Unlock'),
        msg, more, account),
      h('div', { class: 'lock-foot' }, 'AWprox OS', h('button', { class: 'btn btn-icon btn-ghost', type: 'button', 'aria-label': 'Restart AWprox OS', 'data-tip': 'Restart', onclick: () => location.reload() }, icon('power'))));
    root.append(el);
    el.addEventListener('keydown', (e) => { if (e.key === ' ' && e.altKey) e.preventDefault(); }); // Alt+Space (Start) must not press Unlock

    function paintAccount() {
      if (!auth.ready) return mount(account);
      if (!auth.user && !auth.offline && profile.data.mode === 'account') {
        mount(account, h('div', { class: 'notice warn' }, icon('info'), h('div', {}, 'Your account session ended. You can unlock the desktop, but Messenger needs you to sign in.')), profile.hasPin ? null /* another account could take the notes along */ : h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => { const u = await openAuthDialog(); if (u) { profile.patch({ mode: u.isGuest ? 'guest' : 'account' }); paintAccount(); } } }, 'Sign in'));
      } else if (auth.offline) {
        mount(account, h('div', { class: 'dim', style: { fontSize: '0.8rem' } }, 'The AWprox X server is not reachable. Local features still work.'));
      } else mount(account);
    }
    auth.on('change', paintAccount);
    auth.refresh().then(paintAccount);
    paintAccount();
    wallpaperCss(prefs.get('wallpaper.id'), prefs.get('appearance.theme')).then((css) => { el.querySelector('.lock-bg').style.backgroundImage = css; });
    setTimeout(() => (profile.hasPin ? pin : el.querySelector('.btn-primary')).focus(), 60);

    function finish() {
      clearInterval(timer);
      auth.off('change', paintAccount);
      resolve(); // the kernel fades the screen away over what comes next
    }
    document.addEventListener('keydown', function onKey(e) { if (!el.isConnected) return document.removeEventListener('keydown', onKey); if (!profile.hasPin && !e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'Enter' || e.key === ' ') && document.activeElement === document.body) finish(); return undefined; });
  });
}
