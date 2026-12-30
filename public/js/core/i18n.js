/* The interface in other languages. Every text in the code is English. For another language this file exchanges the texts on their
 * way to the screen, wherever the code puts them: a MutationObserver hears of each one before the browser paints it. What people
 * write themselves stays as it is (THEIRS), and a text that no dictionary has is left alone. Dictionaries: ../lang/<language>.json, made with scripts/languages.js. */
import { prefs } from './prefs.js';
import { local } from './storage.js';

export const LANGUAGES = ['de', 'es', 'fr', 'it', 'ja', 'nl', 'pt'];
const ATTRIBUTES = ['title', 'aria-label', 'placeholder', 'data-tip', 'alt', 'aria-description', 'aria-valuetext', 'label', 'data-name']; // data-name: what styles show beside something
/** What people wrote or named, by its class. Where there is none: translate="no". */
const THEIRS = ['[translate="no"]', '.msg-text:not([translate="yes"])', '.msg-file', '.person strong', '.online-person .truncate', '.conv-top strong', 'strong.truncate',
  '.ai-body', '.ai-item-main', '.fm-name:not([translate="yes"])', '.fm-crumb:not([translate="yes"])', '.fm-details strong:not([translate="yes"])', '.notes-item', '.notes-view', '.pb-tab-title:not([translate="yes"])', '.pb-bm', '.pb-sug .truncate', '.pb-link .truncate:not(.dim)', '.pb-tile-title',
  '.gcard-title', '.hero-body h1', '.gd-info h1', '.movie-title', '.snd-pad', '.up-item h2', '.up-body', '.um-note', '.adm-detail', '.awx-banner-text', '.sm-name:not([translate="yes"])', '.sm-text:not([translate="yes"])', '.term', '.ace_editor', '.xterm', '.cros'].join(', ');
const NOT_ITS_TEXT = 'title, textarea, script, noscript, style, code, pre, [contenteditable]'; // their attributes are the interface's, their text is not
const KEEP = 3000;
const LONGEST = 800; // no text with slots is longer, and comparing a long one with all of them takes time

/** The region whose dates, times and numbers are used. */
export function locale() {
  const v = prefs.get('appearance.locale');
  if (v !== 'auto') return v;
  try { return Intl.getCanonicalLocales(navigator.language)[0]; } catch { return undefined; /* "en-US@posix", on some Linux: as the browser likes it */ }
}
/** The language of the interface: one that has a dictionary, else English. */
export const language = () => { const l = String(locale()).split('-')[0]; return LANGUAGES.includes(l) ? l : 'en'; };

let dict = null; // English -> the chosen language; null for English
let shapes = null; // the texts with slots, by the letter they begin or end with
const known = new Map(); // answers for texts with slots, and for those no dictionary has
/** Texts that were shown in English although another language is chosen (tests look at it). */
export const untranslated = new Set();

