/* Account sync for AI chats: your saved conversations follow your account to every device. */
import { sync } from '../core/sync.js';
import { store } from './store.js';

const MAX_BYTES = 500 * 1024; // newest chats first; older ones stay on this device only if the account copy would be too big

const fit = (chats) => {
  const out = [];
  let bytes = 0;
  for (const c of [...chats].sort((a, b) => (b.updated || 0) - (a.updated || 0))) {
    const n = JSON.stringify(c).length;
    if (bytes + n > MAX_BYTES) break;
    out.push(c);
    bytes += n;
  }
  return out;
};

/** The newer copy of each chat wins; chats only one device has are kept. */
export function mergeChats(mine, theirs) {
  const by = new Map();
  for (const c of [...(mine?.chats || []), ...(theirs?.chats || [])]) {
    if (!c?.id || !Array.isArray(c.messages)) continue;
    const cur = by.get(c.id);
    if (!cur || (c.updated || 0) > (cur.updated || 0)) by.set(c.id, c);
  }
  return { chats: fit([...by.values()]) };
}

export function registerChatSync() {
  sync.register({
    key: 'aichats',
    read: () => ({ chats: fit(store.state.chats.filter((c) => c.messages.length)) }),
    write: (v) => { store.state.chats = Array.isArray(v?.chats) ? v.chats : []; store.save(); window.dispatchEvent(new Event('awx:ai-synced')); },
    merge: mergeChats,
    isEmpty: (v) => !v.chats.length,
    watch: (cb) => window.addEventListener('awx:local', (e) => { if (e.detail?.key === 'ai.v1') cb(); }),
  });
}
