#!/usr/bin/env node
'use strict';
/*
 * The languages of the interface. Every text in the code is English; public/js/lang/<language>.json holds what stands there instead
 * (public/js/core/i18n.js exchanges it on its way to the screen).
 *
 *   npm run languages                 what each language lacks, and what it holds that the code no longer says
 *   npm run languages -- --list de    the texts German lacks, as JSON, with the place where each one is
 *   npm run languages -- --add de file.json    puts { "English": "German", ... } into the dictionary, checked and sorted
 *
 * Slots: {#} is a number, {~} a text of ours that is exchanged as well (an app, a role, an error), {} anything else: a person, a
 * file, a search word. "{#} file" and "{#} files" are two texts, so every language has its own plurals.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const LANG = path.join(ROOT, 'public', 'js', 'lang');
const LANGUAGES = ['de', 'es', 'fr', 'it', 'ja', 'nl', 'pt'];

// Where texts for people are. Not here: the XDS Global cover, the Chromebook-style screen, the terminals, names of games and sounds,
// and what the server only says in its own log.
const FOLDERS = ['core', 'os', 'proxy', 'ui', 'chat', 'ai', 'games', 'updates', 'fx', 'admin', 'home', 'sound'].map((d) => `public/js/${d}`).concat('server');
const NOT = /(?:cros-screen|nowgg-data|api-commands|films|sound\/list|terminal[\w-]*|console-cmds|os\/shell)\.js$|\/arcade\/|server\/(?:db\/|(?:app|audit|env-file|config|i2p[\w-]*|tor[\w-]*|net-guard|packages|settings|ai-models)\.js)/;
// Properties and calls whose words are for the program, not for people.
const KEYS = new Set(['class', 'className', 'id', 'style', 'src', 'href', 'type', 'role', 'icon', 'keywords', 'for', 'value', 'd', 'rel', 'target', 'autocomplete', 'inputmode', 'action', 'renderer', 'cat', 'method', 'headers', 'accept', 'key', 'code', 'event', 'kind', 'color', 'colors', 'accent', 'family', 'font', 'pattern', 'lang', 'viewBox', 'transform', 'sandbox', 'allow', 'referrerpolicy', 'credentials', 'cache', 'mode', 'usage', 'sql']);
const CALLS = new Set(['querySelector', 'querySelectorAll', 'closest', 'matches', 'addEventListener', 'removeEventListener', 'dispatchEvent', 'getElementById', 'getElementsByClassName', 'icon', 'require', 'createElement', 'createElementNS', 'matchMedia', 'getPropertyValue', 'setProperty', 'removeAttribute', 'getAttribute', 'hasAttribute', 'RegExp', 'CustomEvent', 'Event', 'fetch', 'debug', 'warn', 'info', 'log', 'startsWith', 'endsWith', 'includes', 'indexOf', 'split', 'replace', 'replaceAll', 'join', 'run', 'all', 'record', 'Worker', 'URL', 'BroadcastChannel', 'animate', 'getContext', 'addColorStop', 'test', 'match', 'emit', 'on', 'off', 'once', 'set', 'has', 'delete', 'fillText', 'DisplayNames', 'getItem', 'setItem', 'close', 'exec', 'note', 'write']);

// Texts that stand in no string of their own there: names of properties, of games' kinds, and what the page says before its scripts run.
const MORE = ['Length', 'Mass', 'Speed', 'Area', 'Time', 'Data', 'Temperature', 'Volume', 'Starting AWprox OS...', 'Action', 'Adventure', 'Arcade', 'Board', 'Card', 'Casual', 'Educational', 'Idle', 'Music', 'Platformer', 'Productivity', 'Puzzle', 'Racing', 'Role Playing', 'Simulation', 'Sports', 'Strategy', 'Tools', 'Trivia', 'Word', 'a member', 'an admin', 'a co-owner', 'the owner', 'member', 'admin', 'owner', 'unreachable', 'ready', 'AWprox team',
  'name', 'modified', 'size', 'type', 'folder', 'note', 'left half', 'right half', 'top left quarter', 'top right quarter', 'bottom left quarter', 'bottom right quarter', 'left third', 'middle third', 'right third', 'left two thirds', 'right two thirds'];
/** What h() makes text or a label of: every word there is for people, also a small one. */
const LABELS = new Set(['title', 'aria-label', 'placeholder', 'data-tip', 'data-name', 'alt', 'label', 'body', 'desc', 'hint', 'confirmText', 'okText', 'cancelText', 'text', 'detail', 'part', 'verb']);

