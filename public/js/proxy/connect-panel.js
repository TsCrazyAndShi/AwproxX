/* The connection panel: the AWprox engine on this server, straight or through Tor or I2P. Shows real status only. */
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast, toggle } from '../core/ui.js';
import { runtime } from './runtime.js';
import { profiles, BUILTIN_ID } from './profiles.js';

export function statusInfo() {
  const s = runtime.status;
  const lat = runtime.latencyMs != null ? ` · ${runtime.latencyMs} ms` : '';
  switch (s) {
    case 'ready': {
      const via = runtime.profile?.tor ? 'Tor' : runtime.profile?.i2p ? 'I2P' : '';
      const label = via ? `Connected through ${via}` : 'Connected';
      return { tone: 'ok', label: `${label}${lat}`, short: via || 'Connected' };
    }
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
  const state = { testing: null, results: new Map(), connecting: false, error: '' };

  async function connect(profile) {
    state.connecting = true;
    state.error = '';
    render();
    try {
      profiles.setActive(profile.id);
      await runtime.start({ profile });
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

  /** This server, straight (no Tor). */
  function serverRow(p) {
    const active = profiles.activeId() === p.id;
    const connected = active && (runtime.status === 'ready' || runtime.status === 'degraded') && runtime.profile?.id === p.id;
    const result = state.results.get(p.id);
    return h(
      'div',
      { class: `cp-row ${active ? 'active' : ''}` },
      h(
        'div',
        { class: 'cp-row-main' },
        h('div', { class: 'cp-icon' }, icon('server')),
        h(
          'div',
          { class: 'grow' },
          h('div', { class: 'row', style: { gap: '0.4rem', flexWrap: 'wrap' } }, h('strong', {}, p.name), connected ? h('span', { class: 'chip ok' }, 'Connected') : active ? h('span', { class: 'chip accent' }, 'Selected') : null, !p.available ? h('span', { class: 'chip err' }, 'Unavailable') : null),
          h('div', { class: 'hint truncate' }, p.available ? 'The AWprox engine fetches pages on this server.' : p.unavailableReason),
        ),
        h(
          'div',
          { class: 'row', style: { gap: '0.35rem' } },
          h('button', { class: 'btn btn-sm', type: 'button', disabled: !p.available || state.testing === p.id, onclick: () => testProfile(p) }, state.testing === p.id ? h('span', { class: 'spinner' }) : icon('activity'), 'Test'),
          h('button', { class: 'btn btn-sm btn-primary', type: 'button', disabled: !p.available || state.connecting, onclick: () => connect(p) }, connected ? 'Reconnect' : 'Connect'),
        ),
      ),
      result ? stepList(result.steps) : null,
    );
  }

  /** "Through Tor" or "Through I2P" (profile `p`): on sends every tab through that network, off goes back to this server straight. */
  function networkRow(p, iconName, hint) {
    const on = profiles.activeId() === p.id;
    const sw = toggle({ checked: on, disabled: !on && !p.available, label: p.name, onChange: (v) => (v ? connect(p) : connect(profiles.builtin())) });
    sw.input.setAttribute('role', 'switch');
    return h('div', { class: `cp-row cp-${p.id} ${on ? 'active' : ''}` },
      h('div', { class: 'cp-row-main' },
        h('div', { class: 'cp-icon' }, icon(iconName)),
        h('div', { class: 'grow' },
          h('strong', {}, p.name),
          h('div', { class: 'hint' }, p.available ? hint : p.unavailableReason)),
        sw));
  }

  /** Ordinary websites are not in I2P: something has to lead out of it (I2P_OUTPROXY). */
  const i2pHint = (out) => (!out ? 'Every tab goes through the I2P network. Only .i2p sites open right now, because no out-proxy answers.'
    : `Every tab goes through the I2P network. .i2p sites open, and other websites through ${out === 'tor' ? 'Tor' : `the out-proxy ${out}`}. Slower than direct.`);

  function render() {
    const info = statusInfo();
    const head = h(
      'div',
      { class: 'cp-head' },
      h('div', { class: 'cp-hero' }, icon(runtime.status === 'ready' ? 'shield-check' : 'wifi-off')),
      h(
        'div',
        { class: 'grow' },
        h('h2', {}, runtime.status === 'ready' ? 'Proxy connected' : 'Connect the proxy'),
        h('div', { class: 'row', style: { gap: '0.45rem' } }, h('span', { class: `dot ${info.tone}` }), h('span', { class: 'muted' }, info.label), runtime.profile ? h('span', { class: 'dim' }, `· ${runtime.profile.name}`) : null),
      ),
    );

    const explain = runtime.status === 'ready' ? null : h('p', { class: 'muted cp-lead' }, 'The AWprox engine on this server forwards your browsing traffic. It is not connected yet, so nothing is being proxied. A proxy does not make you anonymous, and it cannot bypass every restriction.');
    const err = state.error || (runtime.status === 'error' ? runtime.error : '');

    mount(
      root,
      head,
      explain,
      err ? h('div', { class: 'notice err' }, icon('alert'), h('div', {}, h('strong', {}, 'Could not connect. '), err)) : null,
      state.connecting || runtime.status === 'starting' ? h('div', { class: 'notice' }, h('span', { class: 'spinner' }), h('div', {}, 'Starting the proxy engine...')) : null,
      h('div', { class: 'cp-list' },
        networkRow(profiles.tor(), 'shield', 'Every tab goes through the Tor network, and .onion sites open. Slower than direct.'),
        networkRow(profiles.i2p(), 'globe', i2pHint(profiles.i2p().out)),
        serverRow(profiles.builtin())),
    );
  }

  const offs = [
    runtime.on('status', render),
    runtime.on('latency', render),
    profiles.on('change', render),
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
