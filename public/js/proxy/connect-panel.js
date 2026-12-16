/* "Connect a server" / connection manager panel. Shows real status only. */
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { prefs } from '../core/prefs.js';
import { engineChoice, onThisServer, ENGINES, ENGINE_NAMES } from './engine.js';
import { toast, confirmDialog, selectInput, toggle } from '../core/ui.js';
import { runtime } from './runtime.js';
import { profiles, BUILTIN_ID, TOR_ID } from './profiles.js';

export function statusInfo() {
  const s = runtime.status;
  const lat = runtime.latencyMs != null ? ` · ${runtime.latencyMs} ms` : '';
  switch (s) {
    case 'ready': return runtime.profile?.tor ? { tone: 'ok', label: `Connected through Tor${lat}`, short: 'Tor' } : { tone: 'ok', label: `Connected${lat}`, short: 'Connected' };
    case 'starting': return { tone: 'busy', label: 'Connecting...', short: 'Connecting' };
    case 'degraded': return { tone: 'warn', label: 'Connection lost, retrying...', short: 'Reconnecting' };
    case 'error': return { tone: 'err', label: 'Not connected', short: 'Not connected' };
    default: return { tone: '', label: 'Not connected', short: 'Not connected' };
  }
}

function stepList(steps) {
  return h(
    'ul',
    { class: 'cp-steps' },
    steps.map((s) =>
      h('li', { class: s.ok ? 'ok' : 'bad' }, icon(s.ok ? 'check' : 'x'), h('div', { class: 'grow' }, h('div', { class: 'cp-step-label' }, s.label), h('div', { class: 'hint' }, s.detail)), h('span', { class: 'dim mono' }, `${s.ms} ms`)),
    ),
  );
}

/**
 * @param {object} opts
 * @param {boolean} [opts.compact] smaller header, used inside settings
 * @param {(profile)=>void} [opts.onConnected]
 */
