/* Searchable settings panel driven by the settings schema.
 * Custom controls and button actions are provided through registries so each app can plug in what it owns. */
import { h, mount, debounce } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { prefs } from '../core/prefs.js';
import { CATEGORIES, SETTINGS, ACCENTS, searchSettings } from '../core/settings-schema.js';
import { toggle, rangeInput, selectInput, toast } from '../core/ui.js';
import { tr } from '../core/i18n.js';

const renderers = new Map();
const actions = new Map();
const dynamicOptions = new Map();

/** Register a renderer for settings with type 'custom'. fn(item, ctx) => HTMLElement */
export function registerSettingRenderer(name, fn) { renderers.set(name, fn); }
/** Register a handler for settings with type 'action'. fn(ctx) => any (may be async) */
export function registerSettingAction(name, fn) { actions.set(name, fn); }
/** Register an async loader for select options. fn() => [{value,label}] */
export function registerDynamicOptions(id, fn) { dynamicOptions.set(id, fn); }

const VALIDATORS = {
  'browser.customSearch': (v) => (!v || v.includes('%s') ? null : 'Include %s where the search words go.'),
  'browser.homepage': (v) => (!v || /^(https?:\/\/|awprox:\/\/)/i.test(v) || /^[\w.-]+\.[a-z]{2,}/i.test(v) ? null : 'Enter a web address such as https://example.com'),
  'proxy.testUrl': (v) => { try { const u = new URL(v); return /^https?:$/.test(u.protocol) ? null : 'Use an http or https address.'; } catch { return 'Enter a full address such as https://example.com/'; } },
  'proxy.remoteUrl': (v) => (!v || (/^https:\/\//i.test(v) && v.includes('{url}')) ? null : 'Use an https address that contains {url}.'),
};

/** What is wrong with a value for a text setting, or null. */
export const checkSetting = (id, value) => VALIDATORS[id]?.(value) || null;

function control(item, ctx) {
  const value = prefs.get(item.id);
  if (item.type !== 'custom' && item.renderer && renderers.has(item.renderer)) return renderers.get(item.renderer)(item, ctx);
  switch (item.type) {
    case 'toggle': {
      const t = toggle({ checked: Boolean(value), label: item.label, onChange: (v) => prefs.set(item.id, v) });
      ctx.offs.push(prefs.on(`change:${item.id}`, (v) => { t.input.checked = Boolean(v); }));
      return t;
    }
    case 'select': {
      let options = item.options;
      const sel = selectInput({ options, value, label: item.label, onChange: (v) => prefs.set(item.id, v) });
      const loader = dynamicOptions.get(item.id);
      if (loader) {
        loader().then((opts) => {
          if (!opts?.length) return;
          sel.replaceChildren(...opts.map((o) => h('option', { value: o.value, selected: o.value === prefs.get(item.id) }, o.label)));
          sel.value = prefs.get(item.id);
        }).catch(() => {});
      }
      ctx.offs.push(prefs.on(`change:${item.id}`, (v) => { sel.value = v; }));
      return sel;
    }
    case 'range': {
      const out = h('span', { class: 'set-range-val mono' }, `${value}${item.unit || ''}`);
      const r = rangeInput({ min: item.min, max: item.max, step: item.step, value, label: item.label, onInput: (v) => { out.textContent = `${v}${item.unit || ''}`; }, onChange: (v) => prefs.set(item.id, v) });
      ctx.offs.push(prefs.on(`change:${item.id}`, (v) => { r.value = v; out.textContent = `${v}${item.unit || ''}`; r.dispatchEvent(new Event('input')); }));
      return h('div', { class: 'set-range' }, r, out);
    }
    case 'text': {
      const err = h('div', { class: 'error-text', hidden: true });
      const input = h('input', { class: 'input', type: 'text', value, placeholder: item.placeholder || '', 'aria-label': item.label, spellcheck: false, autocapitalize: 'off' });
      const commit = () => {
        const v = input.value.trim();
        const problem = VALIDATORS[item.id]?.(v);
        err.hidden = !problem;
        err.textContent = problem || '';
        if (!problem) prefs.set(item.id, v);
      };
      input.addEventListener('change', commit);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') commit(); });
      ctx.offs.push(prefs.on(`change:${item.id}`, (v) => { if (document.activeElement !== input) input.value = v; }));
      return h('div', { class: 'set-text' }, input, err);
    }
    case 'custom': {
      const render = renderers.get(item.renderer);
      if (!render) return h('span', { class: 'chip' }, 'Available in AWprox OS');
      return render(item, ctx);
    }
    case 'action': {
      const handler = actions.get(item.action);
      const btn = h('button', { class: `btn btn-sm ${item.danger ? 'btn-danger' : ''}`, type: 'button', disabled: !handler, 'aria-label': item.label }, handler ? item.verb || item.label : 'Not available here');
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try { await handler(ctx, item); } catch (err) { toast('That did not work', { body: err.message || String(err), type: 'err' }); } finally { btn.disabled = false; }
      });
      return btn;
    }
    default:
      return h('span');
  }
}

