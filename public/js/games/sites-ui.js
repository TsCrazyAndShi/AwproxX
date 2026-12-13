/* The "add a game site" form and the list of saved sites, shared by the hub and Settings. */
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { prefs } from '../core/prefs.js';
import { toast } from '../core/ui.js';
import { registerSettingRenderer } from '../ui/settings-panel.js';
import { customSites, addSite, removeSite } from './sites.js';

export function siteManager() {
  const root = h('div', { class: 'stack-sm site-manager' });
  const name = h('input', { class: 'input', placeholder: 'Name (optional)', 'aria-label': 'Site name', maxlength: 40 });
  const url = h('input', { class: 'input', placeholder: 'https://example.com', 'aria-label': 'Site address', inputmode: 'url', autocapitalize: 'off', spellcheck: false });
  const list = h('div', { class: 'app-list' });
  const add = (e) => {
    e?.preventDefault();
    try { addSite(name.value, url.value); name.value = ''; url.value = ''; toast('Site added', { type: 'ok', timeout: 1600 }); } catch (err) { toast('Could not add that site', { body: err.message, type: 'err' }); }
  };
  const paint = () => {
    const sites = customSites();
    mount(list, sites.length ? sites.map((s) => h('div', { class: 'app-list-row' }, icon('globe'), h('div', { class: 'grow' }, h('strong', {}, s.name), h('div', { class: 'dim truncate' }, s.url)),
      h('button', { class: 'btn btn-icon btn-sm btn-ghost', type: 'button', 'aria-label': `Remove ${s.name}`, onclick: () => removeSite(s.id) }, icon('trash')))) : h('p', { class: 'dim' }, 'No sites yet. Add the address of a game site below.'));
  };
  mount(root, list, h('form', { class: 'row site-form', onsubmit: add }, name, url, h('button', { class: 'btn btn-primary', type: 'submit' }, icon('plus'), 'Add')));
  paint();
  const off = prefs.on('change:games.sites', paint);
  root._destroy = off;
  return root;
}

registerSettingRenderer('game-sites', () => siteManager());
