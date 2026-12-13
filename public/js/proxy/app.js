/* /awprox entry point: opens the proxy browser immediately. No landing page, chooser or boot screen first. */
import { initTheme, initTabAppearance } from '../core/theme.js';
import { enableTooltips } from '../core/ui.js';
import { h } from '../core/dom.js';
import { ProxyBrowser } from './browser.js';
import { setEngineOverride } from './engine.js';
import { installClearOnExit } from '../ui/settings-actions.js';
import { registerBookmarksSync } from '../core/sync-data.js';
import { viewUrl } from '../core/views.js';

registerBookmarksSync();

initTheme();
enableTooltips();
installClearOnExit();

const query = viewUrl().searchParams; // this app may be open in place at the XDS address
const embed = query.has('embed');
if (query.get('engine')) setEngineOverride(query.get('engine'));
const root = document.getElementById('app');
const tabAppearance = initTabAppearance({ defaultTitle: 'AWprox' });
const browser = new ProxyBrowser(root, { embed, onActiveChange: ({ title, icon }) => tabAppearance.setMirror(title, icon) });
window.__awproxBrowser = browser;

browser.init().catch((err) => {
  console.error('AWprox failed to start', err);
  root.replaceChildren(h('div', { class: 'boot-fallback', style: { flexDirection: 'column', gap: '0.6rem', textAlign: 'center', padding: '2rem' } }, h('strong', {}, 'AWprox could not start'), h('span', { class: 'muted' }, err.message || String(err)), h('button', { class: 'btn btn-primary', onclick: () => location.reload() }, 'Reload')));
});
