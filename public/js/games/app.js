/* /cloud entry point: the Cloud Gaming hub (now.gg Android and web games). The game list ships inside the module graph, so
 * the hub draws on the first frame with no extra request. */
import { initTheme } from '../core/theme.js';
import { enableTooltips } from '../core/ui.js';
import { h } from '../core/dom.js';
import { auth } from '../core/auth.js';
import { GameHub } from './hub.js';
import { handleResetLink } from '../ui/account.js';
import '../ui/settings-actions.js';
import { registerGamesSync } from '../core/sync-data.js';
import { viewUrl } from '../core/views.js';

registerGamesSync();

if (viewUrl().searchParams.has('embed')) document.documentElement.classList.add('embed');
initTheme();
enableTooltips();
const root = document.getElementById('app');
root.replaceChildren();

(async () => {
  auth.refresh().then(handleResetLink);
  const hub = new GameHub(root);
  window.__hub = hub;
  await hub.init();
})().catch((err) => {
  console.error('Game hub failed to start', err);
  root.replaceChildren(h('div', { class: 'boot-fallback', style: { gridColumn: '1 / -1', flexDirection: 'column', gap: '0.6rem', textAlign: 'center', padding: '2rem' } }, h('strong', {}, 'The game hub could not start'), h('span', { class: 'muted' }, err.message || String(err)), h('button', { class: 'btn btn-primary', onclick: () => location.reload() }, 'Reload')));
});
