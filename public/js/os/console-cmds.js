/* The setup commands of the Terminal and the startup console. They change settings of this browser only. What they ask the server is
 * only read, and every answer says who gave it. The server itself is changed in its own terminal: npm run cli (scripts/cli.js). */
import { h, formatBytes } from '../core/dom.js';
import { get, post } from '../core/api.js';
import { auth } from '../core/auth.js';
import { prefs } from '../core/prefs.js';
import { local } from '../core/storage.js';
import { SETTINGS_BY_ID, defaults } from '../core/settings-schema.js';
import { connection, keyExchange } from '../core/connection.js';
import { checkSetting } from '../ui/settings-panel.js';
import { runtime } from '../proxy/runtime.js';
import { profiles } from '../proxy/profiles.js';
import { APPS, APP_BY_ID } from './apps.js';

const here = (...lines) => ({ from: 'browser', text: lines.flat().filter((l) => l != null).join('\n') });
const server = (...lines) => ({ from: 'server', text: lines.flat().filter((l) => l != null).join('\n') });
const table = (rows) => { const w = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i]).length))); return rows.map((r) => r.map((c, i) => (i === r.length - 1 ? c : String(c).padEnd(w[i]))).join('  ').trimEnd()); };
/** Asks the server; what goes wrong is marked as its answer, unless it was never asked. */
const ask = async (work) => { try { return await work; } catch (err) { if (err.name === 'ApiError') err.from = 'server'; throw err; } };
const CLI = 'npm run cli';

// ------------------------------------------------------------------ startup configuration
/** The startup settings by the names used here. Each is one of AWprox's settings, checked by the same rules. */
export const CONFIG = {
  'boot.animation': 'startup.boot',
  'boot.console': 'startup.console',
  'boot.windows': 'startup.restoreSession',
  'boot.apps': 'startup.apps',
  'proxy.start': 'performance.preload',
  'proxy.connect': 'proxy.autoConnect',
  'proxy.reconnect': 'proxy.autoReconnect',
  'proxy.through': 'proxy.profile',
  'proxy.block-ads': 'proxy.blockAds',
  'proxy.test-url': 'proxy.testUrl',
  'proxy.latency-check': 'proxy.latencyInterval',
  'display.power-saving': 'performance.lowPower',
  'lock.minutes': 'security.lockMinutes',
};
const THROUGH = { direct: 'builtin', tor: 'tor', i2p: 'i2p' };
const YES = new Set(['on', 'yes', 'true', '1']);
const NO = new Set(['off', 'no', 'false', '0']);
const itemOf = (name) => { const id = Object.hasOwn(CONFIG, name || '') ? CONFIG[name] : null; if (!id) throw new Error(`${name || 'That'} is not a startup setting. "config" lists them.`); return SETTINGS_BY_ID.get(id); };

/** What a setting may be. */
function allowed(name) {
  const item = itemOf(name);
  if (item.type === 'toggle') return ['on', 'off'];
  if (item.type === 'select') return item.options.map((o) => o.value);
  if (name === 'proxy.through') return Object.keys(THROUGH);
  return name === 'boot.apps' ? ['none', ...APPS.map((a) => a.id)] : [];
}
const inWords = (name) => (name === 'boot.apps' ? 'app names with commas between them, or none (see "apps")' : allowed(name).join(' | ') || 'a web address such as https://example.com/');

/** A setting's value as text, and text as its value. */
function write(name, value) {
  const item = itemOf(name);
  if (item.type === 'toggle') return value ? 'on' : 'off';
  if (name === 'proxy.through') return Object.keys(THROUGH).find((k) => THROUGH[k] === value) || 'direct';
  if (name === 'boot.apps') return value.join(', ') || 'none';
  return String(value);
}
function read(name, text) {
  const item = itemOf(name);
  const word = text.trim();
  const low = word.toLowerCase();
  const no = () => new Error(`${name} can be: ${inWords(name)}`);
  if (item.type === 'toggle') { if (YES.has(low)) return true; if (NO.has(low)) return false; throw no(); }
  if (item.type === 'select') { if (allowed(name).includes(low)) return low; throw no(); }
  if (name === 'proxy.through') { if (Object.hasOwn(THROUGH, low)) return THROUGH[low]; throw no(); }
  if (name === 'boot.apps') {
    const ids = low === 'none' ? [] : low.split(/[\s,]+/).filter(Boolean);
    const bad = ids.find((id) => !APP_BY_ID.has(id));
    if (bad) throw new Error(`boot.apps: there is no app called "${bad}". "apps" lists them.`);
    return [...new Set(ids)];
  }
  const problem = checkSetting(item.id, word);
  if (problem) throw new Error(`${name}: ${problem}`);
  return word;
}
const now = (name) => write(name, prefs.get(CONFIG[name]));

