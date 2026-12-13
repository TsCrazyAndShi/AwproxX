/* Account sync for Notes: the text notes in the Notes folder follow the account to every device.
 * Each note gets a stable id (`sid`) so the same note is recognised on every device. Only small text notes sync. */
import { local } from '../core/storage.js';
import { uid } from '../core/dom.js';
import { sync } from '../core/sync.js';
import { vfs } from './vfs.js';

const MAX_NOTE = 64 * 1024;
const MAX_TOTAL = 450 * 1024;
const KEEP_TOMBSTONES = 30 * 86_400_000;
const KNOWN = 'sync.notes.known'; // ids seen at the last read, to notice a deletion
const TOMB = 'sync.notes.tomb'; // id -> when it was deleted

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

const isNote = (n) => n.type === 'file' && /[.]md$/i.test(n.name) && (n.size || 0) <= MAX_NOTE;

async function read() {
  await vfs.init();
  const folder = vfs.dir('Notes');
  const out = empty();
  if (!folder) return out;
  const tomb = local.get(TOMB, {});
  const known = new Set(local.get(KNOWN, []));
  let total = 0;
  for (const n of vfs.list(folder.id).filter(isNote).sort((x, y) => (y.modified || 0) - (x.modified || 0))) {
    const sid = n.sid || (await vfs.setMeta(n.id, { sid: uid('s_') })).sid;
    const text = await vfs.readText(n.id).catch(() => null);
    if (text === null || total + text.length > MAX_TOTAL) continue;
    total += text.length;
    out.notes[sid] = { name: n.name, text, modified: n.modified || 0, pinned: Boolean(n.pinned) };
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
  const folder = vfs.dir('Notes') || (await vfs.mkdir('root', 'Notes'));
  const bySid = new Map(vfs.list(folder.id).filter((n) => n.sid).map((n) => [n.sid, n]));
  for (const [sid, note] of Object.entries(value?.notes || {})) {
    let node = bySid.get(sid);
    if (!node) {
      node = await vfs.writeFile(folder.id, note.name, note.text, 'text/markdown');
    } else {
      if ((await vfs.readText(node.id).catch(() => '')) !== note.text) await vfs.update(node.id, note.text, 'text/markdown');
      if (node.name !== note.name && !vfs.byName(folder.id, note.name)) await vfs.rename(node.id, note.name);
    }
    await vfs.setMeta(node.id, { sid, pinned: Boolean(note.pinned), modified: note.modified || Date.now() });
  }
  for (const [sid, when] of Object.entries(value?.deleted || {})) {
    const node = bySid.get(sid);
    if (node && (node.modified || 0) <= when) await vfs.remove(node.id);
  }
  local.set(TOMB, value?.deleted || {});
  local.set(KNOWN, Object.keys(value?.notes || {}));
}

export function registerNotesSync() {
  sync.register({
    key: 'notes',
    read,
    write,
    merge: mergeNotes,
    isEmpty: (v) => !Object.keys(v.notes).length && !Object.keys(v.deleted).length,
    watch: (cb) => vfs.on('change', cb),
  });
}
