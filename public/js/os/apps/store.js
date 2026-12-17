/* Games app: the Cloud Gaming hub (/cloud) in a window; a game added to the apps opens it straight into play. Games play on a screen inside it (fullscreen works because the
 * frame allows it). */
import { h } from '../../core/dom.js';

const hash = (args) => (args?.game ? `#/${args.play ? 'play' : 'game'}/${encodeURIComponent(args.game)}` : '');

export function mount(body, ctx) {
  const frame = h('iframe', { class: 'app-frame', src: `/cloud?embed=1${hash(ctx.args)}`, title: 'Cloud Gaming', allow: 'fullscreen; gamepad; autoplay; clipboard-write', loading: 'eager' });
  body.append(frame);
  return {
    destroy() { frame.src = 'about:blank'; },
    onLaunchArgs(args) { if (args.game) try { frame.contentWindow.location.hash = hash(args); } catch { /* ignore */ } },
    onFocus() { try { frame.contentWindow?.focus(); } catch { /* ignore */ } },
  };
}