/** {#} a number, {~} a text of ours, which is exchanged as well, {} anything else: a person, a file, a search word. {1}, {2}: in another order. */
const SLOT = /\{([#~]|\d?)\}/g;
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function sortOut(entries) {
  shapes = { first: new Map(), last: new Map() };
  for (const [en, to] of entries) {
    if (!en.includes('{')) continue;
    const parts = en.split(SLOT); // text, kind of slot, text, kind of slot, text
    const re = new RegExp(`^${parts.map((p, i) => (i % 2 ? (p === '#' ? '(-?[\\d.,\\u00a0\\u202f]+(?: ?[kKMGT]?B)?)' : '((?:(?! · ).)*?)') : escape(p))).join('')}$`, 's');
    const kinds = parts.filter((_p, i) => i % 2);
    const [by, letter] = parts[0] ? [shapes.first, parts[0][0]] : [shapes.last, parts.at(-1).at(-1) ?? ''];
    if (!by.has(letter)) by.set(letter, []);
    by.get(letter).push({ re, to, kinds, fixed: parts.filter((_p, i) => !(i % 2)).join('').length });
  }
  for (const by of Object.values(shapes)) for (const list of by.values()) list.sort((a, b) => b.fixed - a.fixed); // the most exact one first
}

function look(text) {
  const exact = dict.get(text);
  if (exact !== undefined) return exact;
  if (known.has(text)) return known.get(text);
  if (text.length > LONGEST) return null;
  let found = null;
  const counted = /^(.+)( \(\d+\))$/s.exec(text); // "New (5)"
  if (counted && dict.has(counted[1])) found = dict.get(counted[1]) + counted[2];
  for (const { re, to, kinds } of [...(shapes.first.get(text[0]) || []), ...(shapes.last.get(text.at(-1)) || []), ...(shapes.last.get('') || [])]) {
    const m = found === null && re.exec(text);
    if (!m) continue;
    let n = 0;
    found = to.replace(SLOT, (_all, which) => { n += 1; const i = Number(which) || n; return kinds[i - 1] === '~' ? tr(m[i]) : m[i]; });
    break;
  }
  if (found === null && text.includes(' · ')) { const parts = text.split(' · '); const to = parts.map((p) => tr(p)); if (to.some((p, i) => p !== parts[i])) found = to.join(' · '); }
  if (known.size >= KEEP) known.clear();
  known.set(text, found);
  return found;
}

/** A text in the chosen language, or as it is. For code that looks through texts, such as a search; showing one needs nothing. */
export function tr(text) {
  if (!dict) return text;
  const s = String(text);
  const core = s.trim();
  if (!/\p{L}/u.test(core)) return s;
  const to = look(core.replace(/\s+/g, ' '));
  if (to === null) { if (/[a-z]{2}/.test(core) && untranslated.size < 500) untranslated.add(core); return s; }
  return s.replace(core, () => to);
}

const shown = new WeakMap(); // text node or element -> what the code wrote and what stands there: { [attribute or '']: [English, shown] }
function exchange(node, name, now, put) {
  const had = shown.get(node)?.[name];
  const en = had && had[1] === now ? had[0] : now; // something else stands there: the code has written a new text
  const to = tr(en);
  if (to !== en || had) shown.set(node, { ...shown.get(node), [name]: [en, to] });
  if (to !== now) put(to);
}
const text = (node) => exchange(node, '', node.data, (to) => { node.data = to; });
const attribute = (el, name) => { const now = el.getAttribute(name); if (now) exchange(el, name, now, (to) => el.setAttribute(name, to)); };
const attributes = (el) => { for (const name of ATTRIBUTES) if (el.hasAttribute(name)) attribute(el, name); };
const ours = (el) => el && !el.closest(THEIRS);

/** Exchanges everything in an element (or a text node) now. Needed only before measuring something that was just put on the page. */
export function translate(root) {
  if (!dict && !shown.has(root) && root !== document.documentElement) return;
  const el = root.nodeType === 1 ? root : root.parentElement;
  if (!ours(el)) return;
  if (root.nodeType === 3) { if (!el.closest(NOT_ITS_TEXT)) text(root); return; }
  if (root.nodeType !== 1 || root.parentElement?.closest(NOT_ITS_TEXT)) return;
  const enter = (n) => {
    if (n.nodeType === 3) { text(n); return NodeFilter.FILTER_SKIP; }
    if (n.matches(THEIRS)) return NodeFilter.FILTER_REJECT;
    attributes(n);
    return n.matches(NOT_ITS_TEXT) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
  };
  if (enter(root) !== NodeFilter.FILTER_REJECT) document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, enter).nextNode(); // nothing is accepted, so one step goes through all of it
}

const observer = new MutationObserver((records) => {
  for (const r of records) {
    if (r.type === 'childList') r.addedNodes.forEach(translate);
    else if (r.type === 'characterData') translate(r.target);
    else if (ours(r.target)) attribute(r.target, r.attributeName);
  }
  observer.takeRecords(); // what this did itself
});

let wanted = '';
async function load() {
  const l = language();
  if (l === wanted) return;
  wanted = l;
  const entries = l === 'en' ? null : await fetch(new URL(`../lang/${l}.json`, import.meta.url)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))).then(Object.entries).catch((err) => { console.warn(`The dictionary for ${l} did not load: ${err.message}`); return null; });
  if (l !== wanted) return; // another one was picked meanwhile
  known.clear();
  untranslated.clear();
  dict = entries && new Map(entries);
  if (entries) sortOut(entries);
}
await load(); // every page of the interface waits for it, so nothing is seen in English first

/** Many regions read the clock as 14:05. Until somebody chooses, the clock is the region's. */
const regional = () => !new Intl.DateTimeFormat(locale(), { hour: 'numeric' }).resolvedOptions().hour12;
const clock = () => { if (!local.get('prefs.changed', {})['appearance.clock24']) prefs.set('appearance.clock24', regional(), { at: 0 }); };

/** Keeps the page in the chosen language from now on. */
export function startLanguage() {
  const root = document.documentElement;
  const apply = () => {
    clock();
    root.lang = dict ? wanted : 'en';
    root.dataset.region = locale() || ''; // for core/dom.js, which the cover page uses too
    translate(root);
    if (dict) observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
    else observer.disconnect();
  };
  apply();
  prefs.on('change:appearance.locale', () => load().then(apply));
  prefs.on('reset', (ids) => { if (ids.includes('appearance.clock24')) prefs.set('appearance.clock24', regional()); });
}
