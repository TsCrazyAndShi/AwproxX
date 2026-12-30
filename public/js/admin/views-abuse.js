/* Admin abuse: run screen effects on everyone (or one person). The server enforces each rank's limits and logs every use. */
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast } from '../core/ui.js';
import { prefs } from '../core/prefs.js';

const GROUPS = ['Seasonal', 'Screen', 'Color', 'Particles', 'Fun'];
const ROLE = { owner: 'Owner', coowner: 'Co-owner', admin: 'Admin' };

export async function abuseView(call) {
  let state = await call('/effects');
  const { catalog, limits } = state;
  const defaultSeconds = Math.min(15, limits.maxSeconds);
  const secondsOut = h('strong', {}, `${defaultSeconds}s`);
  const seconds = h('input', { class: 'fx-range', type: 'range', min: 3, max: limits.maxSeconds, step: 1, value: defaultSeconds, 'aria-label': 'How long, in seconds', oninput: () => { secondsOut.textContent = `${seconds.value}s`; } });
  const target = h('input', { class: 'input', placeholder: 'Everyone (or type a username)', maxlength: 40, autocapitalize: 'off', spellcheck: false, 'aria-label': 'Who it hits' });
  const shout = h('input', { class: 'input', placeholder: 'Words for Shout', maxlength: 80, 'aria-label': 'Words for Shout' });
  const emoji = h('input', { class: 'input', placeholder: 'Emoji for Emoji rain', maxlength: 12, value: '🎉', 'aria-label': 'Emoji for Emoji rain' });
  const onlineEl = h('span', {});
  const activeEl = h('div', { class: 'fx-active' });
  const noticeEl = h('div', {});

  async function fire(fx) {
    const body = { type: fx.id, seconds: Number(seconds.value) };
    if (target.value.trim()) body.target = target.value.trim();
    if (fx.input === 'text') { if (!shout.value.trim()) { toast('Type the words first', { type: 'warn', timeout: 2200 }); shout.focus(); return; } body.text = shout.value.trim(); }
    if (fx.input === 'emoji') body.text = emoji.value.trim() || '🎉';
    try {
      const { effect } = await call('/effects', { method: 'POST', body });
      const n = effect?.reached;
      if (n === 0) toast(`${fx.label} started, but no page can show it`, { body: 'No open page is connected to live events right now, including this one. Reload this page. If that does not help, the server or network may be blocking live connections.', type: 'warn', timeout: 7000 });
      else toast(`${fx.label} is live`, { body: `${body.target ? `On ${body.target}` : 'On everyone'}${typeof n === 'number' ? ` · ${n} open ${n === 1 ? 'page' : 'pages'}` : ''}`, type: 'ok', timeout: 1800 });
      await refresh();
    } catch (e) { toast(`${fx.label} did not start`, { body: e.message, type: 'err' }); }
  }

  const stopAll = async () => {
    try { const r = await call('/effects', { method: 'DELETE' }); toast(r.stopped ? `Stopped ${r.stopped}` : 'Nothing you can stop is running', { type: 'ok', timeout: 1600 }); await refresh(); }
    catch (e) { toast('Could not stop', { body: e.message, type: 'err' }); }
  };

  function paint() {
    onlineEl.textContent = `${state.online.total} online now (${state.online.accounts} signed in, ${state.online.visitors} visitors)`;
    // Why events might not show on this screen: the site switch, this device's Epilepsy mode, or no live connection for this account.
    const warn = (text) => h('div', { class: 'notice warn' }, icon('alert'), h('div', {}, text));
    noticeEl.replaceChildren(...[
      !state.enabled && warn('Events are turned off in Site controls.'),
      prefs.get('events.epilepsy') && warn('Epilepsy mode is on for this device, so events do not show here. You can turn it off in Settings, Live events.'),
      state.you && !state.you.online && warn('No page of yours is connected to live events right now, so events cannot show on your screen. Reload the page.'),
    ].filter(Boolean));
    activeEl.replaceChildren(...(state.active.length ? state.active.map((e) => h('div', { class: 'fx-run' },
      h('span', { class: 'dot ok' }), h('div', { class: 'grow' }, h('strong', {}, e.label), h('span', { class: 'dim' }, ` by ${ROLE[e.by.role] || ''} ${e.by.name} on ${e.target === 'everyone' ? 'everyone' : e.target} · ${Math.ceil(e.remainingMs / 1000)}s left`)),
      e.canStop ? h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => { try { await call(`/effects/${e.id}`, { method: 'DELETE' }); await refresh(); } catch (err) { toast('Could not stop', { body: err.message, type: 'err' }); } } }, 'Stop') : null)) : [h('p', { class: 'dim' }, 'Nothing is running.')]));
  }

  async function refresh() { try { state = await call('/effects'); paint(); } catch { /* the next tick tries again */ } }

  const random = () => { const pool = catalog.filter((f) => f.input !== 'text' && f.available !== false); fire(pool[Math.floor(Math.random() * pool.length)]); };

  const root = h('div', { class: 'fx-board' },
    noticeEl,
    h('div', { class: 'card fx-controls' },
      h('div', { class: 'field' }, h('label', {}, 'How long ', secondsOut, h('span', { class: 'dim' }, ` (your limit is ${limits.maxSeconds}s)`)), seconds),
      h('div', { class: 'field' }, h('label', {}, 'Who it hits'), target),
      h('div', { class: 'field' }, h('label', {}, 'Shout text'), shout),
      h('div', { class: 'field' }, h('label', {}, 'Emoji'), emoji)),
    h('div', { class: 'row fx-actions' }, h('button', { class: 'btn btn-primary', type: 'button', onclick: random }, icon('zap'), 'Random chaos'), h('button', { class: 'btn btn-danger', type: 'button', onclick: stopAll }, icon('stop'), 'Stop all'), h('span', { class: 'dim' }, onlineEl)),
    h('section', { class: 'adm-section' }, h('h2', {}, 'Running now'), activeEl),
    ...GROUPS.map((g) => h('section', { class: 'adm-section' }, h('h2', {}, g), g === 'Seasonal' ? h('p', { class: 'dim' }, 'Holiday events. Staff can run each one during its season, and the owner can run them all year.') : null, h('div', { class: 'fx-grid' }, catalog.filter((f) => f.group === g).map((f) => h('button', { class: 'fx-btn', type: 'button', 'data-fx': f.id, disabled: f.available === false, onclick: () => fire(f) }, h('strong', {}, f.label), h('span', {}, f.blurb), f.note ? h('em', { class: 'fx-note' }, f.note) : null))))),
    h('p', { class: 'dim' }, 'Everyone gets events, even on devices set to reduce motion. Viewers can stop one for themselves, and people who turn on Epilepsy mode never get them. Effects never strobe. Every use is written to the audit log.'));
  paint();
  const timer = setInterval(() => { if (!root.isConnected) { clearInterval(timer); return; } if (!document.hidden) refresh(); }, 2000);
  return root;
}
