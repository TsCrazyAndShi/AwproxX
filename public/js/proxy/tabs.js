/* What the AWprox browser offers around its tabs and pages: dragging a tab to another place, a list to find one of many (with those
 * closed lately), and what is known about the site on screen. */
import { h, mount, copyText } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast } from '../core/ui.js';
import { siteIcon } from './site-icons.js';
import { hostOf } from './search.js';
import { runtime } from './runtime.js';
import { profiles } from './profiles.js';
import { INTERNAL_TITLES } from './browser-pages.js';

export const titleOf = (tab) => (tab.internal ? INTERNAL_TITLES[tab.internal] : tab.title || hostOf(tab.url) || 'New tab');

/** A tab follows the pointer along the strip. Pinned tabs stay before the others (browser.js moveTab). */
export function dragTab(browser, tab, e) {
  if (e.button !== 0 || e.pointerType === 'touch' || e.target.closest('button')) return;
  let on = false;
  const move = (ev) => {
    if (!on) {
      if (Math.abs(ev.clientX - e.clientX) < 7) return;
      on = tab.dragging = true;
      browser.activate(tab.id);
    }
    const others = [...browser.tabList.children].filter((el) => el.dataset.tab !== tab.id);
    const before = others.findIndex((el) => { const r = el.getBoundingClientRect(); return ev.clientX < r.left + r.width / 2; });
    browser.moveTab(tab, before < 0 ? others.length : before);
  };
  const up = () => {
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
    if (!on) return;
    tab.dragging = false;
    browser.renderTabs();
    browser.saveSession();
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
}

/** A box below a button. Closes with Esc, a click elsewhere, or when it is asked for again. */
function popover(browser, anchor, name, label, content) {
  const same = browser.popover?.name === name;
  browser.popover?.close();
  if (same) return null;
  const el = h('div', { class: `pb-pop ${name}`, role: 'dialog', 'aria-label': label, tabindex: -1 }, content);
  const outside = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) close(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); anchor.focus(); } };
  const blur = () => close(); // the page took the keyboard
  const close = () => { el.remove(); browser.popover = null; anchor.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', outside, true); removeEventListener('blur', blur); };
  el.addEventListener('keydown', onKey);
  document.addEventListener('pointerdown', outside, true);
  addEventListener('blur', blur);
  browser.el.append(el);
  const [a, box] = [anchor.getBoundingClientRect(), browser.el.getBoundingClientRect()];
  el.style.top = `${a.bottom - box.top + 6}px`;
  el.style.left = `${Math.max(8, Math.min(box.width - el.offsetWidth - 8, a.left - box.left))}px`;
  anchor.setAttribute('aria-expanded', 'true');
  browser.popover = { name, close };
  return el;
}

/** Every open tab and those closed lately, with a search. */
export function openTabSearch(browser) {
  const input = h('input', { class: 'input', type: 'search', placeholder: 'Search tabs', 'aria-label': 'Search tabs' });
  const list = h('div', { class: 'pb-pop-list' });
  const el = popover(browser, browser.findBtn, 'pb-tabfind', 'Search tabs', [input, list]);
  if (!el) return;
  const paint = () => {
    const q = input.value.trim().toLowerCase();
    const fits = (t) => !q || `${titleOf(t)} ${t.url}`.toLowerCase().includes(q);
    const row = (t, note, run) => h('button', { class: `pb-pop-row ${t.id && t.id === browser.activeId ? 'on' : ''}`, type: 'button', onclick: () => { browser.popover?.close(); run(); } }, t.id ? browser.tabIcon(t) : siteIcon(t.url, { size: 16, title: t.title }), h('span', { class: 'grow truncate' }, titleOf(t)), note ? h('span', { class: 'dim truncate' }, note) : null);
    const open = browser.tabs.filter(fits);
    const closed = [...browser.closed].reverse().filter(fits);
    mount(list,
      open.length ? [h('div', { class: 'pb-pop-title' }, `Open (${browser.tabs.length})`), open.map((t) => row(t, t.internal ? '' : hostOf(t.url), () => browser.activate(t.id)))] : null,
      closed.length ? [h('div', { class: 'pb-pop-title' }, 'Closed lately'), closed.map((t) => row(t, hostOf(t.url), () => browser.reopen(t)))] : null,
      open.length || closed.length ? null : h('div', { class: 'pb-pop-none' }, `No tab matches "${input.value.trim()}".`));
  };
  input.addEventListener('input', paint);
  el.addEventListener('keydown', (e) => {
    const all = [...list.querySelectorAll('button')];
    const i = all.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); (all[i + 1] || all[0])?.focus(); } else if (e.key === 'ArrowUp') { e.preventDefault(); (i > 0 ? all[i - 1] : input).focus(); } else if (e.key === 'Enter' && document.activeElement === input) { e.preventDefault(); all[0]?.click(); }
  });
  paint();
  input.focus();
}

