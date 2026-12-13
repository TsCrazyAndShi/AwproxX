/* Voice and video calls: a WebRTC mesh over the /chat socket. The person who joins sends offers to everyone already there. */
import { Emitter } from '../core/emitter.js';

const ack = (socket, ev, payload) => new Promise((resolve) => { const t = setTimeout(() => resolve({ ok: false, error: 'timeout' }), 10000); socket.emit(ev, payload, (r) => { clearTimeout(t); resolve(r || { ok: false }); }); });

export class CallManager extends Emitter {
  constructor(chat) {
    super();
    this.chat = chat; this.call = null; this.local = null; this.peers = new Map(); this.incoming = null; this.ice = [];
    this.mic = true; this.cam = true;
    const s = chat.socket;
    s.on('call:incoming', (d) => { if (this.call || this.incoming) return; this.incoming = d; this.emit('incoming', d); });
    s.on('call:ended', ({ callId }) => { if (this.incoming?.callId === callId) { this.incoming = null; this.emit('incoming-gone'); } if (this.call?.id === callId) this.cleanup('The call ended.'); });
    s.on('call:joined', ({ callId, userId, audio, video }) => { if (this.call?.id === callId) { this.peerState(userId, { audio, video }); this.emit('change'); } });
    s.on('call:left', ({ callId, userId }) => { if (this.call?.id === callId) { this.dropPeer(userId); this.emit('change'); } });
    s.on('call:state', ({ callId, userId, audio, video }) => { if (this.call?.id === callId) { this.peerState(userId, { audio, video }); this.emit('change'); } });
    s.on('call:declined', ({ callId, userId }) => { if (this.call?.id === callId) this.emit('notice', `${chat.nameOf(userId)} declined the call.`); });
    s.on('call:signal', (d) => this.onSignal(d));
  }

  get active() { return Boolean(this.call); }

  async media(video) {
    try { return await navigator.mediaDevices.getUserMedia({ audio: true, video: video ? { width: 640, height: 480 } : false }); } catch (err) {
      throw new Error(err.name === 'NotAllowedError' ? 'The browser blocked the microphone or camera. Allow access in the address bar and try again.' : err.name === 'NotFoundError' ? 'No microphone or camera was found on this device.' : `Could not start the microphone or camera: ${err.message}`);
    }
  }

  async start(conversationId, video) {
    if (this.call) throw new Error('You are already in a call.');
    this.local = await this.media(video);
    const r = await ack(this.chat.socket, 'call:start', { conversationId, video });
    if (!r.ok) { this.stopLocal(); throw new Error(this.explain(r.error)); }
    this.begin(r);
  }

  async accept(video) {
    const inc = this.incoming; if (!inc || this.call) return;
    this.incoming = null;
    this.local = await this.media(video && inc.video).catch((e) => { this.emit('notice', e.message); return null; });
    if (!this.local) return;
    const r = await ack(this.chat.socket, 'call:join', { callId: inc.callId, video });
    if (!r.ok) { this.stopLocal(); throw new Error(this.explain(r.error)); }
    this.begin(r);
    for (const p of r.existing || []) if (p.userId !== this.chat.me.id) { this.peerState(p.userId, p); await this.connect(p.userId, true); }
    this.emit('change');
  }

  decline() { const inc = this.incoming; this.incoming = null; if (inc) this.chat.socket.emit('call:decline', { callId: inc.callId }); this.emit('incoming-gone'); }

  begin(r) { this.call = r.call; this.ice = r.iceServers || []; this.mic = true; this.cam = Boolean(this.local?.getVideoTracks().length); this.emit('change'); }

  explain(code) { return { blocked: 'You cannot call this person.', call_full: 'This call is full.', already_in_call: 'You are already in another call.', call_ended: 'That call has ended.', timeout: 'The server did not answer.', forbidden: 'You are not allowed to start calls here.' }[code] || 'The call could not be started.'; }

  peerState(userId, p) { const e = this.peers.get(userId) || { userId, stream: null, pc: null, audio: true, video: false, queue: [] }; Object.assign(e, { audio: p.audio, video: p.video }); this.peers.set(userId, e); return e; }

  async connect(userId, offer) {
    const e = this.peerState(userId, this.peers.get(userId) || { audio: true, video: false });
    if (e.pc) return e;
    const pc = (e.pc = new RTCPeerConnection({ iceServers: this.ice }));
    this.local?.getTracks().forEach((t) => pc.addTrack(t, this.local));
    pc.ontrack = (ev) => { e.stream = ev.streams[0]; this.emit('change'); };
    pc.onicecandidate = (ev) => { if (ev.candidate) this.signal(userId, { type: 'ice', candidate: ev.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => { e.state = pc.connectionState; this.emit('change'); };
    if (offer) { const o = await pc.createOffer(); await pc.setLocalDescription(o); this.signal(userId, { type: 'offer', sdp: o.sdp }); }
    return e;
  }

  signal(to, data) { this.chat.socket.emit('call:signal', { callId: this.call.id, to, data }, () => {}); }

  async onSignal({ callId, from, data }) {
    if (this.call?.id !== callId) return;
    const e = await this.connect(from, false);
    const pc = e.pc;
    if (data.type === 'offer') {
      await pc.setRemoteDescription({ type: 'offer', sdp: data.sdp });
      const a = await pc.createAnswer(); await pc.setLocalDescription(a); this.signal(from, { type: 'answer', sdp: a.sdp });
      for (const c of e.queue.splice(0)) await pc.addIceCandidate(c).catch(() => {});
    } else if (data.type === 'answer') {
      await pc.setRemoteDescription({ type: 'answer', sdp: data.sdp });
      for (const c of e.queue.splice(0)) await pc.addIceCandidate(c).catch(() => {});
    } else if (data.type === 'ice') {
      if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {}); else e.queue.push(data.candidate);
    }
  }

  setMic(on) { this.mic = on; this.local?.getAudioTracks().forEach((t) => { t.enabled = on; }); this.pushState(); }
  setCam(on) { this.cam = on; this.local?.getVideoTracks().forEach((t) => { t.enabled = on; }); this.pushState(); }
  pushState() { if (this.call) this.chat.socket.emit('call:state', { callId: this.call.id, audio: this.mic, video: this.cam }, () => {}); this.emit('change'); }

  dropPeer(userId) { const e = this.peers.get(userId); e?.pc?.close(); this.peers.delete(userId); }
  stopLocal() { this.local?.getTracks().forEach((t) => t.stop()); this.local = null; }

  leave() { if (this.call) this.chat.socket.emit('call:leave', { callId: this.call.id }, () => {}); this.cleanup(); }

  cleanup(message) {
    for (const id of [...this.peers.keys()]) this.dropPeer(id);
    this.stopLocal(); this.call = null;
    if (message) this.emit('notice', message);
    this.emit('change');
  }
}
