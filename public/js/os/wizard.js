/* First-run setup: exactly 8 steps, each with a live picture of what it changes, saved progress and safe skips. */
import { h, mount, uid } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { logoEl } from '../core/brand.js';
import { prefs } from '../core/prefs.js';
import { auth } from '../core/auth.js';
import { toast, toggle, selectInput } from '../core/ui.js';
import { ACCENTS, LOCALES, SETTINGS_BY_ID } from '../core/settings-schema.js';
import { formatTime, formatDate, locale } from '../core/theme.js';
import { openAuthDialog, avatarEl } from '../ui/account.js';
import { themeCards } from '../ui/settings-panel.js';
import { createConnectPanel } from '../proxy/connect-panel.js';
import { runtime } from '../proxy/runtime.js';
import { profiles } from '../proxy/profiles.js';
import { APPS, appTile } from './apps.js';
import { profile, keep } from './profile.js';
import { wallpaperCss, WALLPAPERS } from './wallpapers.js';
import { wallpaperPicker } from './apps/settings.js';
import { miniDesktop } from './mini.js';

const TOTAL = 8;

function row(label, desc, control) {
  return h('div', { class: 'wiz-row' }, h('div', { class: 'grow' }, h('div', { class: 'wiz-label' }, label), desc ? h('div', { class: 'wiz-desc' }, desc) : null), control);
}
const flip = (id, label, desc) => {
  const t = toggle({ checked: prefs.get(id), label, onChange: (v) => prefs.set(id, v) });
  const off = prefs.on(`change:${id}`, (v) => { if (t.isConnected) t.input.checked = v; else off(); }); // another region has another clock
  return row(label, desc, t);
};
const pick = (id, label, desc) => row(label, desc, selectInput({ options: SETTINGS_BY_ID.get(id).options, value: prefs.get(id), label, onChange: (v) => prefs.set(id, v) }));
const rows = (...list) => h('div', { class: 'wiz-rows' }, list);

