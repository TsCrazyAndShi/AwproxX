/* The startup console: AWprox OS's setup from a command line. It opens before the desktop (Esc or F2 while it starts, or always:
 * boot.console) or over it (Start, Power, the Terminal's "console"). Its commands are in console-cmds.js, the command line in shell.js. */
import { h } from '../core/dom.js';
import { logoEl } from '../core/brand.js';
import { auth } from '../core/auth.js';
import { profile } from './profile.js';
import { APPS } from './apps.js';
import { createShell } from './shell.js';
import { SETUP, SETUP_HELP, forget } from './console-cmds.js';
import { FS_COMMANDS } from './apps/terminal-fs.js';
import { TEXT_COMMANDS } from './apps/terminal-text.js';

/** Opens the console in `root`. Resolves with where to go: 'desktop', 'safe', 'recovery' or 'restart'. */
export function openConsole(root, os, { results = [], starting = false } = {}) {
  return new Promise((resolve) => {
    const leave = (to, words) => () => { resolve(to); return words; };
    const go = starting ? 'Start the desktop' : 'Back to the desktop';
    const ways = { boot: leave('desktop', starting ? 'starting the desktop' : 'back to the desktop'), safe: leave('safe', 'starting without startup apps and saved windows'), recovery: leave('recovery', 'opening recovery mode'), restart: leave('restart', 'restarting') };
    const commands = {
      ...FS_COMMANDS, ...TEXT_COMMANDS, ...SETUP, ...ways,
      exit: ways.boot, reboot: ways.restart,
      apps: () => APPS.map((a) => `${a.id.padEnd(11)} ${a.name}`).join('\n'),
      whoami: (_a, sh) => sh.user,
      date: () => new Date().toString(),
      clear: (_a, sh) => sh.clear(),
      history: (args, sh) => (args[0] === '-c' ? forget(sh) : sh.history.map((c, i) => `${String(i + 1).padStart(4)}  ${c}`).join('\n')),
      help: () => [
        ...SETUP_HELP,
        `boot                   ${starting ? 'go on to the desktop' : 'back to the desktop'}`,
        'safe   recovery        start without startup apps, or open the repair tools',
        'restart                start again',
        'history   clear        lines typed before (arrow up, !!), empty screen',
        'files and text         ls cd cat echo mkdir rm mv cp grep head tail sort wc calc; a | b, a > file, a && b',
        '',
        'What is marked "This browser" is changed here and only here. "Server" answers are only read: changing the server needs its own terminal, npm run cli.',
      ].join('\n'),
    };
    const quick = [['Startup', ['status', 'config', 'config edit', 'config check']], ['Network', ['net', 'net ping', 'proxy', 'proxy test', 'tor', 'i2p', 'pqc']], ...(auth.user?.role === 'owner' ? [['Server', ['server', 'npm', 'npm newer', 'npm audit', 'db']]] : []), ['Leave', ['boot', 'safe', 'recovery', 'restart']]];
    const term = h('div', { class: 'con-term' });
    root.append(h('section', { class: 'con', role: 'dialog', 'aria-label': 'Startup console', onkeydown: (e) => { if (e.key === 'Escape' && !starting && !term.querySelector('.term-input').value) { e.stopPropagation(); resolve('desktop'); } } },
      h('header', { class: 'con-head' }, logoEl(28), h('div', {}, h('h1', {}, 'Startup console'), h('div', { class: 'dim' }, profile.data.deviceName)),
        h('div', { class: 'con-legend' }, h('span', {}, h('span', { class: 'term-tag browser' }, 'This browser'), ' changed here'), h('span', {}, h('span', { class: 'term-tag server' }, 'Server'), ' only looked at')),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: () => resolve('desktop') }, go)),
      h('div', { class: 'con-main' }, term,
        h('nav', { class: 'con-side', 'aria-label': 'Commands' }, quick.map(([title, list]) => h('div', {}, h('h2', {}, title), list.map((c) => h('button', { type: 'button', onclick: () => shell.enter(c).then(shell.focus) }, c))))))));
    const shell = createShell(term, { os, commands, greeting: 'AWprox OS startup console. Type "help", or choose a command. Tab completes, arrow up brings earlier lines back.' });
    shell.sh.boot = results;
    shell.ready.then(() => shell.answer(SETUP.status([], shell.sh)));
  });
}