const words = (s) => /\p{L}{2}/u.test(s.replace(/\{[#~]?\}/g, ' '));
/** Whether a text of the code is for people: a sentence or a capital word. `sure`: it stands where only such texts are. */
const forPeople = (s, sure) => words(s) && s.length < 900 && !/[{};]\s*$/.test(s.replace(/\{[#~]?\}/g, ''))
  && !/^(?:https?:|wss?:|data:|blob:|about:|\/|\.\/|\.[a-z]|#[\w-]+$|--|@|\$|\{~?\}[/:?&])/.test(s) && !/<\/?[a-z]|=>|\bvar\(|\brgba?\(|^[MLZ][\d .-]+|^\w+=|^[\w-]+\/[\w.+-]+$/.test(s)
  && !/^(?:SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|PRAGMA|SET|DROP) /.test(s) && !/^(?:Arrow|Page|Key|Digit|Num)[A-Z]\w*$|^(?:Escape|Backspace|Shift|Control|Meta|ContextMenu|Alt)$|^[A-Z][a-z]+[A-Z]\w*$|^<|^title, textarea|^[a-z]+(?:-[a-z]+)+ |^(?:section|x-admin-key|2-digit)\b|^\d+px|^\w+\(.*\)$|^(?:Mozilla|Bearer)\b|^Content-/.test(s)
  && (sure || /^\d+[ -][a-z]{3,}(?: [a-z]+)*$/.test(s) || /^[^\p{L}]*\p{Lu}[\p{Ll}\d]/u.test(s) || /^[^\p{L}]*[AI] /u.test(s) || (/ /.test(s.trim()) && !/^[a-z\d-]+(?: [a-z\d-]+)*$/.test(s) && /[a-z]{2}/.test(s)) || (/ /.test(s) && /\{[#~]?\}/.test(s)));
const isNumber = (src) => /(?:\bn\b|\bcount\b|\blength\b|\bsize\b|\btotal\b|Math\.|Number\(|minutes|seconds|hours|days|percent|formatBytes|\bms\b|\bmin\b|\bmax\b|\bleft\b)/.test(src) && !/\?|=>|join|name/i.test(src);

/** Expressions that give a text of ours. Any other gives something that people named or typed, which stays as it is. */
const OURS = /^(?:\(?\{|(?:LABEL|NAMES|PANELS|ROLE)\[|label\b|keyExchange\(|(?:w|panel|x)\.title\b)|\.label$|\.message$|^(?:a|app|runtime\.profile)\.name$|^(?:why|detail|field|kind|k|s\.error|f\.genre|i\.detail|status)$/;
const slot = (src) => (isNumber(src) ? '{#}' : OURS.test(src) ? '{~}' : '{}');

/** count(n, 'file'): "1 file", "2 files" (os/apps/files.js) */
const isCount = (node) => node.type === 'CallExpression' && node.callee.name === 'count' && node.arguments[1]?.type === 'Literal';

/** Every form a string expression can take: ['{#} file', '{#} files']. null when it is no text. */
function forms(node, src) {
  if (!node) return null;
  if (node.type === 'Literal') return typeof node.value === 'string' ? [node.value] : null;
  if (node.type === 'TemplateLiteral') {
    let out = [''];
    node.quasis.forEach((q, i) => {
      out = out.map((s) => s + q.value.cooked);
      const e = node.expressions[i];
      if (!e) return;
      const inner = forms(e, src) || [slot(src.slice(e.start, e.end))];
      out = out.length * inner.length > 24 ? out.map((s) => `${s}{}`) : out.flatMap((s) => inner.map((x) => s + x));
    });
    return out;
  }
  if (isCount(node)) { const [, one, many] = node.arguments; return [`{#} ${one.value}`, `{#} ${many ? many.value : `${one.value}s`}`]; }
  const either = (a, b) => { const [x, y] = [forms(a, src), forms(b, src)]; const or = (n, f) => f || [slot(src.slice(n.start, n.end))]; return x || y ? [...or(a, x), ...or(b, y)] : null; };
  if (node.type === 'ConditionalExpression') return either(node.consequent, node.alternate);
  if (node.type === 'LogicalExpression') return either(node.left, node.right);
  if (node.type === 'BinaryExpression' && node.operator === '+') {
    const [a, b] = [forms(node.left, src), forms(node.right, src)];
    if (!a && !b) return null;
    const other = (n) => [slot(src.slice(n.start, n.end))];
    return (a || other(node.left)).flatMap((x) => (b || other(node.right)).map((y) => x + y)).slice(0, 24);
  }
  return null;
}

/** All texts of a file: [[text, line], ...]. `server`: only what errors say. */
function textsOf(file, acorn) {
  const src = fs.readFileSync(file, 'utf8');
  const server = file.includes(`${path.sep}server${path.sep}`);
  const tree = acorn.parse(src, { ecmaVersion: 'latest', sourceType: server ? 'script' : 'module', allowReturnOutsideFunction: true, allowHashBang: true, locations: true });
  const out = [];
  const take = (node, sure) => { for (const s of forms(node, src) || []) { const t = s.replace(/\s+/g, ' ').trim(); if (forPeople(t, sure)) out.push([t, node.loc.start.line]); } };
  const name = (c) => (c.type === 'MemberExpression' ? c.property.name : c.name) || '';
  const walk = (node, parent) => {
    if (!node || typeof node.type !== 'string') return;
    if (/^(?:Import|Export(?:All|Named))/.test(node.type) && node.source) { node.declaration && walk(node.declaration, node); return; }
    if (node.type === 'ImportExpression') return;
    if (['Literal', 'TemplateLiteral', 'ConditionalExpression', 'LogicalExpression'].includes(node.type) || isCount(node) || (node.type === 'BinaryExpression' && node.operator === '+')) {
      const got = forms(node, src);
      const label = parent?.type === 'Property' && LABELS.has(parent.key.name ?? parent.key.value);
      if (got && !(server && !/Error$/.test(name(parent?.callee || {})))) take(node, !server && (label || (parent?.type === 'CallExpression' && name(parent.callee) === 'h' && parent.arguments.indexOf(node) > 1)));
      if (got) { for (const e of node.expressions || []) if (!forms(e, src)) walk(e, node); if (node.type !== 'Literal' && node.type !== 'TemplateLiteral' && !isCount(node)) for (const k of ['test', 'left', 'right', 'consequent', 'alternate']) if (node[k] && !forms(node[k], src)) walk(node[k], node); return; }
    }
    if (node.type === 'BinaryExpression' && /^[!=]==?$/.test(node.operator)) { for (const k of ['left', 'right']) if (node[k].type !== 'Literal') walk(node[k], node); return; }
    if (server && node.type === 'CallExpression' && name(node.callee) === 'systemMessage') for (const s of forms(node.arguments[2], src) || []) out.push([`{} ${s}`, node.loc.start.line]); // what the server writes into a group: "Sam left the group"
    if (server && node.type === 'VariableDeclarator' && node.id.name === 'STARTERS') for (const e of node.init.elements) out.push([e.value, e.loc.start.line]); // the tips on every desktop (home-messages.js)
    if (node.type === 'SwitchCase') { node.consequent.forEach((n) => walk(n, node)); return; }
    if (node.type === 'MemberExpression') { walk(node.object, node); if (node.computed && node.property.type !== 'Literal') walk(node.property, node); return; }
    if (node.type === 'Property') { const key = node.key.name ?? node.key.value; if (key === 'style') return; if (node.computed) walk(node.key, node); if (!KEYS.has(key) && !(/^data-/.test(key) && !LABELS.has(key))) walk(node.value, node); else if (!['Literal', 'TemplateLiteral'].includes(node.value.type)) walk(node.value.type === 'ConditionalExpression' ? node.value.test : node.value, node); return; }
    if ((node.type === 'CallExpression' || node.type === 'NewExpression') && CALLS.has(name(node.callee))) { walk(node.callee, node); for (const a of node.arguments) if (!forms(a, src)) walk(a, node); return; }
    for (const k of Object.keys(node)) { const v = node[k]; if (Array.isArray(v)) v.forEach((n) => walk(n, node)); else if (v && typeof v === 'object' && k !== 'loc') walk(v, node); }
  };
  walk(tree, null);
  if (server) for (const [, field] of src.matchAll(/\bfield: '([^']+)'/g)) out.push([field, 0]); // "display name must be text"
  return out;
}

/** English text -> the places where it stands. */
function texts() {
  const acorn = require('internal/deps/acorn/acorn/dist/acorn'); // the parser inside Node.js itself (--expose-internals), only for this script
  const all = new Map();
  const visit = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      const rel = path.relative(ROOT, p).replaceAll('\\', '/');
      if (e.isDirectory()) visit(p);
      else if (/\.js$/.test(p) && !NOT.test(rel)) for (const [t, line] of textsOf(p, acorn)) all.set(t, [...(all.get(t) || []), `${rel}:${line}`]);
    }
  };
  for (const f of FOLDERS) visit(path.join(ROOT, f));
  for (const [, group] of fs.readFileSync(path.join(ROOT, 'public/js/sound/list.js'), 'utf8').matchAll(/^ {2}\["\w+","([^"]+)"\],?\r?$/gm)) MORE.push(group); // groups of sounds
  for (const [, genre] of fs.readFileSync(path.join(ROOT, 'public/js/os/apps/films.js'), 'utf8').matchAll(/"genre": "([^"]+)"/g)) MORE.push(...genre.split(' · '));
  for (const t of MORE) if (!all.has(t)) all.set(t, ['scripts/languages.js:0']);
  return all;
}

const read = (lang) => { try { return JSON.parse(fs.readFileSync(path.join(LANG, `${lang}.json`), 'utf8')); } catch (err) { if (err.code === 'ENOENT') return {}; throw err; } };
const slots = (s) => (s.match(/\{[#~]?\}|\{\d\}/g) || []).length;
/** What is wrong with a translation, or ''. {1} and {2} name slots by number where a language needs another order. */
const wrong = (en, to) => (typeof to !== 'string' || !to.trim() ? 'is empty' : slots(en) !== slots(to) ? `has ${slots(to)} slots instead of ${slots(en)}` : /[<>]/.test(to) && !/[<>]/.test(en) ? 'has < or >' : '');

function main() {
  const [what, lang, file] = process.argv.slice(2);
  if (what === '--add') {
    const dict = read(lang);
    let bad = 0;
    for (const [en, to] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))) { const why = wrong(en, to); if (why) { bad++; console.error(`${en.slice(0, 80)}: ${why}`); } else dict[en] = to.trim(); }
    fs.mkdirSync(LANG, { recursive: true });
    fs.writeFileSync(path.join(LANG, `${lang}.json`), `${JSON.stringify(Object.fromEntries(Object.entries(dict).sort(([a], [b]) => (a < b ? -1 : 1))), null, 0).replace(/","/g, '",\n"')}\n`);
    console.log(`${lang}: ${Object.keys(dict).length} texts, ${bad} refused`);
    return;
  }
  const all = texts();
  if (what === '--list') { const have = lang ? read(lang) : {}; console.log(JSON.stringify(Object.fromEntries([...all].filter(([t]) => !(t in have)).map(([t, at]) => [t, at[0]])), null, 1)); return; }
  console.log(`${all.size} texts in the code`);
  for (const l of LANGUAGES) { const have = read(l); console.log(`${l}: ${[...all.keys()].filter((t) => !(t in have)).length} missing, ${Object.keys(have).filter((t) => !all.has(t)).length} no longer used, ${Object.entries(have).filter(([en, to]) => wrong(en, to)).length} wrong`); }
}

if (require.main === module) {
  if (!process.execArgv.includes('--expose-internals')) process.exit(spawnSync(process.execPath, ['--expose-internals', __filename, ...process.argv.slice(2)], { stdio: 'inherit' }).status ?? 1);
  try { main(); } catch (err) { console.error(err.message); process.exitCode = 1; }
}

module.exports = { LANGUAGES, read, wrong };
