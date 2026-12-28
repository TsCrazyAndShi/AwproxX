/* /ai entry point: AI chat with free OpenRouter models, relayed by the AWprox server. */
import { initTheme } from '../core/theme.js';
import { enableTooltips, confirmDialog, promptDialog, toast } from '../core/ui.js';
import { h, downloadBlob } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { auth } from '../core/auth.js';
import { logoEl } from '../core/brand.js';
import { store } from './store.js';
import { fetchStatus, fetchModels, streamChat } from './stream.js';
import { messageEl, emptyState } from './view.js';
import { modelPicker } from './picker.js';
import { registerChatSync } from './sync.js';
import { loadingGate, disabledGate, errorGate, signInGate } from './gate.js';
import { viewUrl } from '../core/views.js';

if (viewUrl().searchParams.has('embed')) document.documentElement.classList.add('embed');
initTheme();
enableTooltips();
const root = document.getElementById('app');
const MAX_CONTEXT_CHARS = 20000;
let models = [];
let abort = null;
let screen = null; // the shared screen while screen sharing is on
const shotMark = () => h('div', { class: 'ai-shot dim' }, icon('monitor'), 'Sent with a picture of your screen');

/** One picture of the shared screen, at most 1280 px wide, as a JPEG data URL. */
async function snapshot() {
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.srcObject = screen;
  await v.play();
  const scale = Math.min(1, 1280 / v.videoWidth);
  const c = document.createElement('canvas');
  c.width = Math.round(v.videoWidth * scale);
  c.height = Math.round(v.videoHeight * scale);
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  v.srcObject = null;
  return c.toDataURL('image/jpeg', 0.7);
}