/** Runs the setup in `root`. Resolves when the person finishes it; the screen stays until the kernel clears it. */
export function runWizard(root) {
  return new Promise((resolve) => {
    let step = Math.min(TOTAL - 1, Math.max(0, Number(profile.data.setupStep) || 0));
    const draft = profile.data.setupDraft || {};
    const cleanups = [];
    const clean = () => cleanups.splice(0).forEach((fn) => { try { fn(); } catch { /* ignore */ } });

    const bg = h('div', { class: 'wiz-bg' });
    const rail = h('ol', { class: 'wiz-rail', 'aria-label': 'Steps' });
    const count = h('div', { class: 'wiz-count dim' });
    const title = h('h1', { class: 'wiz-title', tabindex: -1 });
    const sub = h('p', { class: 'wiz-sub' });
    const bodyEl = h('div', { class: 'wiz-body' });
    const err = h('div', { class: 'wiz-err error-text', hidden: true, role: 'alert' });
    const backBtn = h('button', { class: 'btn btn-lg btn-ghost', type: 'button', onclick: () => go(step - 1) }, icon('arrow-left'), 'Back');
    const skipBtn = h('button', { class: 'btn btn-lg btn-ghost', type: 'button', onclick: () => go(step + 1) }, 'Skip this step');
    const nextBtn = h('button', { class: 'btn btn-primary btn-lg', type: 'button', onclick: () => next() });
    const show = h('div', { class: 'wiz-show' });
    const el = h('div', { class: 'wiz', role: 'dialog', 'aria-label': 'Set up AWprox OS' }, bg,
      h('section', { class: 'wiz-main' },
        h('header', { class: 'wiz-top' }, h('div', { class: 'wiz-brand' }, logoEl(30), h('span', {}, 'AWprox ', h('b', {}, 'OS'))), rail),
        h('div', { class: 'wiz-step' }, count, title, sub, bodyEl), err,
        h('div', { class: 'wiz-nav' }, backBtn, h('span', { class: 'grow' }), skipBtn, nextBtn)),
      show);
    root.replaceChildren(el);
    const offBg = prefs.watch(['wallpaper.id', 'appearance.theme'], (id, theme) => wallpaperCss(id, theme).then((css) => { bg.style.backgroundImage = css; }));

    // ------------------------------------------------------------- the pictures at the right
    const desktop = () => { const m = miniDesktop(); cleanups.push(m.destroy); return m; };
    const clock = () => {
      const time = h('div', { class: 'wiz-time' }); const date = h('div', { class: 'wiz-date' }); const number = h('div', { class: 'wiz-number' });
      const paint = () => { const d = new Date(); time.textContent = formatTime(d); date.textContent = formatDate(d); number.textContent = `${(1234567.89).toLocaleString(locale())} · ${d.toLocaleDateString(locale())}`; };
      const timer = setInterval(paint, 1000);
      cleanups.push(prefs.watch(['appearance.locale', 'appearance.clock24'], paint), () => clearInterval(timer));
      return h('div', { class: 'wiz-hello' }, time, date, number);
    };
    let paintPerson = () => {};
    const person = () => {
      const card = h('div', { class: 'wiz-person' });
      paintPerson = () => {
        const u = auth.user && !auth.user.isGuest ? auth.user : null;
        const name = u?.displayName || draft.displayName || profile.data.displayName || 'Guest';
        mount(card, avatarEl(u || { displayName: name, avatarColor: profile.data.avatarColor }, { size: 'lg' }), h('strong', { translate: keep(name) }, name), h('span', { translate: 'no' }, profile.data.deviceName));
      };
      paintPerson();
      return h('div', { class: 'wiz-hello' }, h('div', { class: 'wiz-time small' }, formatTime(new Date())), card);
    };
    const path = () => {
      const box = h('div', { class: 'wiz-path' });
      const paint = () => {
        const on = runtime.status === 'ready';
        const stop = (ic, name, note) => h('div', { class: 'wiz-stop' }, h('span', {}, icon(ic)), h('strong', {}, name), h('small', {}, note));
        mount(box, stop('laptop', 'This browser', location.protocol === 'https:' ? 'encrypted' : 'local'), h('i', { class: on ? 'on' : '' }), stop('shield-check', 'AWprox', on ? `connected${runtime.latencyMs != null ? `, ${runtime.latencyMs} ms` : ''}` : 'not connected yet'), h('i', { class: on ? 'on' : '' }), stop('globe', 'Websites', 'see the server\'s address'));
      };
      cleanups.push(runtime.on('status', paint), runtime.on('latency', paint));
      paint();
      return box;
    };

    // ------------------------------------------------------------- steps
    const steps = [
      {
        id: 'welcome', title: 'Welcome', sub: 'A desktop in your browser: web, files, notes, games and chat, with a proxy you control. First, your language and region.', show: clock,
        render: () => rows(
          pick('appearance.locale', 'Language and region', 'The language of AWprox, and how dates, times and numbers look.'),
          flip('appearance.clock24', '24-hour clock'),
          flip('events.epilepsy', 'Epilepsy mode', 'Blocks admin screen effects such as Disto and Disco on this device, and turns off animations. You can change it any time in Settings, Live events.')),
      },
      {
        id: 'device', title: 'Name this device', sub: 'This is how the desktop is labelled. It stays on this device.', show: person,
        render() {
          const input = h('input', { class: 'input wiz-big', id: 'wiz-device', value: draft.deviceName ?? profile.data.deviceName, maxlength: 15, autocomplete: 'off', spellcheck: false });
          input.addEventListener('input', () => { draft.deviceName = input.value; });
          return h('div', { class: 'wiz-stack' }, h('div', { class: 'field' }, h('label', { for: 'wiz-device' }, 'Device name'), input, h('div', { class: 'hint' }, '1 to 15 letters, numbers or dashes.')),
            h('div', {}, h('button', { class: 'btn', type: 'button', onclick: () => { input.value = `AWPROX-${uid().slice(0, 5).toUpperCase()}`; draft.deviceName = input.value; } }, icon('refresh'), 'Suggest another name')));
        },
        validate() {
          const v = (draft.deviceName ?? profile.data.deviceName).trim();
          if (!/^[A-Za-z0-9-]{1,15}$/.test(v)) return 'Use 1 to 15 letters, numbers or dashes.';
          profile.patch({ deviceName: v });
          return null;
        },
      },
      {
        id: 'account', title: 'Who is using this desktop?', sub: 'Sign in to sync settings and use Messenger, or stay a guest on this device.', show: person,
        render() {
          const out = h('div', { class: 'wiz-stack' });
          const paint = () => {
            const u = auth.user && !auth.user.isGuest ? auth.user : null;
            const server = !auth.offline;
            const name = h('input', { class: 'input wiz-big', id: 'wiz-name', value: draft.displayName ?? profile.data.displayName ?? '', maxlength: 40, placeholder: 'What should we call you?' });
            name.addEventListener('input', () => { draft.displayName = name.value; paintPerson(); });
            const choice = (ic, t, d, onClick, { disabled = false, on = false } = {}) => h('button', { class: `wiz-choice ${on ? 'on' : ''}`, type: 'button', disabled, 'aria-pressed': String(on), onclick: onClick }, icon(ic), h('div', {}, h('strong', {}, t), h('div', { class: 'wiz-desc' }, d)));
            mount(out,
              u ? h('div', { class: 'wiz-row' }, avatarEl(u), h('div', { class: 'grow' }, h('strong', {}, `Signed in as ${u.displayName}`), h('div', { class: 'wiz-desc' }, `@${u.username}`)), h('span', { class: 'chip ok' }, 'Account')) : null,
              u ? null : h('div', { class: 'wiz-choices' },
                choice('login', 'Sign in', server ? 'Use an existing AWprox X account.' : 'The server is not reachable.', async () => { const r = await openAuthDialog({ tab: 'login' }); if (r) { profile.patch({ mode: r.isGuest ? 'guest' : 'account' }); paint(); } }, { disabled: !server }),
                choice('user-plus', 'Create an account', server ? 'Sync settings and unlock Messenger.' : 'Needs the AWprox X server.', async () => { const r = await openAuthDialog({ tab: 'signup' }); if (r) { profile.patch({ mode: 'account' }); paint(); } }, { disabled: !server || !auth.features.signups }),
                choice('user', 'Continue as guest', 'Everything stays on this device. You can sign in later.', () => { draft.guest = true; profile.patch({ mode: 'guest' }); paint(); }, { on: draft.guest !== false && !u })),
              !server ? h('div', { class: 'notice warn' }, icon('wifi-off'), h('div', {}, 'The AWprox X server did not answer, so accounts are unavailable right now. You can still finish setup as a guest.')) : null,
              h('div', { class: 'field' }, h('label', { for: 'wiz-name' }, 'Your name'), name));
            paintPerson();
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
        id: 'theme', title: 'Choose your look', sub: 'Pick a theme and an accent colour. You can change both any time.', show: desktop,
        render() {
          const themes = themeCards();
          const swatches = h('div', { class: 'set-swatches', role: 'radiogroup', 'aria-label': 'Accent colour' });
          cleanups.push(themes.destroy, prefs.watch('appearance.accent', (cur) => mount(swatches, ACCENTS.map((a) => h('button', { class: `swatch ${cur === a.id ? 'on' : ''}`, type: 'button', role: 'radio', 'aria-checked': String(cur === a.id), 'aria-label': a.label, 'data-tip': a.label, style: { '--c': a.color }, onclick: () => prefs.set('appearance.accent', a.id) }, cur === a.id ? icon('check') : null)))));
          return h('div', { class: 'wiz-stack' }, themes, h('div', { class: 'wiz-rows' }, h('div', { class: 'wiz-row tall' }, h('div', { class: 'wiz-label' }, 'Accent colour'), swatches), flip('appearance.glass', 'Glass transparency', 'Frosted panels. Turn off for solid ones.'), flip('appearance.animations', 'Animations', 'Smooth window and menu motion.')));
        },
      },
      {
        id: 'wallpaper', title: 'Pick a wallpaper', sub: 'The picture at the right changes as you choose. Some have a day and a night version.', optional: true, show: desktop,
        render() { const p = wallpaperPicker(); cleanups.push(p.destroy); return p; },
      },
      {
        id: 'desktop', title: 'Desktop, taskbar and startup', sub: 'Decide how the taskbar looks and which apps start with you.', optional: true, show: desktop,
        render() {
          const list = (label, id, ordered) => h('div', {}, h('div', { class: 'wiz-label wiz-gap' }, label), h('div', { class: 'app-list' }, APPS.map((a) => h('label', { class: 'app-list-row checkbox' }, appTile(a, 26), h('span', { class: 'grow' }, a.name), h('input', { type: 'checkbox', checked: prefs.get(id).includes(a.id), onchange: (e) => {
            const now = prefs.get(id).filter((x) => x !== a.id);
            prefs.set(id, e.target.checked ? [...now, a.id] : now);
            if (ordered) prefs.set(id, APPS.map((x) => x.id).filter((x) => prefs.get(id).includes(x)));
          } })))));
          return h('div', { class: 'wiz-stack' }, rows(pick('dock.style', 'Taskbar style'), pick('dock.align', 'Apps on the taskbar'), flip('dock.autohide', 'Auto-hide the taskbar', 'It slides away until you move to the bottom edge.'), flip('startup.restoreSession', 'Restore windows after restart')),
            h('div', { class: 'wiz-cols' }, list('Apps in the taskbar', 'dock.pinned', true), list('Open at startup', 'startup.apps')));
        },
      },
      {
        id: 'proxy', title: 'Connect the proxy', sub: 'The browser uses the AWprox engine on this server. The test makes a real request.', optional: true, show: path,
        render() {
          const wrap = h('div', { class: 'wiz-stack' });
          profiles.loadInfo().then(() => {
            const b = profiles.builtin();
            const panel = createConnectPanel({ compact: true });
            cleanups.push(panel.destroy);
            mount(wrap,
              b.available ? null : h('div', { class: 'notice warn' }, icon('alert'), h('div', {}, b.unavailableReason || 'The proxy is turned off on this server.')),
              panel.el,
              h('p', { class: 'hint' }, 'A proxy does not make you anonymous: the server operator can see which sites you visit.'));
          });
          mount(wrap, h('div', { class: 'skeleton', style: { height: '9rem' } }));
          return wrap;
        },
      },
      {
        id: 'finish', title: 'Privacy and review', sub: 'AWprox X sends no analytics. Choose what stays on this device, then finish.', show: desktop,
        render() {
          const pinInput = (label, key) => { const i = h('input', { class: 'input', type: 'password', inputmode: 'numeric', maxlength: 12, placeholder: label, 'aria-label': label, autocomplete: 'off' }); i.addEventListener('input', () => { draft[key] = i.value; }); return i; };
          const theme = SETTINGS_BY_ID.get('appearance.theme').options.find((o) => o.value === prefs.get('appearance.theme')).label;
          const summary = [['Device', profile.data.deviceName, 1], ['Name', draft.displayName || profile.data.displayName || 'Guest', 2], ['Account', auth.user && !auth.user.isGuest ? `@${auth.user.username}` : 'Guest on this device', 2], ['Look', `${theme}, ${ACCENTS.find((a) => a.id === prefs.get('appearance.accent'))?.label}`, 3], ['Wallpaper', WALLPAPERS.find((w) => w.id === prefs.get('wallpaper.id'))?.name || 'Your image', 4], ['Taskbar', `${prefs.get('dock.pinned').length} apps${prefs.get('dock.autohide') ? ', auto-hide' : ''}`, 5], ['Proxy', profiles.active()?.name || 'This server (built-in)', 6]];
          return h('div', { class: 'wiz-stack' },
            rows(flip('browser.saveHistory', 'Save browsing history', 'Stays on this device.'), flip('privacy.clearOnExit', 'Clear data when closing', 'Removes history and proxy site data.'), flip('privacy.incognitoDefault', 'Open new tabs in incognito'), flip('chat.readReceipts', 'Send read receipts in chat')),
            h('div', {}, h('div', { class: 'wiz-label wiz-gap' }, 'Lock screen PIN'), h('div', { class: 'wiz-pins' }, pinInput('PIN, 4 to 12 digits (optional)', 'pin1'), pinInput('Repeat the PIN', 'pin2'))),
            rows(pick('security.lockMinutes', 'Lock after inactivity')),
            h('div', {}, h('div', { class: 'wiz-label wiz-gap' }, 'Review'), h('div', { class: 'wiz-review' }, summary.map(([k, v, s]) => h('div', { class: 'wiz-rev-row' }, h('span', { class: 'dim' }, k), h('span', { class: 'truncate' }, String(v)), h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': `Edit ${k}`, onclick: () => go(s) }, 'Edit'))))));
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
    function render({ focus = true } = {}) {
      const s = steps[step];
      clean();
      paintPerson = () => {};
      count.textContent = `Step ${step + 1} of ${TOTAL}`;
      title.textContent = s.title;
      sub.textContent = s.sub;
      err.hidden = true;
      mount(show, s.show());
      mount(bodyEl, s.render());
      bodyEl.scrollTop = 0;
      mount(rail, steps.map((x, i) => h('li', { class: i === step ? 'cur' : i < step ? 'done' : '' }, h('button', { type: 'button', disabled: i > step, 'aria-label': `Step ${i + 1}: ${x.title}`, 'data-tip': x.title, 'data-tip-pos': 'bottom', 'aria-current': i === step ? 'step' : null, onclick: () => go(i) }))));
      const box = title.parentElement;
      box.classList.remove('turn'); void box.offsetWidth; box.classList.add('turn');
      backBtn.hidden = step === 0;
      skipBtn.hidden = !s.optional || s.last;
      mount(nextBtn, s.last ? icon('check') : null, s.last ? 'Finish setup' : step === 0 ? 'Get started' : 'Next', s.last ? null : icon('arrow-right'));
      profile.patch({ setupStep: step, setupDraft: { ...draft, pin1: undefined, pin2: undefined } });
      if (focus) title.focus({ preventScroll: true }); // a screen reader reads the new step; Tab goes on into it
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
      if (s.last) finish(); else go(step + 1);
    }

    function finish() {
      profile.patch({ setupDone: true, setupStep: TOTAL, setupDraft: {}, displayName: profile.data.displayName || draft.displayName || 'Guest' });
      clean();
      offBg();
      toast('Setup complete', { body: 'Welcome to AWprox OS.', type: 'ok' });
      resolve(); // the kernel fades this screen away over the desktop
    }

    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !['checkbox', 'file'].includes(e.target.type)) { e.preventDefault(); next(); } });
    render({ focus: false });
  });
}
