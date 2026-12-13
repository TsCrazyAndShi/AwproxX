/* /home entry: a short AWprox boot animation (once per visit), then the educational page. */
import { h, mount } from '../core/dom.js';
import { initTheme } from '../core/theme.js';
import { prefs } from '../core/prefs.js';
import { logoEl } from '../core/brand.js';
import { page } from './page.js';

initTheme();

async function boot() {
  let seen = null;
  try { seen = sessionStorage.getItem('awx.homeBooted'); } catch { /* storage blocked */ }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || prefs.get('events.epilepsy') || seen || prefs.get('startup.boot') === false) return;
  const el = h('div', { class: 'hm-boot boot animate', role: 'status', 'aria-label': 'Starting AWprox' }, h('div', { class: 'boot-logo' }, h('span', { class: 'boot-ring' }), h('span', { class: 'boot-ring r2' }), logoEl(84)), h('div', { class: 'boot-title' }, 'AWprox ', h('b', {}, 'X')));
  document.body.append(el);
  await new Promise((r) => setTimeout(r, 1300));
  el.classList.add('out');
  await new Promise((r) => setTimeout(r, 320));
  el.remove();
  try { sessionStorage.setItem('awx.homeBooted', '1'); } catch { /* ignore */ }
}

mount(document.getElementById('app'), page());
boot();