export function createConnectPanel({ compact = false, onConnected } = {}) {
  const root = h('div', { class: `cp ${compact ? 'compact' : ''}` });
  const state = { testing: null, results: new Map(), adding: false, form: { name: '', kind: 'wisp', url: '', transport: 'epoxy', mux: 'default' }, formError: '', formTest: null, connecting: false, error: '' };

  async function connect(profile) {
    state.connecting = true;
    state.error = '';
    render();
    try {
      profiles.setActive(profile.id);
      await runtime.start({ engine: engineChoice(), profile });
      toast('Connected', { body: profile.name, type: 'ok' });
      onConnected?.(profile);
    } catch (err) {
      state.error = err.message || String(err);
    } finally {
      state.connecting = false;
      render();
    }
  }

  async function testProfile(profile) {
    state.testing = profile.id;
    state.results.delete(profile.id);
    render();
    try {
      const res = await runtime.test(profile, { onStep: (_s, steps) => { state.results.set(profile.id, { ok: null, steps: [...steps] }); render(); } });
      state.results.set(profile.id, res);
    } catch (err) {
      state.results.set(profile.id, { ok: false, steps: [{ label: 'Test', ok: false, ms: 0, detail: err.message }] });
    } finally {
      state.testing = null;
      render();
    }
  }

  async function testForm() {
    state.formError = '';
    let candidate;
    try {
      candidate = { ...profiles.build({ ...state.form }), id: '__form' };
    } catch (err) {
      state.formError = err.message;
      render();
      return null;
    }
    state.testing = '__form';
    state.formTest = null;
    render();
    try {
      state.formTest = await runtime.test(candidate, { onStep: (_s, steps) => { state.formTest = { ok: null, steps: [...steps] }; render(); } });
    } finally {
      state.testing = null;
      render();
    }
    return state.formTest;
  }

  async function saveForm(connectAfter) {
    state.formError = '';
    try {
      const p = profiles.add({ ...state.form });
      state.adding = false;
      state.form = { name: '', kind: 'wisp', url: '', transport: 'epoxy', mux: 'default' };
      state.formTest = null;
      toast('Server saved', { body: p.name, type: 'ok' });
      if (connectAfter) await connect(p);
      else render();
    } catch (err) {
      state.formError = err.message;
      render();
    }
  }

  function profileRow(p) {
    const active = profiles.activeId() === p.id;
    const connected = active && (runtime.status === 'ready' || runtime.status === 'degraded') && runtime.profile?.id === p.id;
    const result = state.results.get(p.id);
    const url = p.builtIn ? (p.available ? p.url : '') : p.url;
    return h(
      'div',
      { class: `cp-row ${active ? 'active' : ''}` },
      h(
        'div',
        { class: 'cp-row-main' },
        h('div', { class: 'cp-icon' }, icon(p.builtIn ? 'server' : 'globe')),
        h(
          'div',
          { class: 'grow' },
          h('div', { class: 'row', style: { gap: '0.4rem', flexWrap: 'wrap' } }, h('strong', {}, p.name), h('span', { class: 'chip' }, p.kind === 'bare' ? 'Bare' : 'Wisp'), p.mux === true ? h('span', { class: 'chip' }, 'BareMux') : null, connected ? h('span', { class: 'chip ok' }, 'Connected') : active ? h('span', { class: 'chip accent' }, 'Selected') : null, p.builtIn && !p.available ? h('span', { class: 'chip err' }, 'Unavailable') : null),
          h('div', { class: 'hint mono truncate' }, url || p.unavailableReason || ''),
        ),
        h(
          'div',
          { class: 'row', style: { gap: '0.35rem' } },
          h('button', { class: 'btn btn-sm', type: 'button', disabled: !p.available || state.testing === p.id, onclick: () => testProfile(p) }, state.testing === p.id ? h('span', { class: 'spinner' }) : icon('activity'), 'Test'),
          h('button', { class: 'btn btn-sm btn-primary', type: 'button', disabled: !p.available || state.connecting, onclick: () => connect(p) }, connected ? 'Reconnect' : 'Connect'),
          !p.builtIn
            ? h('button', { class: 'btn btn-sm btn-ghost btn-icon', type: 'button', 'data-tip': 'Remove server', onclick: async () => { if (await confirmDialog({ title: 'Remove this server?', body: p.name, confirmText: 'Remove', danger: true })) { profiles.remove(p.id); } } }, icon('trash'))
            : null,
        ),
      ),
      connectionRow(p),
      result ? stepList(result.steps) : null,
    );
  }

  /** "Through Tor": on sends every tab through Tor (this server's /tor/ address), off goes back to the built-in server. */
  function torRow() {
    const t = profiles.tor();
    const on = profiles.activeId() === TOR_ID;
    const sw = toggle({ checked: on, disabled: !on && !t.available, label: 'Through Tor', onChange: (v) => (v ? connect(t) : connect(profiles.builtin())) });
    sw.input.setAttribute('role', 'switch');
    return h('div', { class: `cp-row cp-tor ${on ? 'active' : ''}` },
      h('div', { class: 'cp-row-main' },
        h('div', { class: 'cp-icon' }, icon('shield')),
        h('div', { class: 'grow' },
          h('strong', {}, 'Through Tor'),
          h('div', { class: 'hint' }, t.available ? 'Every tab goes through the Tor network, and .onion sites open. Slower than direct. Scramjet and Ultraviolet only.' : t.unavailableReason)),
        sw));
  }

  /** Direct or shared BareMux for one server. The built-in server uses the global setting; others can override it. */
  function connectionRow(p) {
    const custom = !p.builtIn;
    const value = custom ? (typeof p.mux === 'boolean' ? (p.mux ? 'baremux' : 'direct') : 'default') : prefs.get('proxy.connection');
    const options = [...(custom ? [{ value: 'default', label: 'Default (from Settings)' }] : []), { value: 'direct', label: 'Direct' }, { value: 'baremux', label: 'BareMux (shared)' }];
    const apply = (v) => {
      if (custom) profiles.update(p.id, { mux: v }); else prefs.set('proxy.connection', v);
      if (profiles.activeId() === p.id && runtime.status !== 'idle') runtime.start({ engine: engineChoice(), profile: profiles.active() }).catch(() => {});
    };
    const uv = engineChoice() === 'ultraviolet';
    const rh = onThisServer(engineChoice());
    return h('div', { class: 'cp-conn row', style: { gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', padding: '0.2rem 0.2rem 0' } },
      h('span', { class: 'dim', style: { fontSize: '0.8rem' } }, 'Connection'),
      selectInput({ options, value, label: 'Connection', onChange: apply }),
      h('span', { class: 'hint' }, rh ? `${ENGINE_NAMES[engineChoice()]} runs on this AWprox server and does not use this setting.` : uv ? 'Ultraviolet always shares one BareMux connection.' : value === 'baremux' ? 'One connection shared by every tab and window.' : 'Each tab opens its own connection.'));
  }

  function addForm() {
    const f = state.form;
    const set = (k) => (e) => { f[k] = e.target.value; };
    return h(
      'div',
      { class: 'cp-form card' },
      h('h3', {}, 'Add a server'),
      h('p', { class: 'hint' }, 'Use a Wisp server (works with Epoxy and libcurl) or a classic Bare server. Only add servers you trust: the operator can see which sites you connect to.'),
      h(
        'div',
        { class: 'cp-grid' },
        h('div', { class: 'field' }, h('label', {}, 'Name'), h('input', { class: 'input', placeholder: 'My server', value: f.name, oninput: set('name'), maxlength: 60 })),
        h('div', { class: 'field' }, h('label', {}, 'Type'), selectInput({ options: [{ value: 'wisp', label: 'Wisp (WebSocket)' }, { value: 'bare', label: 'Bare (HTTP)' }], value: f.kind, onChange: (v) => { f.kind = v; render(); } })),
        h('div', { class: 'field cp-span' }, h('label', {}, f.kind === 'bare' ? 'Bare server address' : 'Wisp server address'), h('input', { class: 'input mono', placeholder: f.kind === 'bare' ? 'https://example.com/bare/' : 'wss://example.com/wisp/', value: f.url, oninput: set('url'), spellcheck: false, autocapitalize: 'off' })),
        h('div', { class: 'field' }, h('label', {}, 'Connection'), selectInput({ options: [{ value: 'default', label: 'Default (from Settings)' }, { value: 'direct', label: 'Direct' }, { value: 'baremux', label: 'BareMux (shared)' }], value: f.mux, onChange: (v) => { f.mux = v; } })),
        f.kind === 'wisp' ? h('div', { class: 'field' }, h('label', {}, 'Transport'), selectInput({ options: [{ value: 'epoxy', label: 'Epoxy' }, { value: 'libcurl', label: 'libcurl' }], value: f.transport, onChange: (v) => { f.transport = v; } })) : null,
      ),
      state.formError ? h('div', { class: 'notice err' }, icon('alert'), h('div', {}, state.formError)) : null,
      state.formTest ? stepList(state.formTest.steps) : null,
      h(
        'div',
        { class: 'row', style: { justifyContent: 'flex-end', flexWrap: 'wrap' } },
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { state.adding = false; state.formError = ''; state.formTest = null; render(); } }, 'Cancel'),
        h('button', { class: 'btn', type: 'button', disabled: state.testing === '__form', onclick: testForm }, state.testing === '__form' ? h('span', { class: 'spinner' }) : icon('activity'), 'Test connection'),
        h('button', { class: 'btn', type: 'button', onclick: () => saveForm(false) }, 'Save'),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: () => saveForm(true) }, 'Save and connect'),
      ),
    );
  }

  function render() {
    const info = statusInfo();
    const all = profiles.all();
    const usable = all.some((p) => p.available);
    const showForm = state.adding || (!usable && !compact);
    const head = h(
      'div',
      { class: 'cp-head' },
      h('div', { class: 'cp-hero' }, icon(runtime.status === 'ready' ? 'shield-check' : 'wifi-off')),
      h(
        'div',
        { class: 'grow' },
        h('h2', {}, runtime.status === 'ready' ? 'Proxy connected' : 'Connect a server'),
        h('div', { class: 'row', style: { gap: '0.45rem' } }, h('span', { class: `dot ${info.tone}` }), h('span', { class: 'muted' }, info.label), runtime.profile ? h('span', { class: 'dim' }, `· ${runtime.profile.name}`) : null),
      ),
      h('div', { class: 'field cp-engine' }, h('label', {}, 'Engine'), selectInput({ options: ENGINES.map((value) => ({ value, label: ENGINE_NAMES[value] })), value: engineChoice(), onChange: (v) => prefs.set('browser.engine', v) })),
      onThisServer(engineChoice()) ? h('p', { class: 'hint', style: { flexBasis: '100%' } }, `${ENGINE_NAMES[engineChoice()]} always runs on this AWprox server, whichever server is chosen below.`) : null,
    );

    const explain = runtime.status === 'ready' ? null : h('p', { class: 'muted cp-lead' }, 'A proxy server forwards your browsing traffic. AWprox is not connected to one yet, so nothing is being proxied. Connect the built-in server or add your own below. A proxy does not make you anonymous, and it cannot bypass every restriction.');
    const err = state.error || (runtime.status === 'error' ? runtime.error : '');

    mount(
      root,
      head,
      explain,
      err ? h('div', { class: 'notice err' }, icon('alert'), h('div', {}, h('strong', {}, 'Could not connect. '), err)) : null,
      state.connecting || runtime.status === 'starting' ? h('div', { class: 'notice' }, h('span', { class: 'spinner' }), h('div', {}, 'Connecting to the server and starting the proxy engine...')) : null,
      h('div', { class: 'cp-list' }, torRow(), all.filter((p) => !p.tor).map(profileRow)),
      showForm ? addForm() : h('div', { class: 'row', style: { marginTop: '0.4rem', flexWrap: 'wrap' } }, h('button', { class: 'btn', type: 'button', onclick: () => { state.adding = true; render(); } }, icon('plus'), 'Add a server'), runtime.status === 'ready' ? h('button', { class: 'btn', type: 'button', onclick: () => connect(runtime.profile) }, icon('refresh'), 'Reconnect') : null),
      !usable && !compact ? h('div', { class: 'hint' }, 'Tip: run your own with ', h('code', {}, 'node cloud-server.js'), ' (Wisp and Bare are built in), or deploy a standalone ', h('a', { href: 'https://github.com/MercuryWorkshop/wisp-server-node', target: '_blank', rel: 'noopener' }, 'Wisp'), ' or ', h('a', { href: 'https://github.com/tomphttp/bare-server-node', target: '_blank', rel: 'noopener' }, 'Bare'), ' server.') : null,
    );
  }

  const offs = [
    runtime.on('status', render),
    runtime.on('latency', render),
    profiles.on('change', render),
    prefs.on('change:browser.engine', render),
  ];
  render();
  profiles.loadInfo().then(render);

  return {
    el: root,
    render,
    connect,
    destroy() { offs.forEach((o) => o()); },
  };
}

export { BUILTIN_ID };
