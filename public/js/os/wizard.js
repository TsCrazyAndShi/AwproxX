/* First-run setup wizard: exactly 8 steps, live preview, saved progress and safe skips. */
import { h, mount, uid } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { logoEl } from '../core/brand.js';
import { prefs } from '../core/prefs.js';
import { auth } from '../core/auth.js';
import { toast, toggle, selectInput } from '../core/ui.js';
import { ACCENTS, LOCALES } from '../core/settings-schema.js';
import { locale } from '../core/theme.js';
import { openAuthDialog, avatarEl } from '../ui/account.js';
import { createConnectPanel } from '../proxy/connect-panel.js';
import { profiles } from '../proxy/profiles.js';
import { APPS, appTile } from './apps.js';
import { profile } from './profile.js';
import { wallpaperCss } from './wallpapers.js';
import { wallpaperPicker } from './apps/settings.js';

const TOTAL = 8;

function row(label, desc, control) {
  return h('div', { class: 'wiz-row' }, h('div', { class: 'grow' }, h('div', { class: 'wiz-label' }, label), desc ? h('div', { class: 'wiz-desc' }, desc) : null), control);
}

/** Runs the wizard in `root`. Resolves when the user finishes it. */
export function runWizard(root) {
  return new Promise((resolve) => {
    let step = Math.min(TOTAL - 1, Math.max(0, Number(profile.data.setupStep) || 0));
    const draft = profile.data.setupDraft || {};
    const cleanups = [];

    const bg = h('div', { class: 'wiz-bg' });
    const rail = h('ol', { class: 'wiz-rail' });
    const title = h('h1', { class: 'wiz-title' });
    const sub = h('p', { class: 'wiz-sub' });
    const bodyEl = h('div', { class: 'wiz-body' });
    const err = h('div', { class: 'wiz-err error-text', hidden: true, role: 'alert' });
    const backBtn = h('button', { class: 'btn', type: 'button', onclick: () => go(step - 1) }, icon('arrow-left'), 'Back');
    const skipBtn = h('button', { class: 'btn btn-ghost', type: 'button' }, 'Skip this step');
    const nextBtn = h('button', { class: 'btn btn-primary btn-lg', type: 'button' }, 'Next');
    const progress = h('div', { class: 'wiz-progress' }, h('span'));
    const card = h('div', { class: 'wiz-card' },
      h('aside', { class: 'wiz-side' }, h('div', { class: 'wiz-brand' }, logoEl(34), h('span', {}, 'AWprox ', h('b', {}, 'OS'))), rail, h('div', { class: 'wiz-side-foot dim' }, 'Your progress is saved. You can close this tab and come back.')),
      h('section', { class: 'wiz-main' }, progress, h('div', { class: 'wiz-count dim' }), title, sub, bodyEl, err, h('div', { class: 'wiz-nav' }, backBtn, h('span', { class: 'grow' }), skipBtn, nextBtn)));
    const el = h('div', { class: 'wiz', role: 'dialog', 'aria-label': 'Set up AWprox OS' }, bg, card);
    root.replaceChildren(el);
    const paintBg = () => wallpaperCss(prefs.get('wallpaper.id')).then((css) => { bg.style.backgroundImage = css; });
    paintBg();
    cleanups.push(prefs.on('change:wallpaper.id', paintBg));

    // ------------------------------------------------------------- steps
    const steps = [
      {
        id: 'welcome', title: 'Welcome', sub: 'Choose your language and region to get started.',
        render() {
          const preview = h('div', { class: 'wiz-preview mono' });
          const paint = () => {
            const d = new Date(); const l = locale();
            preview.textContent = `${d.toLocaleTimeString(l, { hour: 'numeric', minute: '2-digit', hour12: !prefs.get('appearance.clock24') })}   ${d.toLocaleDateString(l, { weekday: 'long', month: 'long', day: 'numeric' })}   ${(1234567.89).toLocaleString(l)}`;
          };
          paint();
          return h('div', { class: 'wiz-stack' },
            h('div', { class: 'wiz-hero' }, logoEl(88), h('div', {}, h('div', { class: 'wiz-hero-t' }, 'A desktop in your browser'), h('div', { class: 'muted' }, 'Browser, files, notes, games and chat, with a proxy you control.'))),
            row('Epilepsy mode', 'Blocks admin screen effects such as Disto and Disco on this device, and turns off animations. You can change it any time in Settings, Live events.', toggle({ checked: prefs.get('events.epilepsy'), label: 'Epilepsy mode', onChange: (v) => prefs.set('events.epilepsy', v) })),
            row('Language and region', 'Sets how dates, times and numbers look. The interface text itself is English.', selectInput({ options: LOCALES, value: prefs.get('appearance.locale'), label: 'Language and region', onChange: (v) => { prefs.set('appearance.locale', v); paint(); } })),
            row('24-hour clock', null, toggle({ checked: prefs.get('appearance.clock24'), label: '24-hour clock', onChange: (v) => { prefs.set('appearance.clock24', v); paint(); } })),
            h('div', { class: 'wiz-box' }, h('div', { class: 'dim', style: { fontSize: '0.78rem', marginBottom: '0.3rem' } }, 'Preview'), preview));
        },
      },
      {
        id: 'device', title: 'Name this device', sub: 'This is how the desktop is labelled. It stays on this device.',
        render() {
          const input = h('input', { class: 'input wiz-big', value: profile.data.deviceName, maxlength: 15, 'aria-label': 'Device name', autocomplete: 'off', spellcheck: false });
          input.addEventListener('input', () => { draft.deviceName = input.value; });
          return h('div', { class: 'wiz-stack' }, h('div', { class: 'field' }, h('label', {}, 'Device name'), input, h('div', { class: 'hint' }, '1 to 15 letters, numbers or dashes.')),
            h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { input.value = `AWPROX-${uid().slice(0, 5).toUpperCase()}`; draft.deviceName = input.value; } }, icon('refresh'), 'Suggest another name'));
        },
        validate() {
          const v = (draft.deviceName ?? profile.data.deviceName).trim();
          if (!/^[A-Za-z0-9-]{1,15}$/.test(v)) return 'Use 1 to 15 letters, numbers or dashes.';
          profile.patch({ deviceName: v });
          return null;
        },
      },
      {
        id: 'account', title: 'Who is using this desktop?', sub: 'Sign in to sync settings and use Messenger, or stay a guest on this device.',
        render() {
          const out = h('div', { class: 'wiz-stack' });
          const paint = () => {
            const u = auth.user && !auth.user.isGuest ? auth.user : null;
            const server = !auth.offline;
            const name = h('input', { class: 'input', value: draft.displayName ?? profile.data.displayName ?? '', maxlength: 40, placeholder: 'What should we call you?', 'aria-label': 'Display name' });
            name.addEventListener('input', () => { draft.displayName = name.value; });
            const choice = (ic, t, d, onClick, { disabled = false, on = false } = {}) => h('button', { class: `wiz-choice ${on ? 'on' : ''}`, type: 'button', disabled, onclick: onClick }, icon(ic), h('div', {}, h('strong', {}, t), h('div', { class: 'muted' }, d)));
            mount(out,
              u ? h('div', { class: 'wiz-box row' }, avatarEl(u), h('div', { class: 'grow' }, h('strong', {}, `Signed in as ${u.displayName}`), h('div', { class: 'muted' }, `@${u.username}`)), h('span', { class: 'chip ok' }, 'Account')) : null,
              u ? null : h('div', { class: 'wiz-choices' },
                choice('login', 'Sign in', server ? 'Use an existing AWprox X account.' : 'The server is not reachable.', async () => { const r = await openAuthDialog({ tab: 'login' }); if (r) { profile.patch({ mode: r.isGuest ? 'guest' : 'account' }); paint(); } }, { disabled: !server }),
                choice('user-plus', 'Create an account', server ? 'Sync settings and unlock Messenger.' : 'Needs the AWprox X server.', async () => { const r = await openAuthDialog({ tab: 'signup' }); if (r) { profile.patch({ mode: 'account' }); paint(); } }, { disabled: !server || !auth.features.signups }),
                choice('user', 'Continue as guest', 'Everything stays on this device. You can sign in later.', () => { draft.guest = true; profile.patch({ mode: 'guest' }); paint(); }, { on: draft.guest !== false && !u })),
              !server ? h('div', { class: 'notice warn' }, icon('wifi-off'), h('div', {}, 'The AWprox X server did not answer, so accounts are unavailable right now. You can still finish setup as a guest.')) : null,
              h('div', { class: 'field' }, h('label', {}, 'Your name'), name));
          };
          paint();
          cleanups.push(auth.on('change', paint));
          return out;
        },
        validate() {
          const name = (draft.displayName ?? profile.data.displayName ?? auth.user?.displayName ?? '').trim();
          if (!name) return 'Tell us what to call you.';
          profile.patch({ displayName: name, mode: auth.user && !auth.user.isGuest ? 'account' : 'guest' });
          return null;
        },
        optional: true,
      },
      {
        id: 'theme', title: 'Choose your look', sub: 'Pick a theme and an accent colour. You can change both any time.',
        render() {
          const themes = [['dark', 'Dark', '#0b121a', '#63e5cf'], ['amoled', 'AMOLED black', '#000', '#e11d48'], ['light', 'Light', '#f4f5f9', '#e11d48']];
          const wrap = h('div', { class: 'wiz-stack' });
          const paint = () => {
            mount(wrap,
              h('div', { class: 'wiz-themes' }, themes.map(([id, label, bgc]) => h('button', { class: `wiz-theme ${prefs.get('appearance.theme') === id ? 'on' : ''}`, type: 'button', 'aria-pressed': String(prefs.get('appearance.theme') === id), onclick: () => { prefs.set('appearance.theme', id); paint(); } }, h('span', { class: 'wiz-theme-prev', style: { background: bgc } }, h('i', { style: { background: 'var(--accent)' } }), h('i', { style: { background: id === 'light' ? '#14141c' : '#fff', opacity: 0.8, width: '40%' } })), h('span', {}, label)))),
              row('Accent colour', null, h('div', { class: 'set-swatches' }, ACCENTS.map((a) => h('button', { class: `swatch ${prefs.get('appearance.accent') === a.id ? 'on' : ''}`, type: 'button', 'aria-label': a.label, 'data-tip': a.label, style: { '--c': a.color }, onclick: () => { prefs.set('appearance.accent', a.id); paint(); } }, prefs.get('appearance.accent') === a.id ? icon('check') : null)))),
              row('Glass transparency', 'Frosted panels. Turn off for solid ones.', toggle({ checked: prefs.get('appearance.glass'), label: 'Glass transparency', onChange: (v) => prefs.set('appearance.glass', v) })),
              row('Animations', 'Smooth window and menu motion.', toggle({ checked: prefs.get('appearance.animations'), label: 'Animations', onChange: (v) => prefs.set('appearance.animations', v) })));
          };
          paint();
          return wrap;
        },
      },
      {
        id: 'wallpaper', title: 'Pick a wallpaper', sub: 'The background behind this window changes as you choose.', optional: true,
        render() { const p = wallpaperPicker(); cleanups.push(p.destroy); return p; },
      },
      {
        id: 'desktop', title: 'Desktop, taskbar and startup', sub: 'Decide how the taskbar behaves and which apps start with you.', optional: true,
        render() {
          const wrap = h('div', { class: 'wiz-stack' });
          const paint = () => {
            const pinned = new Set(prefs.get('dock.pinned'));
            const startup = new Set(prefs.get('startup.apps'));
            mount(wrap,
              row('Auto-hide the taskbar', 'It slides away until you move to the bottom edge.', toggle({ checked: prefs.get('dock.autohide'), label: 'Auto-hide', onChange: (v) => prefs.set('dock.autohide', v) })),
              row('Show app names', null, toggle({ checked: prefs.get('dock.labels'), label: 'Show app names', onChange: (v) => prefs.set('dock.labels', v) })),
              h('div', { class: 'wiz-cols' },
                h('div', {}, h('div', { class: 'wiz-label' }, 'Apps in the taskbar'), ...APPS.map((a) => h('label', { class: 'app-list-row checkbox' }, appTile(a, 26), h('span', { class: 'grow' }, a.name), h('input', { type: 'checkbox', checked: pinned.has(a.id), onchange: (e) => { const p = new Set(prefs.get('dock.pinned')); if (e.target.checked) p.add(a.id); else p.delete(a.id); prefs.set('dock.pinned', APPS.map((x) => x.id).filter((id) => p.has(id))); } })))),
                h('div', {}, h('div', { class: 'wiz-label' }, 'Open at startup'), ...APPS.map((a) => h('label', { class: 'app-list-row checkbox' }, appTile(a, 26), h('span', { class: 'grow' }, a.name), h('input', { type: 'checkbox', checked: startup.has(a.id), onchange: (e) => { const s = new Set(prefs.get('startup.apps')); if (e.target.checked) s.add(a.id); else s.delete(a.id); prefs.set('startup.apps', [...s]); } }))))),
              row('Restore windows after restart', null, toggle({ checked: prefs.get('startup.restoreSession'), label: 'Restore windows', onChange: (v) => prefs.set('startup.restoreSession', v) })));
          };
          paint();
          return wrap;
        },
      },
      {
        id: 'proxy', title: 'Connect the proxy', sub: 'The browser needs a proxy server. Test the built-in one or add your own. Nothing is pretended: the test makes a real request.', optional: true,
        render() {
          const wrap = h('div', { class: 'wiz-stack' });
          profiles.loadInfo().then(() => {
            const b = profiles.builtin();
            const panel = createConnectPanel({ compact: true });
            cleanups.push(panel.destroy);
            mount(wrap,
              row('Proxy engine', 'Scramjet is the newer, faster engine. Ultraviolet is the older, widely compatible one. Rammerhead rewrites pages on the server.', selectInput({ options: [{ value: 'scramjet', label: 'Scramjet' }, { value: 'ultraviolet', label: 'Ultraviolet' }, { value: 'rammerhead', label: 'Rammerhead' }], value: prefs.get('browser.engine'), label: 'Proxy engine', onChange: (v) => prefs.set('browser.engine', v) })),
              b.available ? h('div', { class: 'notice ok' }, icon('server'), h('div', {}, 'This server has a built-in Wisp/Bare proxy ready. Press Test, then Connect.')) : h('div', { class: 'notice warn' }, icon('alert'), h('div', {}, b.unavailableReason || 'No built-in proxy is available. Add a Wisp or Bare server below.')),
              panel.el,
              h('p', { class: 'hint' }, 'A proxy does not make you anonymous: the server operator can see which sites you visit.'));
          });
          mount(wrap, h('div', { class: 'skeleton', style: { height: '9rem' } }));
          return wrap;
        },
      },
      {
        id: 'finish', title: 'Privacy and review', sub: 'AWprox X sends no analytics. Choose what stays on this device, then finish.',
        render() {
          const wrap = h('div', { class: 'wiz-stack' });
          const pin1 = h('input', { class: 'input', type: 'password', inputmode: 'numeric', maxlength: 12, placeholder: 'Optional PIN (4-12 digits)', 'aria-label': 'PIN', autocomplete: 'off' });
          const pin2 = h('input', { class: 'input', type: 'password', inputmode: 'numeric', maxlength: 12, placeholder: 'Repeat PIN', 'aria-label': 'Repeat PIN', autocomplete: 'off' });
          pin1.addEventListener('input', () => { draft.pin1 = pin1.value; }); pin2.addEventListener('input', () => { draft.pin2 = pin2.value; });
          const paint = () => {
            const summary = [['Device', profile.data.deviceName, 1], ['Name', draft.displayName || profile.data.displayName || 'Guest', 2], ['Account', auth.user && !auth.user.isGuest ? `@${auth.user.username}` : 'Guest on this device', 2], ['Theme', `${prefs.get('appearance.theme')} / ${prefs.get('appearance.accent')}`, 3], ['Wallpaper', prefs.get('wallpaper.id'), 4], ['Taskbar', `${prefs.get('dock.pinned').length} apps${prefs.get('dock.autohide') ? ', auto-hide' : ''}`, 5], ['Proxy', `${prefs.get('browser.engine')} via ${profiles.active()?.name || 'built-in'}`, 6]];
            mount(wrap,
              h('div', { class: 'wiz-cols' },
                h('div', { class: 'stack-sm' }, h('div', { class: 'wiz-label' }, 'Privacy'),
                  row('Save browsing history', 'Stays on this device.', toggle({ checked: prefs.get('browser.saveHistory'), label: 'Save history', onChange: (v) => prefs.set('browser.saveHistory', v) })),
                  row('Clear data when closing', 'Removes history and proxy site data.', toggle({ checked: prefs.get('privacy.clearOnExit'), label: 'Clear on exit', onChange: (v) => prefs.set('privacy.clearOnExit', v) })),
                  row('Open new tabs in incognito', null, toggle({ checked: prefs.get('privacy.incognitoDefault'), label: 'Incognito by default', onChange: (v) => prefs.set('privacy.incognitoDefault', v) })),
                  row('Send read receipts in chat', null, toggle({ checked: prefs.get('chat.readReceipts'), label: 'Read receipts', onChange: (v) => prefs.set('chat.readReceipts', v) })),
                  h('div', { class: 'wiz-label', style: { marginTop: '0.8rem' } }, 'Lock screen PIN'), pin1, pin2,
                  row('Lock after inactivity', null, selectInput({ options: [{ value: '0', label: 'Never' }, { value: '5', label: '5 minutes' }, { value: '15', label: '15 minutes' }, { value: '30', label: '30 minutes' }], value: prefs.get('security.lockMinutes'), label: 'Lock after', onChange: (v) => prefs.set('security.lockMinutes', v) }))),
                h('div', { class: 'stack-sm' }, h('div', { class: 'wiz-label' }, 'Review'), h('div', { class: 'wiz-review' }, summary.map(([k, v, s]) => h('div', { class: 'wiz-rev-row' }, h('span', { class: 'dim' }, k), h('span', { class: 'truncate' }, String(v)), h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => go(s) }, 'Edit'))))),
              ));
          };
          paint();
          return wrap;
        },
        async validate() {
          const a = draft.pin1 || ''; const b = draft.pin2 || '';
          if (a || b) {
            if (a !== b) return 'The two PINs do not match.';
            try { await profile.setPin(a); } catch (e) { return e.message; }
          }
          return null;
        },
        last: true,
      },
    ];

    // ------------------------------------------------------------- navigation
    function paintRail() {
      mount(rail, steps.map((s, i) => h('li', { class: i === step ? 'cur' : i < step ? 'done' : '' }, h('button', { type: 'button', disabled: i > step, onclick: () => go(i), 'aria-current': i === step ? 'step' : null }, h('span', { class: 'wiz-num' }, i < step ? icon('check') : String(i + 1)), h('span', {}, s.title)))));
    }

    function render() {
      const s = steps[step];
      cleanups.splice(0).forEach((fn) => { try { fn(); } catch { /* ignore */ } });
      cleanups.push(prefs.on('change:wallpaper.id', paintBg));
      title.textContent = s.title;
      sub.textContent = s.sub;
      card.querySelector('.wiz-count').textContent = `Step ${step + 1} of ${TOTAL}`;
      progress.firstChild.style.width = `${((step + 1) / TOTAL) * 100}%`;
      err.hidden = true;
      mount(bodyEl, s.render());
      bodyEl.parentElement.classList.remove('turn'); void bodyEl.offsetWidth; bodyEl.parentElement.classList.add('turn');
      paintRail();
      backBtn.disabled = step === 0;
      skipBtn.hidden = !s.optional || s.last;
      nextBtn.textContent = s.last ? 'Finish setup' : 'Next';
      mount(nextBtn, s.last ? icon('check') : null, s.last ? 'Finish setup' : 'Next', s.last ? null : icon('arrow-right'));
      profile.patch({ setupStep: step, setupDraft: { ...draft, pin1: undefined, pin2: undefined } });
    }

    function go(i) {
      if (i < 0 || i >= TOTAL) return;
      step = i;
      render();
    }

    async function next() {
      const s = steps[step];
      const problem = s.validate ? await s.validate() : null;
      if (problem) { err.textContent = problem; err.hidden = false; return; }
      if (s.last) return finish();
      return go(step + 1);
    }

    async function finish() {
      profile.patch({ setupDone: true, setupStep: TOTAL, setupDraft: {}, displayName: profile.data.displayName || draft.displayName || 'Guest' });
      cleanups.splice(0).forEach((fn) => { try { fn(); } catch { /* ignore */ } });
      el.classList.add('out');
      setTimeout(() => { el.remove(); resolve(); }, 300);
      toast('Setup complete', { body: 'Welcome to AWprox OS.', type: 'ok' });
    }

    nextBtn.addEventListener('click', next);
    skipBtn.addEventListener('click', () => go(step + 1));
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !e.target.closest('.connect-skip')) { e.preventDefault(); next(); } });
    render();
  });
}