function row(item, ctx) {
  const wide = item.type === 'custom' || item.type === 'text' || Boolean(item.renderer);
  const said = (text) => (ctx.words?.length ? tr(text) : text); // where found words are marked, a text is in pieces that no dictionary knows
  const info = h(
    'div',
    { class: 'set-info' },
    h('div', { class: 'set-label' }, marked(said(item.label), ctx.words)),
    item.desc ? h('div', { class: 'set-desc' }, marked(said(item.desc), ctx.words)) : null,
    item.requires ? h('div', { class: 'set-req' }, icon('info'), item.requires) : null,
  );
  return h('div', { class: `set-row ${wide ? 'wide' : ''}`, 'data-setting': item.id }, info, h('div', { class: 'set-control' }, control(item, ctx)));
}

/** A text with the words of the search marked in it. */
function marked(text, words) {
  if (!words?.length) return text;
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return text.split(re).map((part, i) => (i % 2 ? h('mark', {}, part) : part));
}

/** Items in cards: one with a `part` begins a new card under that heading. */
function cards(items) {
  const out = [];
  for (const item of items) { if (item.part || !out.length) out.push({ title: item.part, items: [] }); out.at(-1).items.push(item); }
  return out;
}

/**
 * The menu at the left and one category (or the search results) at the right; where that does not fit, one of the two at a time.
 * @param {{categories?: string[], initial?: string, home?: (panel: object, ctx: object) => HTMLElement, fill?: boolean}} [opts]
 *   home(panel, ctx): a first page of its own; ctx.offs takes what ends its listeners. fill: both sides scroll by themselves in a box of fixed height
 */
