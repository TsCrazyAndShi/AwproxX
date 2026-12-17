/* /os entry point. */
import { initTheme } from '../core/theme.js';
import { enableTooltips } from '../core/ui.js';
import { h } from '../core/dom.js';
import { installClearOnExit } from '../ui/settings-actions.js';
import { registerCalcSync, registerBookmarksSync, registerGamesSync } from '../core/sync-data.js';
import { registerNotesSync } from './notes-sync.js';

registerNotesSync();
registerCalcSync();
registerBookmarksSync(); // also in the Browser and Games frames: each reads storage fresh, so either may save
registerGamesSync();
import { startOS } from './kernel.js';

initTheme();
enableTooltips();
installClearOnExit();

startOS().catch((err) => {
  console.error('AWprox OS failed to start', err);
  const layer = document.getElementById('os-layer');
  layer.hidden = false;
  layer.replaceChildren(h('div', { class: 'boot' }, h('div', { class: 'boot-title' }, 'AWprox OS could not start'), h('p', { class: 'muted', style: { maxWidth: '34rem', textAlign: 'center' } }, err.message || String(err)), h('div', { class: 'row' }, h('button', { class: 'btn btn-primary', onclick: () => location.reload() }, 'Try again'), h('a', { class: 'btn', href: '/os?recovery=1' }, 'Open recovery mode'))));
});
