/* Searchable settings panel driven by the settings schema.
 * Custom controls and button actions are provided through registries so each app can plug in what it owns. */
import { h, mount, debounce } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { prefs } from '../core/prefs.js';
import { CATEGORIES, SETTINGS, ACCENTS, searchSettings } from '../core/settings-schema.js';
import { toggle, rangeInput, selectInput, toast } from '../core/ui.js';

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

function control(item, ctx) {
  const value = prefs.get(item.id);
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
      const btn = h('button', { class: `btn btn-sm ${item.danger ? 'btn-danger' : ''}`, type: 'button', disabled: !handler }, handler ? item.label : 'Not available here');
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
  const wide = item.type === 'custom' || item.type === 'text';
  const info = h(
    'div',
    { class: 'set-info' },
    h('div', { class: 'set-label' }, item.label),
    item.desc ? h('div', { class: 'set-desc' }, item.desc) : null,
    item.requires ? h('div', { class: 'set-req' }, icon('info'), item.requires) : null,
  );
  return h('div', { class: `set-row ${wide ? 'wide' : ''}`, 'data-setting': item.id }, info, h('div', { class: 'set-control' }, control(item, ctx)));
}

/**
 * @param {{categories?: string[], initial?: string, onNavigate?: (page:string)=>void}} [opts]
 */
export function createSettingsPanel({ categories, initial, extra = {} } = {}) {
  const allowed = categories ? CATEGORIES.filter((c) => categories.includes(c.id)) : CATEGORIES;
  const ctx = { offs: [], rerender: () => render(), ...extra };
  let current = initial && allowed.some((c) => c.id === initial) ? initial : allowed[0].id;
  let query = '';

  const search = h('input', { class: 'input set-search', type: 'search', placeholder: 'Search settings', 'aria-label': 'Search settings' });
  const nav = h('nav', { class: 'set-nav', 'aria-label': 'Settings categories' });
  const body = h('div', { class: 'set-body' });
  const el = h('div', { class: 'set' }, h('aside', { class: 'set-side' }, h('div', { class: 'set-search-wrap' }, icon('search'), search), nav), body);

  function clearOffs() {
    // Keep long-lived listeners only for the current render.
    for (const off of ctx.offs.splice(0)) off();
  }

  function renderNav() {
    mount(nav, allowed.map((c) => h('button', { class: `set-nav-item ${!query && c.id === current ? 'active' : ''}`, type: 'button', onclick: () => { query = ''; search.value = ''; current = c.id; render(); } }, icon(c.icon), h('span', {}, c.label))));
  }

  function section(cat, items) {
    const resettable = items.filter((i) => i.type !== 'action' && i.type !== 'custom' || i.type === 'custom');
    return h(
      'section',
      { class: 'set-section' },
      h('header', { class: 'set-head' }, h('div', {}, h('h2', {}, cat.label), h('p', { class: 'muted' }, cat.desc)), query ? null : h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { prefs.reset(resettable.filter((i) => i.type !== 'action').map((i) => i.id)); toast(`${cat.label} reset to defaults`, { type: 'ok', timeout: 2200 }); render(); } }, 'Reset section')),
      h('div', { class: 'set-card' }, items.map((i) => row(i, ctx))),
    );
  }

  function render() {
    clearOffs();
    renderNav();
    const allowedIds = new Set(allowed.map((c) => c.id));
    if (query) {
      const hits = searchSettings(query).filter((i) => allowedIds.has(i.cat));
      if (!hits.length) { mount(body, h('div', { class: 'pb-empty' }, icon('search'), h('p', {}, `No settings match "${query}".`))); return; }
      mount(body, allowed.filter((c) => hits.some((i) => i.cat === c.id)).map((c) => section(c, hits.filter((i) => i.cat === c.id))));
      return;
    }
    const cat = allowed.find((c) => c.id === current) || allowed[0];
    mount(body, section(cat, SETTINGS.filter((i) => i.cat === cat.id)));
  }

  search.addEventListener('input', debounce(() => { query = search.value.trim(); render(); }, 120));
  render();

  return {
    el,
    destroy: () => clearOffs(),
    focusSearch: () => search.focus(),
    open(category) { if (allowed.some((c) => c.id === category)) { query = ''; search.value = ''; current = category; render(); } },
    /** Show results for a search term (used by the launcher). */
    setQuery(q) { query = String(q || '').trim(); search.value = query; render(); },
  };
}

// ----------------------------------------------------------------- built-in renderers shared by every page
registerSettingRenderer('accent', (item) => {
  const wrap = h('div', { class: 'set-swatches', role: 'radiogroup', 'aria-label': 'Accent colour' });
  const paint = () => {
    const cur = prefs.get(item.id);
    mount(wrap, ACCENTS.map((a) => h('button', { class: `swatch ${a.id === cur ? 'on' : ''}`, type: 'button', role: 'radio', 'aria-checked': String(a.id === cur), 'aria-label': a.label, 'data-tip': a.label, style: { '--c': a.color }, onclick: () => prefs.set(item.id, a.id) }, a.id === cur ? icon('check') : null)));
  };
  paint();
  prefs.on(`change:${item.id}`, paint);
  return wrap;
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
