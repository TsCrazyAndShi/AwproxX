/* Terminal file commands over the AWprox OS virtual file system. Each gets (args, sh) and returns text. */
import { vfs, ROOT } from '../vfs.js';
import { formatBytes } from '../../core/dom.js';

/** Resolves "/a/b", "..", "docs/x.txt" against the current folder. Returns the node, or null. */
export function resolve(path, cwd) {
  let cur = path.startsWith('/') ? vfs.get(ROOT) : vfs.get(cwd);
  for (const part of path.split('/').filter(Boolean)) {
    if (part === '.') continue;
    if (part === '..') { cur = cur.parent ? vfs.get(cur.parent) : cur; continue; }
    if (cur.type !== 'dir') return null;
    cur = vfs.byName(cur.id, part);
    if (!cur) return null;
  }
  return cur;
}

export const pathOf = (id) => `/${vfs.path(id).slice(1).map((n) => n.name).join('/')}`;
export const need = (node, path) => { if (!node) throw new Error(`${path}: no such file or directory`); return node; };
const splitParent = (path, cwd) => { const i = path.lastIndexOf('/'); return { dir: i < 0 ? vfs.get(cwd) : resolve(path.slice(0, i) || '/', cwd), name: path.slice(i + 1) }; };

/** Reads a file's text (without its last line break). */
export async function readFile(path, cwd) {
  const n = need(resolve(path, cwd), path);
  if (n.type === 'dir') throw new Error(`${path}: is a directory`);
  return (await vfs.readText(n.id)).replace(/\n$/, '');
}

/** Writes a command's output to a file, as the shell's > (replace) and >> (add to the end) do. */
export async function writeTo(path, text, append, sh) {
  const { dir, name } = splitParent(path, sh.cwd);
  const d = need(dir, path);
  const ex = name && vfs.byName(d.id, name);
  if (!name || ex?.type === 'dir') throw new Error(`${path}: is a directory`);
  const line = text ? `${text}\n` : '';
  if (ex && append) await vfs.update(ex.id, `${await vfs.readText(ex.id)}${line}`);
  else if (ex) await vfs.update(ex.id, line);
  else await vfs.writeFile(d.id, name, line);
}

/** Matches a file name: "*.txt" style when it has a *, else any name containing the text (case does not matter). */
function nameTest(pattern) {
  if (!pattern.includes('*')) return (name) => name.toLowerCase().includes(pattern.toLowerCase());
  const re = new RegExp(`^${pattern.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i');
  return (name) => re.test(name);
}

export const FS_COMMANDS = {
  pwd: (_a, sh) => pathOf(sh.cwd),
  ls(args, sh) {
    const long = args.includes('-l'); const target = args.find((a) => !a.startsWith('-'));
    const node = target ? need(resolve(target, sh.cwd), target) : vfs.get(sh.cwd);
    if (node.type !== 'dir') return node.name;
    const rows = vfs.list(node.id).map((n) => (long ? `${n.type === 'dir' ? 'd' : '-'}  ${String(n.type === 'dir' ? `${vfs.list(n.id).length} items` : formatBytes(n.size || 0)).padStart(10)}  ${n.name}${n.type === 'dir' ? '/' : ''}` : `${n.name}${n.type === 'dir' ? '/' : ''}`));
    return rows.join(long || sh.piped ? '\n' : '   '); // one per line into a pipe or a file, as in other shells
  },
  cd(args, sh) { const n = need(resolve(args[0] || '/', sh.cwd), args[0]); if (n.type !== 'dir') throw new Error(`${args[0]}: not a directory`); sh.cwd = n.id; return ''; },
  async cat(args, sh) {
    if (!args.length) { if (sh.stdin == null) throw new Error('usage: cat file...'); return sh.stdin; }
    const parts = [];
    for (const p of args) parts.push(await readFile(p, sh.cwd));
    return parts.join('\n');
  },
  find(args, sh) {
    const i = args.indexOf('-name');
    const rest = i >= 0 ? [...args.slice(0, i), ...args.slice(i + 2)] : args;
    if (i >= 0 && !args[i + 1]) throw new Error('usage: find [folder] [-name pattern]');
    const start = need(resolve(rest[0] || '.', sh.cwd), rest[0]);
    const match = i >= 0 ? nameTest(args[i + 1]) : () => true;
    const out = [];
    const walk = (n) => { if (match(n.name)) out.push(pathOf(n.id)); if (n.type === 'dir') vfs.list(n.id).forEach(walk); };
    walk(start);
    return out.join('\n');
  },
  tree(args, sh) {
    const start = need(resolve(args[0] || '.', sh.cwd), args[0]);
    const out = [pathOf(start.id)];
    const walk = (id, pad) => vfs.list(id).forEach((n, k, all) => {
      const last = k === all.length - 1;
      out.push(`${pad}${last ? '└── ' : '├── '}${n.name}${n.type === 'dir' ? '/' : ''}`);
      if (n.type === 'dir') walk(n.id, `${pad}${last ? '    ' : '│   '}`);
    });
    if (start.type === 'dir') walk(start.id, '');
    return out.join('\n');
  },
  async mkdir(args, sh) { if (!args[0]) throw new Error('usage: mkdir name'); const { dir, name } = splitParent(args[0], sh.cwd); await vfs.mkdir(need(dir, args[0]).id, name); return ''; },
  async touch(args, sh) { if (!args[0]) throw new Error('usage: touch name'); const { dir, name } = splitParent(args[0], sh.cwd); const d = need(dir, args[0]); if (!vfs.byName(d.id, name)) await vfs.writeFile(d.id, name, ''); return ''; },
  async rm(args, sh) {
    const rec = args.includes('-r'); const path = args.find((a) => !a.startsWith('-'));
    if (!path) throw new Error('usage: rm [-r] path');
    const n = need(resolve(path, sh.cwd), path);
    if (n.id === ROOT || n.system) throw new Error(`${path}: protected`);
    if (n.type === 'dir' && vfs.list(n.id).length && !rec) throw new Error(`${path}: folder is not empty (use rm -r)`);
    await vfs.remove(n.id); return '';
  },
  async mv(args, sh) {
    const [from, to] = args; if (!from || !to) throw new Error('usage: mv source destination');
    const n = need(resolve(from, sh.cwd), from); if (n.system) throw new Error(`${from}: protected`);
    const dest = resolve(to, sh.cwd);
    if (dest?.type === 'dir') await vfs.move(n.id, dest.id); else await vfs.rename(n.id, to.split('/').pop());
    return '';
  },
  async cp(args, sh) {
    const [from, to] = args; if (!from || !to) throw new Error('usage: cp file destination');
    const n = need(resolve(from, sh.cwd), from); if (n.type !== 'file') throw new Error('only files can be copied');
    const dest = resolve(to, sh.cwd); const parent = dest?.type === 'dir' ? dest : splitParent(to, sh.cwd).dir;
    await vfs.writeFile(need(parent, to).id, dest?.type === 'dir' ? n.name : to.split('/').pop(), await vfs.readBlob(n.id)); return '';
  },
  echo: (args) => args.join(' '), // "> file" is the shell's, for every command (terminal.js)
};
