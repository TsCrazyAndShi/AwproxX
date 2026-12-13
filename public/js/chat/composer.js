/* Message composer: text, file attachments and voice messages. */
import { h, mount } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast } from '../core/ui.js';
import { prefs } from '../core/prefs.js';
import { formatDuration } from '../core/dom.js';

export function createComposer(chat, getConv) {
  const input = h('textarea', { class: 'composer-input', rows: 1, placeholder: 'Write a message', 'aria-label': 'Message', maxlength: 4000 });
  const file = h('input', { type: 'file', hidden: true });
  const status = h('div', { class: 'composer-status', role: 'status', 'aria-live': 'polite' });
  const row = h('div', { class: 'composer-row' });
  let recorder = null; let chunks = []; let timer = 0; let t0 = 0; let stream = null;

  const fail = (what) => (e) => toast(what, { body: e.message, type: 'err' });
  const grow = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight, 140)}px`; };

  async function sendText() {
    const c = getConv(); const body = input.value.trim();
    if (!c || !body) return;
    input.value = ''; grow();
    try { await chat.send(c.id, body); } catch (e) { input.value = body; fail('Message not sent')(e); }
  }
  async function sendBlob(blob, name, opts) {
    const c = getConv(); if (!c) return;
    status.textContent = 'Uploading...';
    try { const a = await chat.upload(c.id, blob, name, opts); await chat.send(c.id, '', { attachmentId: a.id }); status.textContent = ''; } catch (e) { status.textContent = ''; fail('Could not send the file')(e); }
  }

  async function startVoice() {
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { toast('Microphone unavailable', { body: 'Allow microphone access to record a voice message.', type: 'warn' }); return; }
    if (typeof MediaRecorder === 'undefined') { stream.getTracks().forEach((t) => t.stop()); toast('Not supported', { body: 'This browser cannot record audio.', type: 'warn' }); return; }
    recorder = new MediaRecorder(stream); chunks = []; t0 = Date.now();
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.start();
    const tick = () => { status.textContent = `Recording ${formatDuration((Date.now() - t0) / 1000)}`; };
    tick(); timer = setInterval(tick, 500);
    paint(true);
  }
  function stopVoice(send) {
    clearInterval(timer);
    const rec = recorder; recorder = null;
    rec.onstop = () => {
      stream?.getTracks().forEach((t) => t.stop()); stream = null; status.textContent = '';
      const ms = Date.now() - t0;
      if (send && ms > 400) sendBlob(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }), 'voice-message.webm', { kind: 'voice', durationMs: ms });
    };
    rec.stop(); paint(false);
  }

  function paint(recording = false) {
    const c = getConv();
    const blocked = c && c.perms?.send === 'admins' && c.role === 'member';
    if (blocked) { mount(row, h('p', { class: 'dim center' }, 'Only admins can send messages in this group.')); return; }
    mount(row, recording
      ? [h('button', { class: 'btn btn-icon btn-ghost', type: 'button', 'aria-label': 'Cancel recording', onclick: () => stopVoice(false) }, icon('trash')), h('span', { class: 'grow' }), h('button', { class: 'btn btn-primary', type: 'button', onclick: () => stopVoice(true) }, icon('send'), 'Send voice message')]
      : [h('button', { class: 'btn btn-icon btn-ghost', type: 'button', 'aria-label': 'Attach a file', 'data-tip': 'Attach a file', onclick: () => file.click() }, icon('paperclip')), input,
        h('button', { class: 'btn btn-icon btn-ghost', type: 'button', 'aria-label': 'Record a voice message', 'data-tip': 'Voice message', onclick: startVoice }, icon('mic')),
        h('button', { class: 'btn btn-icon btn-primary', type: 'button', 'aria-label': 'Send', onclick: sendText }, icon('send'))]);
  }
  input.addEventListener('input', () => { grow(); const c = getConv(); if (c && input.value) chat.sendTyping(c.id); });
  input.addEventListener('keydown', (e) => {
    const enterSends = prefs.get('chat.enterToSend') !== false;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && (enterSends || e.ctrlKey || e.metaKey)) { e.preventDefault(); sendText(); }
  });
  file.addEventListener('change', () => { const f = file.files[0]; file.value = ''; if (f) sendBlob(f, f.name, { kind: 'file' }); });
  paint();
  return { el: h('div', { class: 'composer' }, status, row, file), paint: () => paint(Boolean(recorder)), focus: () => input.focus(), cancel: () => { if (recorder) stopVoice(false); } };
}