export function createSettingsPanel({ categories, initial, home, fill = false, extra = {} } = {}) {
  const allowed = categories ? CATEGORIES.filter((c) => categories.includes(c.id)) : CATEGORIES;
  const ctx = { offs: [], rerender: () => render(), words: [], ...extra };
  const known = (id) => (home && id === 'home') || allowed.some((c) => c.id === id);
  let current = known(initial) ? initial : home ? 'home' : allowed[0].id;
  let query = '';

  const search = h('input', { class: 'input set-search', type: 'search', placeholder: 'Search settings', 'aria-label': 'Search settings' });
  const nav = h('nav', { class: 'set-nav', 'aria-label': 'Settings categories' });
  const body = h('div', { class: 'set-body', tabindex: -1 });
  const side = h('aside', { class: 'set-side' }, h('div', { class: 'set-search-wrap' }, icon('search'), search), nav);
  const set = h('div', { class: 'set', 'data-show': known(initial) ? 'page' : 'menu' }, side, body);
  const el = h('div', { class: `set-host ${fill ? 'fill' : ''}` }, set);

  function clearOffs() {
    // Keep long-lived listeners only for the current render.
    for (const off of ctx.offs.splice(0)) off();
  }

  /** Whether a setting has a use now (`needs`: another one with a certain value). */
  const fits = (i) => !i.needs || prefs.get(i.needs[0]) === i.needs[1];

  /** Draws the page again and leaves the keyboard on the setting it was on. */
  function redraw() {
    const id = document.activeElement?.closest?.('[data-setting]')?.dataset.setting;
    render();
    if (id) body.querySelector(`[data-setting="${CSS.escape(id)}"] .set-control :is(input, select, button)`)?.focus({ preventScroll: true });
  }

  function go(id) { query = ''; search.value = ''; current = id; set.dataset.show = 'page'; render(); body.scrollTop = 0; if (el.getBoundingClientRect().top < 0) el.scrollIntoView(); }

  function renderNav() {
    const item = (id, ic, label) => h('button', { class: `set-nav-item ${!query && id === current ? 'active' : ''}`, type: 'button', 'aria-current': !query && id === current ? 'page' : null, onclick: () => go(id) }, icon(ic), h('span', {}, label));
    const groups = [...new Set(allowed.map((c) => c.group))];
    mount(nav, home ? item('home', 'home', 'Home') : null, groups.map((g) => h('div', { class: 'set-nav-group' }, groups.length > 1 ? h('div', { class: 'set-nav-title' }, g) : null, allowed.filter((c) => c.group === g).map((c) => item(c.id, c.icon, c.label)))));
  }

  function section(cat, items) {
    const shown = items.filter(fits);
    for (const i of items) if (i.needs) ctx.offs.push(prefs.on(`change:${i.needs[0]}`, () => { if (fits(i) !== shown.includes(i)) redraw(); }));
    const resettable = items.filter((i) => i.type !== 'action');
    return h(
      'section',
      { class: 'set-section' },
      h('header', { class: 'set-head' }, h('div', { class: 'grow' }, h('h2', {}, cat.label), query ? null : h('p', { class: 'muted' }, cat.desc)), query || !resettable.length ? null : h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { prefs.reset(resettable.map((i) => i.id)); toast(`${cat.label} reset to defaults`, { type: 'ok', timeout: 2200 }); render(); } }, 'Reset section')),
      cards(shown).map((c) => [c.title && !query ? h('h3', { class: 'set-part' }, c.title) : null, h('div', { class: 'set-card' }, c.items.map((i) => row(i, ctx)))]),
    );
  }

  /** Narrow (settings.css): the menu, one page, or the search box with what it found. */
  const showFor = (q) => { set.dataset.show = q ? 'search' : 'menu'; };
  const back = () => h('button', { class: 'set-back', type: 'button', onclick: () => { showFor(''); if (query) { query = search.value = ''; render(); } } }, icon('chevron-left'), 'Settings');

  function render() {
    clearOffs();
    renderNav();
    ctx.words = query.split(/\s+/).filter(Boolean);
    if (query) {
      const ids = new Set(allowed.map((c) => c.id));
      const hits = searchSettings(query, tr).filter((i) => ids.has(i.cat));
      const n = hits.filter(fits).length;
      if (!n) { mount(body, back(), h('div', { class: 'pb-empty' }, icon('search'), h('p', {}, `No settings match "${query}".`), h('p', { class: 'hint' }, 'Try one word, such as theme, sound, Tor or lock.'))); return; }
      const cats = [...new Set(hits.filter(fits).map((i) => i.cat))]; // the category with the best hit first
      mount(body, back(), h('p', { class: 'set-count dim', role: 'status' }, `${n} setting${n === 1 ? '' : 's'} for "${query}"`), cats.map((id) => section(allowed.find((c) => c.id === id), hits.filter((i) => i.cat === id))));
      return;
    }
    if (current === 'home' && home) { mount(body, back(), home(panel, ctx)); return; }
    const cat = allowed.find((c) => c.id === current) || allowed[0];
    mount(body, back(), section(cat, SETTINGS.filter((i) => i.cat === cat.id)));
  }

  search.addEventListener('input', debounce(() => { query = search.value.trim(); showFor(query); render(); }, 120));
  search.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && search.value) { e.stopPropagation(); search.value = ''; query = ''; showFor(''); render(); }
    if (e.key === 'Enter') body.querySelector('.set-control :is(input, select, button)')?.focus();
  });

  const panel = {
    el,
    destroy: () => clearOffs(),
    focusSearch: () => search.focus(),
    open(category) { if (known(category)) go(category); },
    /** Opens the page a setting is on and points at it. */
    show(id) {
      const item = SETTINGS.find((i) => i.id === id);
      if (!item || !known(item.cat)) return;
      go(item.cat);
      const at = body.querySelector(`[data-setting="${CSS.escape(id)}"]`);
      at?.scrollIntoView({ block: 'center' });
      at?.classList.add('found');
      at?.querySelector('.set-control :is(input, select, button)')?.focus({ preventScroll: true });
    },
    /** Show results for a search term. */
    setQuery(q) { query = String(q || '').trim(); search.value = query; showFor(query); render(); },
  };
  render();
  return panel;
}

