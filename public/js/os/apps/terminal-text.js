/* Terminal text tools. Each reads the file it is given, or the output of the command before it (a | b), and returns text. */
import { readFile } from './terminal-fs.js';
import { evaluate, fmt } from './calculator.js';

/** The text to work on: the first file named, or what came down the pipe. */
async function input(files, sh, usage) {
  if (files.length) return readFile(files[0], sh.cwd);
  if (sh.stdin == null) throw new Error(`usage: ${usage}`);
  return sh.stdin;
}
const lines = (text) => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));
/** Splits flags such as -i, -rv from the other words. */
const flagsOf = (args, allowed) => {
  const re = new RegExp(`^-[${allowed}]+$`);
  return { flags: args.filter((a) => re.test(a)).join(''), rest: args.filter((a) => !re.test(a)) };
};
/** -n N (10 by default) and the words left. */
const countOf = (args) => {
  const i = args.indexOf('-n');
  if (i < 0) return { n: 10, rest: args };
  const n = Number(args[i + 1]);
  if (!Number.isInteger(n) || n < 0) throw new Error('-n needs a whole number');
  return { n, rest: [...args.slice(0, i), ...args.slice(i + 2)] };
};

export const TEXT_COMMANDS = {
  async grep(args, sh) {
    const { flags, rest: [pattern, ...files] } = flagsOf(args, 'ivc');
    if (pattern === undefined) throw new Error('usage: grep [-i] [-v] [-c] pattern [file]');
    let re;
    try { re = new RegExp(pattern, flags.includes('i') ? 'i' : ''); } catch { throw new Error(`grep: bad pattern "${pattern}"`); }
    const hits = lines(await input(files, sh, 'grep pattern [file]')).filter((l) => re.test(l) !== flags.includes('v'));
    return flags.includes('c') ? String(hits.length) : hits.join('\n');
  },
  async head(args, sh) { const { n, rest } = countOf(args); return lines(await input(rest, sh, 'head [-n N] [file]')).slice(0, n).join('\n'); },
  async tail(args, sh) { const { n, rest } = countOf(args); return n ? lines(await input(rest, sh, 'tail [-n N] [file]')).slice(-n).join('\n') : ''; },
  async wc(args, sh) {
    const { flags, rest } = flagsOf(args, 'l');
    const text = await input(rest, sh, 'wc [-l] [file]');
    return flags ? String(lines(text).length) : `${lines(text).length} lines, ${text.split(/\s+/).filter(Boolean).length} words, ${text.length} characters`;
  },
  async sort(args, sh) {
    const { flags, rest } = flagsOf(args, 'rn');
    const num = (s) => parseFloat(s) || 0;
    const out = lines(await input(rest, sh, 'sort [-r] [-n] [file]')).sort(flags.includes('n') ? (a, b) => num(a) - num(b) : (a, b) => a.localeCompare(b));
    return (flags.includes('r') ? out.reverse() : out).join('\n');
  },
  async uniq(args, sh) { return lines(await input(args, sh, 'uniq [file]')).filter((l, i, all) => i === 0 || l !== all[i - 1]).join('\n'); },
  calc(args) {
    if (!args.length) throw new Error('usage: calc 2 * (3 + 4)   (+ - * / ^ % ! sqrt sin cos tan log ln pi e)');
    return fmt(evaluate(args.join(' '), false));
  },
};