/** What is known about the page on screen: how the website is reached, and whether its encryption is ready for quantum computers. */
export function openSiteInfo(browser) {
  const tab = browser.active;
  if (!tab?.url || tab.internal) { browser.focusOmnibox(); return; }
  const { url } = tab;
  const secure = /^https:/.test(url);
  const via = tab.tor || runtime.mode === 'tor' ? 'Tor' : runtime.mode === 'i2p' ? 'I2P' : profiles.network;
  const line = (ic, tone, title, text) => h('div', { class: 'pb-site-row' }, h('span', { class: `pqc-ico ${tone}` }, icon(ic)), h('div', { class: 'grow' }, h('strong', {}, title), h('div', { class: 'hint' }, text)));
  const quantum = h('div', {}, line('activity', '', 'Post-quantum protection', !secure ? 'Only https connections can have it.' : via ? `Not checked: asking would go around ${via}.` : 'Asking the website'));
  const el = popover(browser, browser.omniIcon, 'pb-site', `About ${hostOf(url)}`, [
    h('div', { class: 'pb-site-head' }, siteIcon(url, { size: 28, title: tab.title }), h('div', { class: 'grow' }, h('strong', { class: 'truncate' }, hostOf(url)), h('div', { class: 'hint truncate' }, tab.title || url))),
    line(secure ? 'lock' : 'unlock', secure ? 'ok' : 'warn', secure ? 'Encrypted' : 'Not encrypted', secure ? 'The server reads the page over https and passes it on to you.' : 'This website is read over plain http: networks between it and the server can see it.'),
    line('shield-check', 'ok', via ? `Through AWprox and ${via}` : 'Through AWprox', via ? `The website sees ${via}, not the server and not you.` : 'The website sees the server\'s address, not yours.'),
    quantum,
    h('div', { class: 'row pb-site-foot' },
      h('button', { class: 'btn btn-sm', type: 'button', onclick: () => copyText(url).then(() => toast('Address copied', { type: 'ok', timeout: 1500 })) }, icon('copy'), 'Copy address'),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { browser.popover?.close(); browser.toggleBookmark(); } }, icon('star'), 'Bookmark')),
  ]);
  if (!el) return;
  el.focus({ preventScroll: true });
  if (secure && !via) {
    profiles.askSecurity(new URL(url).origin)
      .then((r) => mount(quantum, line(r.pq ? 'shield-check' : 'shield', r.pq ? 'ok' : '', r.pq ? 'Post-quantum protected' : 'No post-quantum protection', r.pq ? `${r.group}, ${r.protocol}. Recording this connection today does not help tomorrow's quantum computers.` : `${r.group || 'Classical key exchange'}, ${r.protocol}. Safe today; the website does not offer ML-KEM yet.`)))
      .catch((err) => mount(quantum, line('activity', '', 'Post-quantum protection', `Not known: ${err.message}`)));
  }
}