function build() {
  const st = store.state;
  const list = h('nav', { class: 'ai-list', 'aria-label': 'Chats' });
  const feed = h('div', { class: 'ai-feed', 'aria-live': 'polite' });
  const input = h('textarea', { class: 'input ai-input', rows: 1, placeholder: 'Message the AI (Enter to send, Shift+Enter for a new line)', 'aria-label': 'Message', maxlength: 8000 });
  const sendBtn = h('button', { class: 'btn btn-primary btn-icon', type: 'button', 'aria-label': 'Send', onclick: () => (abort ? abort.abort() : send(input.value)) }, icon('send'));
  const shareBtn = h('button', { class: 'btn btn-icon ai-share', type: 'button', 'aria-label': 'Share your screen', 'aria-pressed': 'false', 'data-tip': 'Share your screen: each message you send includes a picture of it', onclick: () => toggleShare() }, icon('monitor'));
  const shareNote = h('div', { class: 'ai-share-note', hidden: true, role: 'status' }, icon('monitor'), h('span', {}, 'Sharing your screen. Each message you send includes a picture of it, sent through the AWprox server to OpenRouter and the company running the model.'), h('button', { class: 'btn btn-sm', type: 'button', onclick: () => toggleShare() }, 'Stop sharing'));
  const paintShare = () => { shareBtn.classList.toggle('on', Boolean(screen)); shareBtn.setAttribute('aria-pressed', String(Boolean(screen))); shareNote.hidden = !screen; };
  async function toggleShare() {
    if (screen) { screen.getTracks().forEach((t) => t.stop()); screen = null; paintShare(); return; }
    try { screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }); } catch { toast('Screen sharing did not start', { body: 'Allow it when the browser asks, then try again.', type: 'warn' }); return; }
    screen.getVideoTracks()[0]?.addEventListener('ended', () => { screen = null; paintShare(); }); // stopped from the browser's own bar
    paintShare();
  }
  const system = h('textarea', { class: 'input', rows: 3, maxlength: 2000, placeholder: 'Optional instructions for every reply, e.g. "Answer briefly."', oninput: () => { st.system = system.value; store.save(); } });
  system.value = st.system || '';
  const tempOut = h('span', {}, String(st.temperature));
  const temp = h('input', { type: 'range', min: 0, max: 1.5, step: 0.1, value: st.temperature, 'aria-label': 'Creativity', oninput: () => { st.temperature = Number(temp.value); tempOut.textContent = temp.value; store.save(); } });

  const picker = modelPicker({ models: () => models, value: () => st.model, onPick: (m) => { st.model = m.id; store.save(); } });

  async function renameChat(c) {
    if (abort) return;
    const name = await promptDialog({ title: 'Rename chat', value: c.title, okText: 'Rename', validate: (v) => (v.trim() ? null : 'Enter a name.') });
    c = store.state.chats.find((x) => x.id === c.id) || c; // as it is now: another tab may have saved meanwhile
    if (name && name.trim()) { c.title = name.trim().slice(0, 80); c.updated = Date.now(); store.save(); paintList(); }
  }

  function exportChat(c) {
    const md = `# ${c.title}\n\n` + c.messages.map((m) => `**${m.role === 'user' ? 'You' : 'AI'}**\n\n${m.content}\n`).join('\n');
    const safe = c.title.replace(new RegExp('[^A-Za-z0-9 _-]', 'g'), '').trim() || 'chat';
    downloadBlob(new Blob([md], { type: 'text/markdown' }), `${safe}.md`);
  }

  function paintList() {
    list.replaceChildren(...store.state.chats.map((c) => h('div', { class: `ai-item${c.id === st.active ? ' active' : ''}` },
      h('button', { class: 'ai-item-main', type: 'button', onclick: () => { if (!abort) { store.open(c.id); paintAll(); } } }, c.title),
      h('button', { class: 'btn btn-icon btn-sm', type: 'button', 'aria-label': `Rename ${c.title}`, 'data-tip': 'Rename', onclick: () => renameChat(c) }, icon('edit')),
      h('button', { class: 'btn btn-icon btn-sm', type: 'button', 'aria-label': `Export ${c.title}`, 'data-tip': 'Export as Markdown', onclick: () => exportChat(c) }, icon('download')),
      h('button', { class: 'btn btn-icon btn-sm', type: 'button', 'aria-label': `Delete ${c.title}`, onclick: async () => { if (!abort && await confirmDialog({ title: 'Delete this chat?', body: 'It is removed from this browser.', confirmText: 'Delete', danger: true })) { store.remove(c.id); paintAll(); } } }, icon('trash')))));
  }

  function paintFeed() {
    const chat = store.chat;
    feed.replaceChildren();
    if (!chat?.messages.length) { feed.append(emptyState((s) => send(s))); return; }
    for (const m of chat.messages) { const b = messageEl(m.role, m.content); if (m.note) b.note(m.note); if (m.shot) b.el.append(shotMark()); b.done(); feed.append(b.el); }
    feed.scrollTop = feed.scrollHeight;
  }

  function paintAll() { paintList(); paintFeed(); }

  function context(chat) {
    const out = [];
    let size = 0;
    for (let i = chat.messages.length - 1; i >= 0 && out.length < 30; i--) {
      size += chat.messages[i].content.length;
      if (size > MAX_CONTEXT_CHARS && out.length) break;
      out.unshift({ role: chat.messages[i].role, content: chat.messages[i].content });
    }
    return out;
  }

  async function send(text) {
    text = String(text || '').trim();
    if (!text || abort || !st.model) return;
    if (screen && !models.find((m) => m.id === st.model)?.vision) { toast('This model cannot see pictures', { body: 'Pick a model marked "images", or stop sharing your screen.', type: 'warn' }); return; }
    let image = '';
    if (screen) try { image = await snapshot(); } catch { toast('Could not take a picture of the screen', { type: 'warn' }); return; }
    const chat = store.chat || store.create();
    if (!chat.messages.length) chat.title = text.slice(0, 48);
    const from = chat.messages.length;
    chat.messages.push({ role: 'user', content: text, ...(image ? { shot: true } : {}) }); // the picture itself is not kept
    chat.updated = Date.now();
    input.value = ''; input.style.height = '';
    feed.querySelector('.ai-empty')?.remove();
    const mine = messageEl('user', text);
    if (image) mine.el.append(shotMark());
    const reply = messageEl('assistant');
    reply.el.classList.add('typing');
    feed.append(mine.el, reply.el);
    feed.scrollTop = feed.scrollHeight;
    abort = new AbortController();
    sendBtn.replaceChildren(icon('stop')); sendBtn.setAttribute('aria-label', 'Stop');
    paintList();
    let note = '';
    const answer = (content) => ({ role: 'assistant', content, ...(note ? { note } : {}) });
    try {
      const messages = context(chat);
      if (image) messages[messages.length - 1].image = image;
      const final = await streamChat({ model: st.model, messages, system: st.system, temperature: st.temperature, signal: abort.signal, onText: (t) => { reply.set(t); feed.scrollTop = feed.scrollHeight; }, onSwitch: (name) => { note = `${name} answered because your model was unavailable.`; reply.note(note); } });
      if (!final) throw new Error('The model sent back an empty reply. Try again or pick another model.');
      chat.messages.push(answer(final));
      reply.done();
    } catch (err) {
      if (err.name === 'AbortError') { if (reply.text) chat.messages.push(answer(reply.text)); reply.done(); }
      else { chat.messages.pop(); reply.fail(err.message, () => { mine.el.remove(); reply.el.remove(); send(text); }); }
    } finally {
      reply.el.classList.remove('typing');
      abort = null;
      sendBtn.replaceChildren(icon('send')); sendBtn.setAttribute('aria-label', 'Send');
      chat.updated = Date.now();
      const more = store.keep(chat, from);
      paintList();
      if (more && !reply.el.querySelector('.ai-error')) paintFeed(); // with what another tab or device said in it meanwhile
      input.focus();
    }
  }

  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(input.value); } });
  input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 180)}px`; });
  const wipe = async () => { if (!abort && await confirmDialog({ title: 'Delete all chats?', body: 'Every chat is removed from this browser.', confirmText: 'Delete all', danger: true })) { store.clearAll(); store.create(); paintAll(); toast('Chats deleted'); } };
  paintAll();
  window.addEventListener('awx:ai-synced', () => { if (!abort) paintAll(); }); // another tab or device changed your chats
  root.replaceChildren(h('div', { class: 'ai' },
    h('aside', { class: 'ai-side' },
      h('div', { class: 'ai-brand' }, logoEl(26), h('strong', {}, 'AWprox AI')),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => { if (!abort) { store.create(); paintAll(); input.focus(); } } }, icon('plus'), 'New chat'),
      list,
      h('div', { class: 'ai-links' }, h('a', { href: '/home' }, 'AWprox home'), h('a', { href: '/awprox' }, 'Browser'), h('a', { href: '/', 'data-app': 'os' }, 'OS'))),
    h('main', { class: 'ai-main' },
      h('header', { class: 'ai-head' }, picker.el,
        h('details', { class: 'ai-settings' }, h('summary', { class: 'btn btn-sm' }, icon('settings'), 'Options'),
          h('div', { class: 'ai-pop' }, h('label', {}, 'Instructions'), system, h('label', {}, 'Creativity ', tempOut), temp,
            h('button', { class: 'btn btn-sm btn-danger', type: 'button', onclick: wipe }, 'Delete all chats')))),
      feed,
      shareNote,
      h('footer', { class: 'ai-compose' }, shareBtn, input, sendBtn),
      h('div', { class: 'ai-foot dim' }, 'Free models can be slow, busy or wrong. Do not share private information.'))));
}

registerChatSync();

async function start() {
  root.replaceChildren(loadingGate());
  try {
    if (!(await fetchStatus()).enabled) { root.replaceChildren(disabledGate()); return; }
    await auth.refresh();
    if (!auth.user) { root.replaceChildren(signInGate(start)); return; }
    models = await fetchModels();
    if (!models.length) throw new Error('No free models are available right now.');
    const st = store.state;
    if (!models.some((m) => m.id === st.model)) st.model = (models.find((m) => m.id === 'openrouter/free') || models[0]).id;
    if (!store.chat) store.create();
    build();
  } catch (err) {
    root.replaceChildren(errorGate(err.message || String(err), start));
  }
}
start();