/** What is set but cannot work, each with what to do. */
async function problems() {
  const out = [];
  for (const [name, id] of Object.entries(CONFIG)) {
    const value = prefs.get(id);
    if (name === 'boot.apps') { const gone = value.filter((x) => !APP_BY_ID.has(x)); if (gone.length) out.push(`boot.apps: ${gone.join(', ')} cannot open here. To drop it: config set boot.apps "${value.filter((x) => APP_BY_ID.has(x)).join(', ') || 'none'}"`); continue; }
    try { read(name, write(name, value)); } catch (err) { out.push(`${err.message}. To put it right: config reset ${name}`); }
  }
  const net = profiles.activeId();
  if (net !== 'builtin') { await profiles.loadInfo(); if (!profiles.active().available) out.push(`proxy.through is ${net}, but: ${profiles.active().unavailableReason} To go straight: config set proxy.through direct`); }
  if (prefs.get('startup.console') === 'off') out.push('boot.console is off: Esc and F2 do not open this console while AWprox OS starts. It stays in Start and under Power.');
  return out;
}

const asText = () => Object.keys(CONFIG).map((name) => `${`${name} = ${now(name)}`.padEnd(44)} # ${inWords(name)}`).join('\n');

/** Takes edited lines ("name = value"). Nothing is saved while a line is wrong. Returns { errors, changed }. */
function take(text) {
  const errors = []; const next = new Map();
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/(^|\s)#.*$/, '').trim();
    if (!line) return;
    const at = line.indexOf('=');
    try { if (at < 0) throw new Error('write it as name = value'); const name = line.slice(0, at).trim(); next.set(name, read(name, line.slice(at + 1))); } catch (err) { errors.push(`Line ${i + 1}: ${err.message}`); }
  });
  if (errors.length) return { errors, changed: [] };
  return { errors, changed: [...next].filter(([name, value]) => prefs.set(CONFIG[name], value)).map(([name]) => name) };
}

function editor(sh) {
  return sh.show((done) => {
    const area = h('textarea', { spellcheck: false, 'aria-label': 'Startup configuration', wrap: 'off' });
    area.value = asText();
    area.rows = Object.keys(CONFIG).length + 1;
    const wrong = h('div', { class: 'term-row err', role: 'alert' });
    const save = () => { const { errors, changed } = take(area.value); if (errors.length) { wrong.textContent = errors.join('\n'); return; } done(here(changed.length ? ['Saved:', ...changed.map((name) => `  ${name} = ${now(name)}`)] : 'Nothing changed.')); };
    area.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(here('Closed without saving.')); } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
    });
    area.setSelectionRange(0, 0);
    return h('div', { class: 'term-edit' }, area, wrong, h('div', { class: 'row' }, h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: save }, 'Save'), h('button', { class: 'btn btn-sm', type: 'button', onclick: () => done(here('Closed without saving.')) }, 'Cancel'), h('span', { class: 'term-row dim' }, 'Ctrl+S saves, Esc closes')));
  });
}

const config = Object.assign(async (args, sh) => {
  const [what = 'list', name, ...rest] = args;
  if (what === 'list') return here(table(Object.keys(CONFIG).map((n) => [n, now(n), prefs.get(CONFIG[n]) !== null && JSON.stringify(prefs.get(CONFIG[n])) !== JSON.stringify(defaults()[CONFIG[n]]) ? 'changed' : ''])), '', 'config edit changes them as text. config set <name> <value> changes one.');
  if (what === 'get') return here(`${name} = ${itemOf(name) && now(name)}`, itemOf(name).desc, `Can be: ${inWords(name)}`);
  if (what === 'set') {
    const [key, value] = name?.includes('=') ? [name.split('=')[0], [name.split('=').slice(1).join('='), ...rest].join(' ')] : [name, rest.join(' ').replace(/^=\s*/, '')];
    if (!key || !value) throw new Error('usage: config set <name> <value>');
    const changed = prefs.set(CONFIG[itemOf(key) && key], read(key, value));
    return here(`${key} = ${now(key)}${changed ? '' : ' (it was that already)'}`, key === 'proxy.through' && prefs.get('proxy.profile') !== 'builtin' && (await profiles.loadInfo(), !profiles.active().available) ? `It cannot work right now: ${profiles.active().unavailableReason}` : null);
  }
  if (what === 'reset') {
    if (name && name !== 'all') { itemOf(name); prefs.reset([CONFIG[name]]); return here(`${name} = ${now(name)} (its default)`); }
    if (name !== 'all') throw new Error('config reset <name> puts one back, config reset all puts back every startup setting.');
    prefs.reset(Object.values(CONFIG));
    return here('Every startup setting is back at its default. Files, notes and the rest of Settings are untouched.');
  }
  if (what === 'check') { const bad = await problems(); return here(bad.length ? bad.map((p) => `- ${p}`) : `${Object.keys(CONFIG).length} settings checked, nothing wrong.`); }
  if (what === 'edit') return editor(sh);
  throw new Error('usage: config [list | get <name> | set <name> <value> | reset <name|all> | check | edit]');
}, { hints: ([what, name]) => (!what ? ['list', 'get', 'set', 'reset', 'check', 'edit'] : !name ? [...Object.keys(CONFIG), ...(what === 'reset' ? ['all'] : [])] : what === 'set' && Object.hasOwn(CONFIG, name) ? allowed(name) : []) });

