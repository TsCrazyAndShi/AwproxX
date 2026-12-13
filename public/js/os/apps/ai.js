/* AI app: the AWprox AI chat (/ai) in a window. Chats are kept in this browser; the server holds the key. */
import { h } from '../../core/dom.js';

export function mount(body) {
  const frame = h('iframe', { class: 'app-frame', src: '/ai?embed=1', title: 'AI', loading: 'eager', allow: 'clipboard-write; display-capture' }); // display-capture: the AI app's screen sharing
  body.append(frame);
  return {
    destroy() { frame.src = 'about:blank'; },
    onFocus() { try { frame.contentWindow?.focus(); } catch { /* ignore */ } },
  };
}
