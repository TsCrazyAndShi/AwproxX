/* The clipboard for files: copied or cut in Files or on the desktop, pasted in either. */
import { vfs } from './vfs.js';

let held = { ids: [], cut: false };

/** Copies a file, or a folder with everything in it. */
async function copyInto(id, parent) {
  const node = vfs.get(id);
  if (!node) return;
  if (node.type !== 'dir') { await vfs.writeFile(parent, node.name, await vfs.readBlob(id), node.mime); return; }
  if (vfs.isInside(parent, id)) throw new Error('A folder cannot be copied into itself.');
  const inside = vfs.list(id);
  const made = await vfs.mkdir(parent, node.name);
  for (const child of inside) await copyInto(child.id, made.id);
}

export const clip = {
  /** Whether there is still something to paste. */
  get full() { return held.ids.some((id) => vfs.get(id)); },
  isCut: (id) => held.cut && held.ids.includes(id),
  copy(ids) { held = { ids: [...ids], cut: false }; vfs.emit('change', {}); },
  cut(ids) { held = { ids: [...ids].filter((id) => !vfs.get(id)?.system), cut: true }; vfs.emit('change', {}); },
  /** Pastes into a folder. Returns how many there were. */
  async paste(folder) {
    const { ids, cut } = held;
    const here = ids.filter((id) => vfs.get(id));
    for (const id of here) {
      if (!cut) await copyInto(id, folder);
      else if (vfs.get(id).parent !== folder) await vfs.move(id, folder);
    }
    if (cut) { held = { ids: [], cut: false }; vfs.emit('change', {}); } // nothing to paste any more
    return here.length;
  },
};
