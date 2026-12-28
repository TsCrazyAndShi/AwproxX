/* Account sync for notes and other text files: they follow the account to every device, into the same folders.
 * Each file is recognised everywhere by the id it was made with (`sid` where it arrived under another one). Text files
 * up to 64 KB sync, about 450 KB in all, newest first. A bigger one is listed without its text: other devices keep
 * their own copy and never send that older copy back over it. Pictures and other files stay on their device. */
import { local } from '../core/storage.js';
import { sync } from '../core/sync.js';
import { vfs, ROOT } from './vfs.js';

const MAX_FILE = 64 * 1024;
const MAX_TOTAL = 450 * 1024;
const KEEP_TOMBSTONES = 30 * 86_400_000;
const KNOWN = 'sync.notes.known'; // ids of the files here at the last read or write, to notice a deletion
const TOMB = 'sync.notes.tomb'; // id -> when it was deleted
const HOME = 'sync.notes.home'; // when the file system was made that those files were in

const empty = () => ({ notes: {}, deleted: {} });

/** Combines two copies: for each note the latest edit or deletion wins; nothing else is lost. */
export function mergeNotes(mine, theirs) {
  const a = mine || empty();
  const b = theirs || empty();
  const out = empty();
  const ids = new Set([...Object.keys(a.notes), ...Object.keys(b.notes), ...Object.keys(a.deleted), ...Object.keys(b.deleted)]);
  for (const id of ids) {
    const n1 = a.notes[id]; const n2 = b.notes[id];
    const note = n1 && n2 ? ((n2.modified || 0) > (n1.modified || 0) ? n2 : n1) : n1 || n2;
    const gone = Math.max(a.deleted[id] || 0, b.deleted[id] || 0);
    if (note && (!gone || (note.modified || 0) > gone)) out.notes[id] = note;
    else if (gone && Date.now() - gone < KEEP_TOMBSTONES) out.deleted[id] = gone;
  }
  return out;
}

const idOf = (n) => n.sid || n.id;
const isText = (n) => /^text\//.test(n.mime || '') || /[.](md|txt)$/i.test(n.name);
/** Every text file, in every folder. */
const textFiles = (dir = ROOT) => vfs.list(dir).flatMap((n) => (n.type === 'dir' ? textFiles(n.id) : isText(n) ? [n] : []));
const folderOf = (n) => vfs.path(n.parent).slice(1).map((d) => d.name).join('/'); // '' = the top folder

/** The folder at a path such as 'Documents/School', made if missing. */
async function folderAt(path) {
  let id = ROOT;
  for (const name of String(path).split('/').filter(Boolean)) {
    const d = vfs.byName(id, name);
    id = d?.type === 'dir' ? d.id : (await vfs.mkdir(id, name)).id;
  }
  return id;
}

async function read() {
  let known = local.get(KNOWN, []); // before the files: what another tab adds to both in between must not look deleted
  await vfs.refresh();
  const out = empty();
  const home = vfs.get(ROOT).created;
  if (local.get(HOME) !== home) { // new, or only in memory: the browser had no room to open or to keep the old one, and nobody deleted what was in it
    local.remove(KNOWN);
    known = [];
    sync.mark('notes', { at: 1, hash: '' }); // so the account's copy is merged into it, not replaced by it
    local.set(HOME, home);
  }
  const tomb = local.get(TOMB, {});
  let total = 0;
  for (const n of textFiles().sort((x, y) => (y.modified || 0) - (x.modified || 0))) {
    const sid = idOf(n);
    const note = { name: n.name, path: folderOf(n), mime: n.mime, modified: n.modified || 0, pinned: Boolean(n.pinned) };
    if (n.syncNewer) note.modified = Math.max(note.modified, n.syncNewer); // the account has a newer copy too big to take here: never send this older text
    else if ((n.size || 0) <= MAX_FILE && total + (n.size || 0) <= MAX_TOTAL) {
      const text = await vfs.readText(n.id).catch(() => null);
      if (text !== null) { note.text = text; total += n.size || 0; }
    }
    out.notes[sid] = note; // without text when too big: listed, so no device takes it for deleted
    delete tomb[sid];
  }
  for (const sid of known) if (!out.notes[sid] && !tomb[sid]) tomb[sid] = Date.now(); // it was here before and now is gone
  for (const [sid, ts] of Object.entries(tomb)) if (Date.now() - ts < KEEP_TOMBSTONES) out.deleted[sid] = ts; else delete tomb[sid];
  local.set(TOMB, tomb);
  local.set(KNOWN, Object.keys(out.notes));
  return out;
}

async function write(value) {
  await vfs.init();
  const here = new Map(textFiles().map((n) => [idOf(n), n]));
  for (const [sid, when] of Object.entries(value?.deleted || {})) { // first: that makes room
    const node = here.get(sid);
    if (node && (node.modified || 0) <= when) await vfs.remove(node.id);
  }
  local.set(TOMB, value?.deleted || {});
  for (const [sid, note] of Object.entries(value?.notes || {})) { // one that is refused ends this with the reason, and the account keeps it
    const hasText = typeof note.text === 'string';
    const node = here.get(sid);
    if (!node && !hasText) continue; // too big to sync, and never on this device
    const folder = await folderAt(note.path ?? 'Notes'); // copies saved before folders synced hold only notes
    const meta = { sid, pinned: Boolean(note.pinned), modified: hasText ? note.modified || Date.now() : node.modified, syncNewer: hasText ? 0 : note.modified || Date.now() };
    if (!node) {
      await vfs.writeFile(folder, note.name, note.text, note.mime || 'text/markdown', { id: sid, ...meta }); // under the same id here too: two tabs that take it in at once save one file
    } else {
      if (node.parent !== folder) await vfs.move(node.id, folder);
      if (hasText && (await vfs.readText(node.id).catch(() => '')) !== note.text) await vfs.update(node.id, note.text);
      if (vfs.get(node.id).name !== note.name && !vfs.byName(folder, note.name)) await vfs.rename(node.id, note.name);
      await vfs.setMeta(node.id, meta);
    }
  }
  local.set(KNOWN, textFiles().map(idOf)); // only what is really here: a file this device never had is not "deleted"
}

export function registerNotesSync() {
  sync.register({
    key: 'notes',
    read,
    write,
    merge: mergeNotes,
    isEmpty: (v) => !Object.keys(v.notes).length && !Object.keys(v.deleted).length,
    watch: (cb) => vfs.on('change', (e) => { if (!e.elsewhere) cb(); }), // the tab that changed it sends it
  });
}
