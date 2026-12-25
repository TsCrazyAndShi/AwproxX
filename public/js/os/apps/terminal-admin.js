/* Terminal: the `admin` command for staff. Every action goes through the same API as the Admin Panel,
 * and the server checks your role on each request, so typing a command you are not allowed to run just fails. */
import { auth } from '../../core/auth.js';
import { api } from '../../core/api.js';

const RANK = { user: 0, admin: 1, coowner: 2, owner: 3 };
const KINDS = ['feature', 'improvement', 'fix', 'security', 'notice'];
export const isStaffUser = () => (RANK[auth.user?.role] || 0) >= RANK.admin;

const call = (path, opts) => api(`/api/admin${path}`, opts);
const pad = (v, n) => String(v ?? '').padEnd(n);
const day = (ms) => new Date(ms).toISOString().slice(0, 10);
const LABEL = { user: 'member', admin: 'admin', coowner: 'co-owner', owner: 'owner' };

async function person(name) {
  if (!name) throw new Error('give a username');
  const { users } = await call(`/users?q=${encodeURIComponent(name.replace(/^@/, ''))}`);
  const hit = users.find((u) => u.username.toLowerCase() === name.replace(/^@/, '').toLowerCase());
  if (!hit) throw new Error(`no account named ${name}`);
  return hit;
}

const peopleTable = (users) => (users.length ? users.map((u) => `${pad(u.username, 24)} ${pad(LABEL[u.role] || u.role, 9)} ${u.bannedUntil > Date.now() ? 'suspended' : 'active'}${u.isGuest ? '  (guest)' : ''}`).join('\n') : 'no accounts found');

const HELP = [
  'admin <command>        (staff only; the server checks your role every time)',
  '  whoami               your role and what it allows',
  '  overview             accounts, guests and open reports',
  '  users [text]         find accounts',
  '  staff                list admins, co-owners and owners',
  '  ban <user> [hours] [reason]    suspend (default 24 hours)',
  '  unban <user>',
  '  role <user> <user|admin|coowner>    co-owners and owners only',
  '  updates              list update-log posts',
  '  post <type> "Title" "Details"       types: ' + KINDS.join(', '),
  '  unpost <id>          delete a post you may edit',
  '  online               how many people are here right now',
  '  effects              list every admin abuse effect',
  '  abuse <effect> [seconds] [@user] [text]    run one (e.g. admin abuse disto 20)',
  '  stop                 stop every effect you are allowed to stop',
  '  say "text"           announce to every open page',
  '  msg "text"           post a home screen message',
  '  kick <user>          sign someone out everywhere',
  '  warn <user> "text"   send a warning they must read',
  '  mute <user> [min]    mute in Messenger (default 60)',
  '  unmute <user>',
  '  audit [n]            recent staff actions',
  '  site [switch on|off] see or flip site switches (owner only)',
  '  server               server details (owner only)',
  '  panel                open the staff panel app',
].join('\n');

