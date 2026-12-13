/* Terminal system commands, merged with the file commands. */
import { vfs } from '../vfs.js';
import { APPS, APP_BY_ID } from '../apps.js';
import { prefs } from '../../core/prefs.js';
import { ACCENTS } from '../../core/settings-schema.js';
import { formatBytes } from '../../core/dom.js';
import { FS_COMMANDS, resolve, need } from './terminal-fs.js';
import { adminCommand, isStaffUser } from './terminal-admin.js';

export const COMMANDS = {
  ...FS_COMMANDS,
  help: () => 'help ls cd pwd cat echo mkdir touch rm mv cp clear date whoami uname uptime neofetch apps open browse ps kill theme history\nTry: ls   open notes   browse example.com   echo hello > Desktop/hi.txt' + (isStaffUser() ? '\nstaff: admin   (type "admin" for its commands)' : ''),
  admin: adminCommand,
  whoami: (_a, sh) => sh.user,
  date: () => new Date().toString(),
  uname: () => 'AWprox OS 1.0 (web)',
  uptime: () => `up ${Math.max(1, Math.round(performance.now() / 60000))} min`,
  clear: (_a, sh) => sh.clear(),
  history: (_a, sh) => sh.history.map((c, i) => `${i + 1}  ${c}`).join('\n'),
  apps: () => APPS.map((a) => `${a.id.padEnd(11)} ${a.name}`).join('\n'),
  ps: (_a, sh) => sh.os.desktop.wm.list.map((w) => `${w.id.slice(-6)}  ${w.appId.padEnd(10)} ${w.title}${w.state.minimized ? '  (minimized)' : ''}`).join('\n') || 'no windows open',
  kill(args, sh) {
    const key = args[0]; if (!key) throw new Error('usage: kill <window id | app id>');
    const hits = sh.os.desktop.wm.list.filter((w) => w.id.endsWith(key) || w.appId === key);
    if (!hits.length) throw new Error(`${key}: no such window`);
    hits.forEach((w) => sh.os.desktop.wm.close(w.id));
    return `closed ${hits.length} window${hits.length === 1 ? '' : 's'}`;
  },
  async open(args, sh) {
    const key = (args[0] || '').toLowerCase(); if (!key) throw new Error('usage: open <app or file>');
    const app = APP_BY_ID.get(key) || APPS.find((a) => a.name.toLowerCase() === key);
    if (app) { sh.os.desktop.launch(app.id); return `opening ${app.name}`; }
    const n = need(resolve(args[0], sh.cwd), args[0]); await sh.os.openFile(n); return `opening ${n.name}`;
  },
  browse(args, sh) {
    const t = args[0]; if (!t) throw new Error('usage: browse <address>');
    sh.os.desktop.launch('browser', { url: /^[a-z]+:\/\//i.test(t) ? t : `https://${t}` });
    return `opening ${t} in Browser`;
  },
  theme(args) {
    const hit = ACCENTS.find((a) => a.id === (args[0] || '').toLowerCase());
    if (!hit) return `usage: theme <${ACCENTS.map((a) => a.id).join('|')}>`;
    prefs.set('appearance.accent', hit.id);
    return `accent set to ${hit.label}`;
  },
  neofetch: (_a, sh) => [`  ${sh.user}@${sh.device}`, '  ----------------', '  OS       AWprox OS (web)', `  Windows  ${sh.os.desktop.wm.list.length} open`, `  Files    ${vfs.stats().files} (${formatBytes(vfs.stats().bytes)})`, `  Theme    ${prefs.get('appearance.accent')} / ${prefs.get('appearance.theme')}`].join('\n'),
};
