/* Settings, Security: which connections already use key exchange that quantum computers cannot break (ML-KEM), asked from the server
 * itself, and a check for any website. The mode towards websites is the server's (PQC_MODE, docs/PQC.md). */
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { get } from '../core/api.js';
import { connection, keyExchange } from '../core/connection.js';
import { profiles } from '../proxy/profiles.js';

const MODES = {
  hybrid: ['ok', 'Hybrid', 'Classical and post-quantum key exchange together wherever a website offers it. Websites without it still open the classical way.'],
  classical: ['warn', 'Classical', 'Only the exchanges used until now. Traffic recorded today could be read once quantum computers are big enough.'],
  pq: ['ok', 'Post-quantum only', 'A website that does not offer it is refused, with a message that says so.'],
};
const YES = 'safe against quantum computers';

export function pqcPanel() {
  const rows = h('div', { class: 'pqc-rows' }, h('div', { class: 'skeleton', style: { height: '7rem' } }));
  const line = (title, tone, chip, text) => h('div', { class: 'pqc-row' }, h('span', { class: `pqc-ico ${tone}` }, icon(tone === 'ok' ? 'shield-check' : 'shield')), h('div', { class: 'grow' }, h('strong', {}, title), h('div', { class: 'hint' }, text)), h('span', { class: `chip ${tone}` }, chip));
  Promise.all([connection().catch(() => null), get('/api/proxy/info').catch(() => null)]).then(([c, info]) => {
    const mode = MODES[info?.pqc?.mode];
    mount(rows,
      !c ? line('This browser to AWprox', '', 'Not known', 'The server did not answer.')
        : !c.https ? line('This browser to AWprox', 'warn', 'Not encrypted', 'This page came over http. On a live site HTTPS stands in front (docs/DEPLOYMENT.md).')
          : line('This browser to AWprox', c.tls?.pq ? 'ok' : c.tls?.pq === false ? 'warn' : '', c.tls?.pq ? 'Post-quantum' : c.tls?.pq === false ? 'Classical' : 'Not known', `${keyExchange(c.tls)}${c.tls ? `, says ${c.by}` : ''}`),
      mode ? line('AWprox to websites', mode[0], mode[1], mode[2]) : line('AWprox to websites', '', 'Not known', 'The server did not say.'));
  });

  const site = h('input', { class: 'input', type: 'text', placeholder: 'example.com', 'aria-label': 'Website to check', autocapitalize: 'off', spellcheck: false, inputmode: 'url' });
  const out = h('div', { class: 'pqc-out', role: 'status' });
  const button = h('button', { class: 'btn', type: 'submit' }, 'Check');
  const check = async (e) => {
    e.preventDefault();
    const url = site.value.trim();
    if (!url) return;
    button.disabled = true;
    mount(out, h('span', { class: 'spinner' }), 'Asking the website');
    try {
      const r = await profiles.askSecurity(/^https?:/i.test(url) ? url : `https://${url}`);
      mount(out, h('span', { class: `chip ${r.pq ? 'ok' : 'warn'}` }, r.pq ? 'Post-quantum' : r.pq === false ? 'Classical' : 'Not known'), h('span', {}, `${r.host}: ${r.pq ? `${r.group}, ${YES}` : `${r.group || 'key exchange not known'}, no post-quantum key exchange yet`} (${r.protocol})`));
    } catch (err) { mount(out, h('span', { class: 'chip err' }, 'No answer'), h('span', {}, err.message)); } finally { button.disabled = false; }
  };
  return h('div', { class: 'stack-sm' }, rows, h('form', { class: 'row', onsubmit: check }, site, button), out);
}