const ACTIONS = {
  async whoami() {
    const { you } = await call('/overview');
    return `${auth.user?.username || 'server key'}: ${LABEL[you.role]}${you.canManageRoles ? `, can give: ${you.grantable.join(', ')}` : ', cannot change roles'}`;
  },
  async overview() { const o = await call('/overview'); return `accounts ${o.users}   guests ${o.guests}   open reports ${o.openReports}`; },
  async users(args) { return peopleTable((await call(`/users${args[0] ? `?q=${encodeURIComponent(args[0])}` : ''}`)).users); },
  async staff() { return peopleTable((await call('/users?staff=1')).users); },
  async ban(args) {
    const u = await person(args[0]);
    const hours = args[1] && /^[0-9]+$/.test(args[1]) ? Number(args[1]) : 24;
    await call(`/users/${u.id}/ban`, { method: 'POST', body: { hours, reason: args.slice(args[1] && /^[0-9]+$/.test(args[1]) ? 2 : 1).join(' ') || 'Suspended by staff' } });
    return `${u.username} suspended for ${hours} hour${hours === 1 ? '' : 's'}`;
  },
  async unban(args) { const u = await person(args[0]); await call(`/users/${u.id}/ban`, { method: 'DELETE' }); return `${u.username} is active again`; },
  async role(args) {
    if (!args[1]) throw new Error('usage: admin role <user> <user|admin|coowner>');
    const u = await person(args[0]);
    await call(`/users/${u.id}/role`, { method: 'PUT', body: { role: args[1].toLowerCase() } });
    return `${u.username} is now ${LABEL[args[1].toLowerCase()] || args[1]}`;
  },
  async updates() {
    const { updates } = await call('/updates');
    return updates.length ? updates.map((u) => `${u.id}  ${day(u.createdAt)}  ${pad(u.kind, 11)} ${u.title}${u.pinned ? ' [pinned]' : ''}${u.canEdit ? '' : '  (not yours)'}`).join('\n') : 'no updates yet';
  },
  async post(args) {
    const [kind, title, ...rest] = args;
    if (!KINDS.includes(kind) || !title || !rest.length) throw new Error(`usage: admin post <${KINDS.join('|')}> "Title" "Details"`);
    const { update } = await call('/updates', { method: 'POST', body: { kind, title, body: rest.join(' ') } });
    return `posted: ${update.title} (${update.id})`;
  },
  async unpost(args) {
    if (!args[0]) throw new Error('usage: admin unpost <id>   (ids come from "admin updates")');
    const { updates } = await call('/updates');
    const hits = updates.filter((u) => u.id.startsWith(args[0]));
    if (hits.length !== 1) throw new Error(hits.length ? 'that id matches more than one post; type more of it' : 'no post with that id');
    await call(`/updates/${hits[0].id}`, { method: 'DELETE' });
    return `deleted: ${hits[0].title}`;
  },
  async online() { const { online: o } = await call('/overview'); return `${o.total} online: ${o.accounts} signed in, ${o.visitors} visitors, ${o.tabs} open tabs`; },
  async effects() {
    const { catalog, limits } = await call('/effects');
    return `${catalog.map((f) => `${pad(f.id, 12)} ${pad(f.group, 10)} ${f.blurb}${f.note ? ` (${f.note})` : ''}`).join('\n')}\nyour limit: ${limits.maxSeconds}s, ${limits.maxActive} at a time`;
  },
  async abuse(args) {
    const [type, ...rest] = args;
    if (!type) throw new Error('usage: admin abuse <effect> [seconds] [@user] [text]   (see "admin effects")');
    const body = { type: type.toLowerCase() };
    const words = [];
    for (const a of rest) { if (!body.seconds && /^[0-9]+$/.test(a)) body.seconds = Number(a); else if (!body.target && a.startsWith('@')) body.target = a; else words.push(a); }
    if (words.length) body.text = words.join(' ');
    const { effect } = await call('/effects', { method: 'POST', body });
    return `${effect.label} is live for ${Math.round(effect.remainingMs / 1000)}s on ${body.target || 'everyone'}`;
  },
  async stop() { const r = await call('/effects', { method: 'DELETE' }); return r.stopped ? `stopped ${r.stopped}` : 'nothing you can stop is running'; },
  async say(args) { if (!args.length) throw new Error('usage: admin say "text"'); await call('/announce', { method: 'POST', body: { text: args.join(' ') } }); return 'announced to everyone'; },
  async msg(args) { if (!args.length) throw new Error('usage: admin msg "text"'); await call('/messages', { method: 'POST', body: { text: args.join(' ') } }); return 'posted to the home screen'; },
  async kick(args) { const u = await person(args[0]); await call(`/users/${u.id}/kick`, { method: 'POST', body: {} }); return `${u.username} signed out everywhere`; },
  async warn(args) {
    if (args.length < 2) throw new Error('usage: admin warn <user> "text"');
    const u = await person(args[0]);
    const r = await call(`/users/${u.id}/warn`, { method: 'POST', body: { text: args.slice(1).join(' ') } });
    return r.delivered ? `${u.username} was warned` : `saved: ${u.username} will see it when they come back`;
  },
  async mute(args) { const u = await person(args[0]); const minutes = /^[0-9]+$/.test(args[1] || '') ? Number(args[1]) : 60; await call(`/users/${u.id}/mute`, { method: 'POST', body: { minutes } }); return `${u.username} muted for ${minutes} min`; },
  async unmute(args) { const u = await person(args[0]); await call(`/users/${u.id}/mute`, { method: 'DELETE' }); return `${u.username} can talk again`; },
  async audit(args) {
    const n = /^[0-9]+$/.test(args[0] || '') ? Math.min(Number(args[0]), 100) : 15;
    const { entries } = await call(`/audit?limit=${n}`);
    return entries.length ? entries.map((e) => `${new Date(e.createdAt).toLocaleTimeString()}  ${pad(e.actorName + (e.viaKey ? ' (API key)' : ''), 16)} ${pad(e.action, 16)} ${e.target} ${e.detail}`.trimEnd()).join('\n') : 'nothing logged yet';
  },
  async site(args) {
    if (args.length >= 2) { if (!['on', 'off'].includes(args[1])) throw new Error('usage: admin site <switch> on|off'); await call('/site', { method: 'PUT', body: { [args[0]]: args[1] === 'on' } }); }
    const { site } = await call('/site');
    return Object.entries(site).filter(([k]) => k !== 'maintenanceText').map(([k, v]) => `${pad(k, 12)} ${v ? 'on' : 'off'}`).join('\n');
  },
  async server() {
    const s = await call('/server');
    const f = Object.entries(s.features).map(([k, v]) => `${k}:${v ? 'on' : 'off'}`).join('  ');
    const shared = s.addresses?.ok === false ? `\nvisitors share one address: set ${s.addresses.fix} in .env and restart` : '';
    return `node ${s.runtime.node}  ${s.runtime.db}  up ${Math.round(s.runtime.uptimeSeconds / 60)} min  ${s.runtime.memoryMb} MB\n${f}\naccounts ${s.counts.accounts}  guests ${s.counts.guests}  owners ${s.counts.owners}  co-owners ${s.counts.coowners}  admins ${s.counts.admins}${shared}`;
  },
};

export async function adminCommand(args, sh) {
  if (!isStaffUser()) throw new Error('admin: command not found. Type "help".'); // looks the same as any unknown command
  const [sub, ...rest] = args;
  if (!sub || sub === 'help') return HELP;
  if (sub === 'panel') { sh.os.desktop.launch('staff'); return 'opening the staff panel'; }
  if (!ACTIONS[sub]) throw new Error(`admin: unknown command "${sub}". Type "admin" for help.`);
  return ACTIONS[sub](rest);
}
