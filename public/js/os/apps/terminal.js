/* Terminal: a small shell for AWprox OS (files, windows, apps and the setup commands of the startup console). The shell itself is ../shell.js. */
import { createShell } from '../shell.js';
import { COMMANDS } from './terminal-cmds.js';
import { isStaffUser } from './terminal-admin.js';

export function mount(body, ctx) {
  const shell = createShell(body, { os: ctx.os, commands: COMMANDS, greeting: 'AWprox OS terminal. Type "help" for commands.', hidden: (name) => name === 'admin' && !isStaffUser() });
  return { onFocus: shell.focus, destroy() {} };
}
