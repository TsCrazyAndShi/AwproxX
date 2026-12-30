/* Chats live only in this browser (localStorage). Nothing is stored on the server. */
import { local } from '../core/storage.js';
import { uid } from '../core/dom.js';

const KEY = 'ai.v1';
const MAX_CHATS = 40;
// Two tabs that save in the same moment: the later one overwrites the list without having seen the other's change. So the list names the
// changes it holds, and a tab that misses one of its own makes it again (the listener below). Moments ago is enough, hence the limits.
const AGAIN_MS = 30_000;
const NAMED = 40;
let mine = []; // [name, when, change]
const DEFAULTS = { chats: [], active: '', model: '', system: '', temperature: 0.7 };

export const store = {
  state: { ...DEFAULTS, ...(local.get(KEY, {}) || {}) },
  /** Saves the list. `change`: what happened to it, as a function that does it, here and now, to `state.chats`. */
  save(change) {
    if (change) {
      const name = uid('s');
      mine = [...mine.filter(([, when]) => when > Date.now() - AGAIN_MS), [name, Date.now(), change]];
      this.state.has = [...(this.state.has || []), name].slice(-NAMED);
      change();
    }
    this.state.chats = this.state.chats.filter((c) => c.messages.length).sort((a, b) => b.updated - a.updated).slice(0, MAX_CHATS);
    local.set(KEY, this.state);
  },
  get chat() { return this.state.chats.find((c) => c.id === this.state.active) || null; },
  create() {
    const empty = this.state.chats.find((c) => !c.messages.length);
    const chat = empty || { id: uid('c'), title: 'New chat', messages: [], updated: Date.now() };
    if (!empty) this.state.chats.unshift(chat);
    this.state.active = chat.id;
    return chat;
  },
  /** Saves what was just said in a chat: its messages from `from` on. When another tab or the account sync has replaced the list
   * meanwhile, they go to the end of the chat as it is now. Returns whether that was so. */
  keep(chat, from) {
    const [whole, said] = [{ ...chat, messages: [...chat.messages] }, chat.messages.slice(from)];
    const same = this.state.chats.includes(chat);
    this.save(() => {
      const now = this.state.chats.find((c) => c.id === chat.id);
      if (!now) this.state.chats.push({ ...whole, messages: [...whole.messages] });
      else if (now !== chat) { now.messages.push(...said); now.updated = whole.updated; }
    });
    return !same;
  },
  rename(id, title) {
    const updated = Date.now();
    this.save(() => { const c = this.state.chats.find((x) => x.id === id); if (c) Object.assign(c, { title, updated }); });
  },
  open(id) { if (this.state.chats.some((c) => c.id === id)) this.state.active = id; },
  remove(id) {
    this.save(() => {
      this.state.chats = this.state.chats.filter((c) => c.id !== id);
      if (this.state.active === id) this.state.active = this.state.chats[0]?.id || '';
    });
  },
  clearAll() { this.save(() => { this.state.chats = []; this.state.active = ''; }); },
};

// What another tab saves is taken over here. Each tab keeps the chat it has open, its model and its options.
window.addEventListener('storage', (e) => {
  if (e.key !== `awx.${KEY}`) return;
  const { chats = [], has } = local.get(KEY) || {};
  Object.assign(store.state, { chats, has });
  mine = mine.filter(([name, when]) => has && !has.includes(name) && when > Date.now() - AGAIN_MS); // without names: an AWprox from before, or everything was erased
  if (mine.length) {
    for (const [name, , change] of mine) { change(); store.state.has.push(name); }
    store.save();
  }
  window.dispatchEvent(new Event('awx:ai-synced'));
});
