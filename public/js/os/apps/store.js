/* Games app: the Cloud Gaming hub (/cloud) in a window; a game added to the apps opens it straight into play. Games play on a screen inside it (fullscreen works because the
 * frame allows it); "Open in a browser tab" asks the desktop for a Browser window instead. */
import { h } from '../../core/dom.js';

const hash = (args) => (args?.game ? `#/${args.play ? 'play' : 'game'}/${encodeURIComponent(args.game)}` : '');

export function mount(body, ctx) {
  const frame = h('iframe', { class: 'app-frame', src: `/cloud?embed=1${hash(ctx.args)}`, title: 'Cloud Gaming', allow: 'fullscreen; gamepad; autoplay; clipboard-write', loading: 'eager' });
  body.append(frame);
  // The hub asks the desktop to open a game in the Browser; only messages from our own frame and origin are accepted.
  const onMessage = (e) => {
    if (e.origin !== location.origin || e.source !== frame.contentWindow || e.data?.type !== 'awx:open-url') return;
    const { url, engine } = e.data;
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return;
    ctx.os.desktop.launch('browser', { url, engine: ['scramjet', 'ultraviolet', 'rammerhead'].includes(engine) ? engine : '' });
  };
  window.addEventListener('message', onMessage);
  return {
    destroy() { window.removeEventListener('message', onMessage); frame.src = 'about:blank'; },
    onLaunchArgs(args) { if (args.game) try { frame.contentWindow.location.hash = hash(args); } catch { /* ignore */ } },
    onFocus() { try { frame.contentWindow?.focus(); } catch { /* ignore */ } },
  };
}
