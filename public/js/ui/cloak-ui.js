/* Settings panel for Tab cloak: live preview, title, icon choices (presets, upload, address) and the about:blank and blob: launchers. */
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { prefs } from '../core/prefs.js';
import { toast, toggle } from '../core/ui.js';
import { glyphIconSvg, svgDataUrl } from '../core/brand.js';
import { CLOAK_ICONS, MAX_ICON_CHARS, cloakConfig, normalizeCloak, validIconHref, openCloaked } from '../core/cloak.js';
import { registerSettingRenderer } from './settings-panel.js';

const save = (patch) => prefs.set('cloak.config', normalizeCloak({ ...cloakConfig(), ...patch }));
const launch = (label, opts) => h('button', { class: 'btn', type: 'button', onclick: () => { if (!openCloaked(undefined, opts)) toast('Pop-ups are blocked', { body: 'Allow pop-ups for this site, then try again.', type: 'warn' }); } }, icon('external'), label);
const thumb = (id) => svgDataUrl(glyphIconSvg(id === 'default' ? 'default' : id));

export function tabCloakPanel() {
  const root = h('div', { class: 'stack-sm cloak-panel' });
  const tabIcon = h('img', { class: 'cloak-tab-icon', alt: '', width: 16, height: 16 });
  const tabTitle = h('span', { class: 'cloak-tab-title' });
  const preview = h('div', { class: 'cloak-preview', 'aria-label': 'How the tab will look' }, h('div', { class: 'cloak-tab' }, tabIcon, tabTitle), h('div', { class: 'dim cloak-cap' }, 'Preview of this tab'));
  const on = toggle({ checked: cloakConfig().on, label: 'Cloak this tab', onChange: (v) => save({ on: v }) });
  const title = h('input', { class: 'input', maxlength: 80, placeholder: 'Leave empty to keep the page title', 'aria-label': 'Tab title', value: cloakConfig().title, oninput: () => save({ title: title.value }) });
  const grid = h('div', { class: 'cloak-icons', role: 'group', 'aria-label': 'Tab icon' });
  const href = h('input', { class: 'input', placeholder: 'https://example.com/icon.png', inputmode: 'url', autocapitalize: 'off', spellcheck: false, 'aria-label': 'Icon address' });
  const file = h('input', { type: 'file', hidden: true, accept: 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml,image/x-icon', onchange: () => upload(file.files?.[0]) });

  function upload(f) {
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const data = String(reader.result || '');
      if (!validIconHref(data) || data.length > MAX_ICON_CHARS) toast('That image is too large', { body: 'Pick a small image, under about 100 KB.', type: 'err' });
      else { save({ icon: 'custom', href: data }); toast('Icon set', { type: 'ok', timeout: 1500 }); }
    };
    reader.readAsDataURL(f);
    file.value = '';
  }

  function paint() {
    const c = cloakConfig();
    on.input.checked = c.on;
    tabIcon.src = c.on && c.href ? c.href : '/favicon.svg';
    tabTitle.textContent = c.on && c.title ? c.title : 'Unchanged';
    preview.classList.toggle('off', !c.on);
    const choices = [...CLOAK_ICONS, { id: 'custom', label: 'Your own' }];
    grid.replaceChildren(...choices.map((o) => h('button', { class: 'cloak-icon', type: 'button', 'aria-pressed': String(c.icon === o.id), onclick: () => (o.id === 'custom' ? (c.href ? save({ icon: 'custom' }) : file.click()) : save({ icon: o.id })) },
      o.id === 'custom' ? h('span', { class: 'cloak-thumb own' }, c.icon === 'custom' && c.href ? h('img', { src: c.href, alt: '', width: 28, height: 28 }) : icon('upload')) : h('img', { class: 'cloak-thumb', src: o.id === 'default' ? '/favicon.svg' : thumb(o.id), alt: '', width: 28, height: 28 }),
      h('span', {}, o.label))));
  }

  const setHref = () => {
    if (!validIconHref(href.value)) { toast('That is not an image address', { body: 'Use an https:// address, or upload a file instead.', type: 'err' }); return; }
    save({ icon: 'custom', href: href.value.trim() });
    href.value = '';
  };

  root.append(
    preview,
    h('div', { class: 'row', style: { gap: '0.6rem' } }, on, h('strong', {}, 'Cloak this tab')),
    h('div', { class: 'field' }, h('label', {}, 'Tab title'), title),
    h('div', { class: 'field' }, h('label', {}, 'Tab icon'), grid),
    h('div', { class: 'field' }, h('label', {}, 'Your own icon'), h('div', { class: 'row', style: { gap: '0.5rem', flexWrap: 'wrap' } }, href, h('button', { class: 'btn', type: 'button', onclick: setHref }, 'Use address'), h('button', { class: 'btn', type: 'button', onclick: () => file.click() }, icon('upload'), 'Upload image'), file)),
    h('div', { class: 'field' }, h('label', {}, 'Address bar'),
      h('div', { class: 'row', style: { gap: '0.6rem', flexWrap: 'wrap' } }, launch('Open in an about:blank tab', {}), launch('Open in a blob: tab', { blob: true }),
        h('span', { class: 'dim', style: { fontSize: '0.82rem' } }, 'Opens this page inside a new tab whose address bar shows about:blank, or blob: with this site and a random code. Close the original tab if you do not want it open; a blob: tab can only be reloaded while the original tab is still open.'))),
    h('div', { class: 'notice' }, icon('info'), h('div', {}, 'Cloaking only changes how this tab looks on your own screen. It does not hide your traffic: a school, workplace or network operator can still see which sites your device connects to, and some browsers still list the real address in history. Follow the rules of any network you use.')));
  paint();
  root._destroy = prefs.on('change:cloak.config', paint);
  return root;
}

registerSettingRenderer('tab-cloak', () => tabCloakPanel());
