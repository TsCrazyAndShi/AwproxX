/* Updates app: the public update log (/updates) in a window. */
import { h } from '../../core/dom.js';

export function mount(body) {
  const frame = h('iframe', { class: 'app-frame', src: '/updates?embed=1', title: 'Update log', loading: 'eager' });
  body.append(frame);
  return { destroy() { frame.src = 'about:blank'; } };
}