// ------------------------------------------------------------------ network
const ping = async () => { const t = performance.now(); await get('/api/health', { timeout: 6000 }); return performance.now() - t; };
const address = (c) => `Your address   ${c.address || 'not known'}${c.family ? ` (IPv${c.family})` : ''}`;

const net = Object.assign(async ([what = 'status', count]) => {
  if (what === 'ip') return server(address(await ask(connection())), 'This is the address websites of AWprox see. Your router or provider gives it out; a web page cannot change it.');
  if (what === 'ping') {
    const n = Math.min(20, Math.max(1, Number(count) || 4));
    const times = [];
    await ask((async () => { await ping(); for (let i = 0; i < n; i++) times.push(await ping()); })()); // the first one also opens the connection
    return server(times.map((t, i) => `${i + 1}  ${t.toFixed(0)} ms`), `fastest ${Math.min(...times).toFixed(0)} ms, on average ${(times.reduce((a, b) => a + b) / n).toFixed(0)} ms, slowest ${Math.max(...times).toFixed(0)} ms`);
  }
  if (what === 'config') return [
    here('What can be set here (config set <name> <value>):', table(['proxy.through', 'proxy.test-url', 'proxy.latency-check', 'proxy.connect', 'proxy.reconnect'].map((n) => [`  ${n}`, now(n), inWords(n)]))),
    server(`The server's own address, port and proxy settings (HOST, PORT, TRUST_PROXY and more) are changed in its terminal: ${CLI} -- net`, auth.user?.role === 'owner' ? 'To see them here: server network' : null),
  ];
  if (what !== 'status') throw new Error('usage: net [status | ip | ping [times] | config]');
  const link = navigator.connection;
  const browser = here(table([
    ['Online', navigator.onLine ? 'yes' : 'no: this device has no network'],
    ['AWprox at', location.host],
    ['Secure page', window.isSecureContext ? 'yes' : 'no: the proxy needs https:// (or localhost)'],
    ...(link?.effectiveType ? [['Network', `${link.effectiveType}, about ${link.downlink} Mbit/s, ${link.rtt} ms (the browser's estimate)`]] : []),
  ]));
  try {
    await ping(); // opens the connection, so the next one measures only the way there and back
    const [c, ms] = await Promise.all([connection(), ping()]);
    return [browser, server(address(c), `Answers in     ${ms.toFixed(0)} ms`, `Encryption     ${c.https ? `${keyExchange(c.tls)}` : 'none: this page came over http'}`, c.forwarded ? 'Between        a proxy such as nginx or Cloudflare passes your requests on' : null)];
  } catch (err) { return [browser, server(`Not reachable: ${err.message}`)]; }
}, { hints: ([what]) => (what ? [] : ['status', 'ip', 'ping', 'config']) });

// ------------------------------------------------------------------ proxy, Tor, I2P
const steps = (list) => list.map((s) => `${s.ok ? 'ok  ' : 'FAIL'}  ${s.label}: ${s.detail} (${s.ms} ms)`);
const state = () => ({ ready: `connected${runtime.latencyMs != null ? `, ${runtime.latencyMs} ms` : ''}`, degraded: 'connection lost, trying again', starting: 'connecting', error: `not connected: ${runtime.error}`, idle: 'not started here (the Browser starts it)' })[runtime.status] || runtime.status;

