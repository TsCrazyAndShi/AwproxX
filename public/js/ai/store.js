/* Chats live only in this browser (localStorage). Nothing is stored on the server. */
import { local } from '../core/storage.js';
import { uid } from '../core/dom.js';

const KEY = 'ai.v1';
const MAX_CHATS = 40;
const DEFAULTS = { chats: [], active: '', model: '', system: '', temperature: 0.7 };

export const store = {
  state: { ...DEFAULTS, ...(local.get(KEY, {}) || {}) },
  save() {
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
  open(id) { if (this.state.chats.some((c) => c.id === id)) this.state.active = id; },
  remove(id) {
    this.state.chats = this.state.chats.filter((c) => c.id !== id);
    if (this.state.active === id) this.state.active = this.state.chats[0]?.id || '';
    this.save();
  },
  clearAll() { this.state.chats = []; this.state.active = ''; this.save(); },
};