// ----------------------------------------------------------------- built-in renderers shared by every page
registerSettingRenderer('accent', (item, ctx) => {
  const wrap = h('div', { class: 'set-swatches', role: 'radiogroup', 'aria-label': 'Accent colour' });
  const paint = () => {
    const cur = prefs.get(item.id);
    mount(wrap, ACCENTS.map((a) => h('button', { class: `swatch ${a.id === cur ? 'on' : ''}`, type: 'button', role: 'radio', 'aria-checked': String(a.id === cur), 'aria-label': a.label, 'data-tip': a.label, style: { '--c': a.color }, onclick: () => prefs.set(item.id, a.id) }, a.id === cur ? icon('check') : null)));
  };
  paint();
  ctx?.offs.push(prefs.on(`change:${item.id}`, paint));
  return wrap;
});

/** The themes as small pictures of a window. Also in the setup wizard. */
export function themeCards() {
  const wrap = h('div', { class: 'theme-cards', role: 'radiogroup', 'aria-label': 'Theme' });
  const paint = () => {
    const cur = prefs.get('appearance.theme');
    mount(wrap, SETTINGS.find((i) => i.id === 'appearance.theme').options.map((o) => h('button', { class: `theme-card ${o.value === cur ? 'on' : ''}`, type: 'button', role: 'radio', 'aria-checked': String(o.value === cur), onclick: () => prefs.set('appearance.theme', o.value) },
      h('span', { class: 'theme-pic', 'data-look': o.value, 'aria-hidden': 'true' }, h('span', { class: 'theme-win' }, h('i'), h('i'), h('i')), h('span', { class: 'theme-bar' })), h('span', { class: 'theme-name' }, o.label, o.value === cur ? icon('check') : null))));
  };
  paint();
  wrap.destroy = prefs.on('change:appearance.theme', paint);
  return wrap;
}
registerSettingRenderer('theme', (_item, ctx) => { const el = themeCards(); ctx.offs.push(el.destroy); return el; });

registerSettingRenderer('pqc', (_item, ctx) => {
  const host = h('div', {}, h('div', { class: 'skeleton', style: { height: '8rem' } }));
  import('./pqc-ui.js').then((m) => mount(host, m.pqcPanel(ctx)));
  return host;
});

registerSettingRenderer('site-shortcuts', () => h('button', { class: 'btn btn-sm', type: 'button', onclick: () => import('../proxy/shortcuts.js').then((m) => { m.shortcuts.restore(); toast('The built-in sites are back', { type: 'ok' }); }) }, icon('refresh'), 'Restore the built-in sites'));

registerSettingRenderer('sound-picks', (item, ctx) => {
  const host = h('div', { class: 'snd-picks' }, h('div', { class: 'skeleton', style: { height: '8rem' } }));
  import('../sound/picks.js').then((m) => mount(host, m.soundPicks(ctx)));
  return host;
});

registerSettingRenderer('proxy-profiles', () => {
  const host = h('div', { class: 'set-proxy' }, h('div', { class: 'skeleton', style: { height: '8rem' } }));
  Promise.all([import('../proxy/connect-panel.js')]).then(([m]) => {
    const panel = m.createConnectPanel({ compact: true });
    mount(host, panel.el);
  });
  return host;
});