const proxy = Object.assign(async ([what = 'status', value]) => {
  await profiles.loadInfo();
  if (what === 'status') {
    const { info } = profiles;
    return [
      here(table([['Engine', state()], ['Goes through', now('proxy.through')], ['Ads and trackers', prefs.get('proxy.blockAds') ? 'blocked' : 'let through']])),
      server(!info ? `Not reachable: ${profiles.infoError}` : table([['Proxy', info.enabled ? 'on' : 'turned off (PROXY_ENABLED)'], ...['tor', 'i2p'].map((n) => [n === 'tor' ? 'Tor' : 'I2P', !info[n] ? 'not set up' : info[n].ok === true ? 'reachable' : 'set up, not reachable now']), ['Post-quantum', `${info.pqc?.mode || 'not known'} mode towards websites`]])),
    ];
  }
  if (what === 'start') { await runtime.start({ profile: profiles.active() }); return here(`Connected: ${profiles.active().name}.`); }
  if (what === 'stop') { runtime.stop(); return here('Stopped in this window. Open Browser windows keep theirs.'); }
  if (what === 'reconnect') { await runtime.reconnect(); return here('Connected again.'); }
  if (what === 'test') {
    const before = prefs.get('proxy.testUrl');
    if (value) prefs.set('proxy.testUrl', read('proxy.test-url', /^https?:/i.test(value) ? value : `https://${value}`), { silent: true });
    try { const r = await runtime.test(profiles.active()); return here(steps(r.steps), r.ok ? 'The proxy works.' : 'The proxy does not work right now.'); } finally { if (value) prefs.set('proxy.testUrl', before, { silent: true }); }
  }
  if (what === 'through') return config(['set', 'proxy.through', value || '']);
  if (what === 'clear') { if (value !== 'yes') throw new Error('This signs you out of every website opened through the proxy. To do it: proxy clear yes'); await runtime.clearSiteData(); return here('Cookies and storage of proxied websites are gone.'); }
  throw new Error('usage: proxy [status | start | stop | reconnect | test [address] | through <direct|tor|i2p> | clear]');
}, { hints: ([what]) => (!what ? ['status', 'start', 'stop', 'reconnect', 'test', 'through', 'clear'] : what === 'through' ? Object.keys(THROUGH) : []) });

/** tor and i2p: whether the server can use the network, and sending this browser's tabs through it. */
const network = (id, name) => Object.assign(async ([what = 'status']) => {
  await profiles.loadInfo();
  const p = profiles[id]();
  const { info } = profiles;
  if (what === 'on') { if (!p.available) throw new Error(p.unavailableReason); profiles.setActive(id); return here(`Every website now goes through ${name}, and never straight.`); }
  if (what === 'off') { if (profiles.activeId() === id) profiles.setActive('builtin'); return here(`Websites go ${profiles.activeId() === 'builtin' ? 'straight from the server' : `through ${profiles.active().name.replace('Through ', '')}`}.`); }
  if (what === 'test') { const r = await runtime.test(p); return here(steps(r.steps)); }
  if (what !== 'status') throw new Error(`usage: ${id} [status | on | off | test]`);
  return [
    here(`${name} is ${profiles.activeId() === id ? 'on' : 'off'} in this browser.${p.available ? '' : ` ${p.unavailableReason}`}`),
    server(!info ? `Not reachable: ${profiles.infoError}` : !info[id] ? `${name} is not set up. The server's owner can: ${CLI} -- ${id}` : `${name} is set up and ${info[id].ok === true ? 'reachable' : 'not reachable right now'}.${id === 'i2p' && info.i2p.ok ? ` Ordinary websites leave I2P through ${info.i2p.out === 'tor' ? 'Tor' : info.i2p.out || 'nothing right now: no out-proxy answers'}.` : ''}`),
  ];
}, { hints: ([what]) => (what ? [] : ['status', 'on', 'off', 'test']) });

// ------------------------------------------------------------------ the server, only looking
const owner = () => { if (auth.user?.role !== 'owner') throw Object.assign(new Error(`Only the owner may see this. On the server itself: ${CLI}`), { from: 'server' }); };
const system = (path, body, opts = {}) => ask(body === undefined ? get(`/api/admin/system/${path}`, opts) : post(`/api/admin/system/${path}`, body, opts));

