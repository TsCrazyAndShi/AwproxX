/* Call screen and the incoming-call prompt. The screen is built once per call and then updated in place. */
import { h, mount, formatDuration } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast } from '../core/ui.js';
import { avatarEl, userTags } from '../ui/account.js';

function makeTile(user, self) {
  const video = h('video', { autoplay: true, playsinline: true }); video.muted = self;
  const label = h('span');
  const mic = h('span', { class: 'call-mic' }, icon('mic-off'));
  const avatar = h('div', { class: 'call-avatar' }, avatarEl(user, { size: 'lg' }));
  const el = h('div', { class: 'call-tile' }, video, avatar, h('div', { class: 'call-name' }, mic, label));
  return { el, video, label, mic };
}

export function createCallUI(chat, calls, root) {
  const screen = h('div', { class: 'call-screen', hidden: true, role: 'dialog', 'aria-label': 'Call' });
  const prompt = h('div', { class: 'call-prompt', hidden: true, role: 'alertdialog', 'aria-label': 'Incoming call' });
  root.append(screen, prompt);
  let clockTimer = 0; let builtFor = null; let tiles = new Map(); let ui = null;

  function build(c) {
    builtFor = c.id; tiles = new Map();
    const conv = chat.convs.get(c.conversationId);
    const timer = h('span', { class: 'dim' }, '0:00');
    const waiting = h('span', { class: 'dim' }, 'Waiting for others to join...');
    const grid = h('div', { class: 'call-grid' });
    const micBtn = h('button', { class: 'btn btn-icon', type: 'button', onclick: () => calls.setMic(!calls.mic) });
    const camBtn = h('button', { class: 'btn btn-icon', type: 'button', onclick: () => calls.setCam(!calls.cam) });
    const leave = h('button', { class: 'btn btn-icon btn-danger', type: 'button', 'aria-label': 'Leave call', onclick: () => calls.leave() }, icon('phone-off'));
    mount(screen, h('div', { class: 'call-top' }, h('strong', { translate: conv ? 'no' : null }, conv?.name || 'Call'), timer, waiting), grid, h('div', { class: 'call-bar' }, micBtn, camBtn, leave));
    clearInterval(clockTimer);
    clockTimer = setInterval(() => { timer.textContent = formatDuration((Date.now() - c.startedAt) / 1000); }, 1000);
    ui = { grid, micBtn, camBtn, waiting };
  }

  function sync() {
    const c = calls.call;
    screen.hidden = !c;
    if (!c) { clearInterval(clockTimer); builtFor = null; return; }
    if (builtFor !== c.id) build(c);
    const want = new Map([[chat.me.id, { self: true, stream: calls.local, video: calls.cam, audio: calls.mic, user: chat.me, name: 'You' }]]);
    for (const p of calls.peers.values()) want.set(p.userId, { self: false, stream: p.stream, video: p.video, audio: p.audio, user: chat.userOf(p.userId) || { displayName: chat.nameOf(p.userId) }, name: chat.nameOf(p.userId) });
    for (const [id, t] of tiles) if (!want.has(id)) { t.el.remove(); tiles.delete(id); }
    for (const [id, w] of want) {
      let t = tiles.get(id);
      if (!t) { t = makeTile(w.user, w.self); tiles.set(id, t); ui.grid.append(t.el); }
      if (t.video.srcObject !== w.stream) t.video.srcObject = w.stream || null;
      const live = Boolean(w.stream?.getVideoTracks().length) && w.video;
      t.el.classList.toggle('no-video', !live);
      t.label.translate = w.self;
      t.label.textContent = w.name;
      t.mic.hidden = w.audio;
    }
    ui.grid.className = `call-grid n${Math.min(tiles.size, 6)}`;
    ui.waiting.hidden = calls.peers.size > 0;
    const hasCam = Boolean(calls.local?.getVideoTracks().length);
    ui.micBtn.replaceChildren(icon(calls.mic ? 'mic' : 'mic-off')); ui.micBtn.setAttribute('aria-label', calls.mic ? 'Mute microphone' : 'Unmute microphone'); ui.micBtn.classList.toggle('btn-danger', !calls.mic);
    ui.camBtn.hidden = !hasCam;
    ui.camBtn.replaceChildren(icon(calls.cam ? 'video' : 'video-off')); ui.camBtn.setAttribute('aria-label', calls.cam ? 'Turn camera off' : 'Turn camera on'); ui.camBtn.classList.toggle('btn-danger', !calls.cam);
  }

  function paintPrompt() {
    const inc = calls.incoming;
    prompt.hidden = !inc;
    if (!inc) return;
    mount(prompt, avatarEl(inc.from, { size: 'lg' }), h('div', { class: 'grow' }, h('strong', { translate: 'no' }, inc.from.displayName, userTags(inc.from)), h('div', { class: 'dim' }, inc.video ? 'Incoming video call' : 'Incoming voice call')),
      h('button', { class: 'btn btn-icon btn-danger', type: 'button', 'aria-label': 'Decline', onclick: () => calls.decline() }, icon('phone-off')),
      h('button', { class: 'btn btn-icon btn-primary', type: 'button', 'aria-label': 'Answer', onclick: () => calls.accept(inc.video).catch((e) => toast('Could not join', { body: e.message, type: 'err' })) }, icon('phone')));
  }

  const offs = [calls.on('change', () => { sync(); paintPrompt(); }), calls.on('incoming', paintPrompt), calls.on('incoming-gone', paintPrompt), calls.on('notice', (t) => toast(t, { type: 'info' }))];
  return { destroy() { offs.forEach((f) => f()); clearInterval(clockTimer); screen.remove(); prompt.remove(); } };
}
