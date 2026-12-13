/* Owner-only Server view: runtime, feature switches, people and content counts. Read-only; settings live in .env. */
import { h, formatDuration, formatBytes } from '../core/dom.js';

const stat = (label, value, sub) => h('div', { class: 'card adm-stat' }, h('span', { class: 'dim' }, label), h('strong', {}, String(value ?? '-')), sub ? h('span', { class: 'dim' }, sub) : null);
const section = (title, ...body) => h('section', { class: 'adm-section' }, h('h2', {}, title), ...body);
const row = (label, on, detail, warn) => h('div', { class: 'adm-flag' }, h('span', { class: `dot ${on ? 'ok' : warn ? 'warn' : 'err'}` }), h('div', {}, h('strong', {}, label), h('div', { class: 'dim' }, detail)));

export const serverViews = {
  async server(call) {
    const s = await call('/server');
    const f = s.features;
    return h('div', {},
      section('Runtime', h('div', { class: 'adm-grid' }, stat('Uptime', formatDuration(s.runtime.uptimeSeconds)), stat('Memory', formatBytes(s.runtime.memoryMb * 1048576)), stat('Node', s.runtime.node, s.runtime.platform), stat('Database', s.runtime.db), stat('Mode', s.runtime.production ? 'Production' : 'Development'))),
      section('Features', h('div', { class: 'card stack-sm' },
        row('Sign-ups', f.signups, f.signups ? 'Anyone can create an account.' : 'Turned off: only existing accounts can sign in.', true),
        row('Guest sessions', f.guests, f.guests ? 'People can try the site without an account.' : 'Turned off.', true),
        row('Proxy', f.proxy, f.proxy ? 'Scramjet, Ultraviolet, Rammerhead, Wisp and Bare are served.' : 'Turned off.'),
        row('Visitor addresses', s.addresses.ok, s.addresses.ok ? 'Each visitor counts as themselves for sign-in, AI and connection limits.' : `Visits come through a proxy that TRUST_PROXY does not match, so everyone shares one address and one set of limits. Set ${s.addresses.fix} in .env and restart.`, true),
        row('HTTPS', f.https, f.https ? 'The public address uses HTTPS.' : 'Not detected. Service workers and the proxy need HTTPS (or localhost).', true),
        row('Email', f.email, f.email ? 'Password reset emails are sent.' : 'Not configured. Reset links are written to the server log.', true),
        row('Call relay (TURN)', f.turn, f.turn ? 'Messenger calls can use a relay.' : 'Not configured. Calls may fail on strict networks.', true),
        row('AI', f.ai, f.ai ? `OpenRouter key set${s.ai.freeModels === null ? '' : `, ${s.ai.freeModels} free models right now`}. ${s.ai.requestsPerMinute} requests a minute per person.` : 'No OpenRouter key. The AI page says it is not set up.', true),
        row('Server admin key', f.adminKey, f.adminKey ? 'The x-admin-key header works (owner level).' : 'Not set. Only staff accounts can use /admin.', true))),
      section('People', h('div', { class: 'adm-grid' }, stat('Accounts', s.counts.accounts, `${s.counts.guests} guest sessions`), stat('Owners', s.counts.owners), stat('Co-owners', s.counts.coowners), stat('Admins', s.counts.admins), stat('Suspended', s.counts.suspended))),
      section('Content', h('div', { class: 'adm-grid' }, stat('Conversations', s.counts.conversations), stat('Updates posted', s.counts.updates), stat('Open reports', s.counts.openReports))),
      h('p', { class: 'dim' }, 'This view is read-only. Change settings in the .env file and restart the server. Secrets and keys are never shown here.'));
  },
};