const npm = Object.assign(async ([what = 'list', name]) => {
  if (['install', 'i', 'add', 'update', 'up', 'uninstall', 'remove', 'rm', 'ci', 'run'].includes(what)) throw Object.assign(new Error(`Packages change what the server runs, so a web page never installs or removes them. In the server's own terminal: ${CLI} -- npm ${what}${name ? ` ${name}` : ''}`), { from: 'server' });
  owner();
  if (what === 'list' || what === 'ls') { const r = await system('packages'); return server(`Node.js ${r.node}`, table(r.packages.map((p) => [p.name, p.version || 'missing', p.dev ? 'for tests' : '']))); }
  if (what === 'newer' || what === 'outdated') { const r = await system('packages?newer=1', undefined, { timeout: 30000 }); const list = r.packages.filter((p) => p.latest && p.latest !== p.version); return server(list.length ? table([['package', 'installed', 'newest'], ...list.map((p) => [p.name, p.version || 'missing', p.latest])]) : 'Every package is the newest.'); }
  if (what === 'audit') { const r = await system('packages/audit', undefined, { timeout: 40000 }); return server(r.problems.length ? table(r.problems.map((v) => [v.name, v.severity, v.title])) : `${r.packages} packages checked, no known problems.`); }
  if (what === 'about' || what === 'view' || what === 'info') { const p = await system('packages/about', { name }); return server(table(Object.entries(p).filter(([, v]) => v).map(([k, v]) => [k, k === 'size' ? formatBytes(v) : v]))); }
  throw new Error('usage: npm [list | newer | audit | about <package>]');
}, { hints: ([what]) => (what ? [] : ['list', 'newer', 'audit', 'about']) });

const db = async () => { owner(); const { steps: list } = await system('database', {}, { timeout: 30000 }); return server(steps(list)); };

const serverCmd = async ([group]) => {
  owner();
  const { settings, problems: bad } = await system('settings');
  const groups = [...new Set(settings.map((s) => s.group))];
  const list = group ? settings.filter((s) => s.group.toLowerCase().startsWith(group.toLowerCase())) : settings.filter((s) => s.set);
  if (!list.length) throw new Error(`Groups: ${groups.join(', ').toLowerCase()}`);
  return server(table(list.map((s) => [s.name, s.secret ? (s.set ? '(set, not shown)' : '(not set)') : s.value || '(empty)'])), bad.length ? ['', ...bad.map((b) => `- ${b.name}: ${b.problem}`)] : null, '', `Groups: ${groups.join(', ').toLowerCase()}. Changing them: ${CLI} -- config set <name> <value>`);
};

const MODES = { hybrid: 'classical and post-quantum together, whichever part holds keeps the connection safe', classical: 'the exchanges used until now, no protection against quantum computers', pq: 'post-quantum only: a website without it does not open' };
const pqc = async ([site]) => {
  if (site) { const r = await ask(profiles.askSecurity(/^https:/i.test(site) ? site : `https://${site}`)); return server(`${r.host}: ${r.pq ? `offers ${r.group}, safe against quantum computers` : 'only classical key exchange'}${r.protocol ? ` (${r.protocol})` : ''}`); }
  const c = await ask(connection());
  await profiles.loadInfo();
  const mode = profiles.info?.pqc?.mode;
  return server(`This browser to AWprox: ${c.https ? keyExchange(c.tls) : 'no encryption, the page came over http'}${c.tls ? ` (says ${c.by})` : ''}`, `AWprox to websites:     ${mode ? `${mode} mode, ${MODES[mode]}` : 'not known'}`, 'pqc <website> checks one website. The mode is PQC_MODE in the server\'s settings.');
};

// ------------------------------------------------------------------ together
const status = async (_args, sh) => {
  const bad = await problems();
  const [c] = await Promise.all([connection().catch(() => null), profiles.info ? null : profiles.loadInfo()]);
  return [
    here(...(sh.boot || []).map((r) => `${{ ok: 'ok  ', warn: 'note' }[r.state] || 'FAIL'}  ${r.label}${r.detail && r.detail !== 'ok' ? `: ${r.detail}` : ''}`), `${bad.length ? 'note' : 'ok  '}  Startup settings: ${bad.length ? `${bad.length} to look at (config check)` : 'nothing wrong'}`, `ok    Goes through: ${now('proxy.through')}. Proxy: ${state()}`),
    server(c ? [address(c), `Encryption     ${c.https ? keyExchange(c.tls) : 'none: this page came over http'}`, `Signed in      ${auth.user ? auth.user.username : 'no'}`] : 'Not reachable: local features only.'),
  ];
};
status.hints = () => [];

export const SETUP = { status, config, net, proxy, tor: network('tor', 'Tor'), i2p: network('i2p', 'I2P'), npm, db, server: serverCmd, pqc };

export const SETUP_HELP = [
  'status                 how this start went, the settings and the connection',
  'config                 startup settings: list, get, set, reset, check, edit',
  'net                    network: status, ip, ping, config',
  'proxy                  status, start, stop, reconnect, test, through, clear',
  'tor   i2p              status, on, off, test',
  'pqc [website]          key exchange that holds against quantum computers',
  'npm   db   server      the server\'s packages, database and settings (owner, only looking)',
];

/** Forgets the lines typed so far. */
export const forget = (sh) => { sh.history.length = 0; local.set('os.term.history', []); return ''; };
