'use strict';
/** Reads .env, and changes single lines of it: comments, order and everything else in it stay as they are. */
const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');

/**
 * The file's text, or nothing when there is no such file. One that is there but cannot be read is an error, never "no settings":
 * AWprox would start on its defaults, with another database, and the console would write a new file over it.
 */
function open(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch (err) {
    if (err.code === 'ENOENT') return '';
    throw Object.assign(new Error(`${file} is there but cannot be read (${err.code}). Run this as the account it belongs to${process.platform === 'win32' ? '' : ', for example: sudo -u awprox npm run ...'}`), { plain: true });
  }
}

/** The names load() took from the file: a server that starts in the place of this one reads them anew. */
const loaded = [];

/** For the programs that need the settings: puts them into process.env, where those that are set already count more, or ends with a reason. */
function load(file = path.join(process.cwd(), '.env')) {
  const before = new Set(Object.keys(process.env));
  try { dotenv.populate(process.env, read(open(file))); } catch (err) { console.error(err.message); process.exit(1); }
  loaded.push(...Object.keys(process.env).filter((k) => !before.has(k)));
}

/** Replaces the file at once, so a server that starts meanwhile never reads half of it. Owner and rights stay: AWprox may run as another account than the one changing it. */
function save(file, text) {
  const old = fs.statSync(file, { throwIfNoEntry: false });
  if (old) file = fs.realpathSync(file); // a link to a file elsewhere stays a link
  try {
    if (old) fs.writeFileSync(`${file}.bak`, open(file), { mode: 0o600 });
    fs.writeFileSync(`${file}.new`, text, { mode: 0o600 });
  } catch (err) {
    throw Object.assign(new Error(`Nothing was changed: this account may not write into ${path.dirname(file)} (${err.code}).${process.platform === 'win32' ? '' : ' Try it with sudo.'}`), { plain: true });
  }
  try {
    if (old) { fs.chownSync(`${file}.new`, old.uid, old.gid); fs.chmodSync(`${file}.new`, old.mode & 0o777); }
    fs.renameSync(`${file}.new`, file);
  } catch (err) {
    fs.rmSync(`${file}.new`, { force: true });
    if (err.code !== 'EPERM') throw err;
    fs.writeFileSync(file, text); // only root may give a file to somebody else: then its content changes in place
  }
}

const line = (name) => new RegExp(`^[ \\t]*(?:export[ \\t]+)?${name}[ \\t]*=.*$`, 'gm');

/** A value as dotenv reads it back: quoted when it has to be. */
function written(value) {
  if (/^[\w./:@%+,=~?&-]*$/.test(value)) return value;
  const quote = ["'", '`'].find((q) => !value.includes(q));
  if (!quote) throw new Error('A value with both \' and ` cannot be written into .env.');
  return quote + value + quote;
}

const read = (text) => dotenv.parse(text);

/** `text` with `name` set to `value`: in its place, or at the end. */
function set(text, name, value) {
  const now = `${name}=${written(value)}`;
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.match(line(name));
  let out;
  if (lines) {
    let last = lines.length; // when it is there twice, the last one counts
    out = text.replace(line(name), (old) => (--last ? old : now + (old.endsWith('\r') ? '\r' : '')));
  } else out = `${text}${text && !text.endsWith('\n') ? nl : ''}${now}${nl}`;
  if ((read(out)[name] ?? '') !== value) throw new Error(`${name} could not be written safely. Please edit .env by hand.`);
  return out;
}

module.exports = { open, load, read, save, set, loaded };
