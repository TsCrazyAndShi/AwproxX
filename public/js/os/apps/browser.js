/* Browser app: the real AWprox proxy browser (/awprox) embedded in a window. It shares settings, bookmarks, history and
 * downloads with the standalone page because both live on the same origin. */
import { h } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { downloads } from '../../proxy/library.js';

export function mount(body, ctx) {
  const params = new URLSearchParams({ embed: '1' });
  if (ctx.args?.url) params.set('url', ctx.args.url);
  if (ctx.args?.engine) params.set('engine', ctx.args.engine);
  const frame = h('iframe', { class: 'app-frame', src: `/awprox?${params}`, title: 'AWprox browser', allow: 'fullscreen; clipboard-read; clipboard-write; autoplay; microphone; camera; geolocation', loading: 'eager' });
  const fail = h('div', { class: 'notice err', hidden: true, style: { margin: '1rem' } }, icon('alert'), h('div', {}, 'The browser did not load. Check that the AWprox X server is running.'));
  body.append(frame, fail);
  const loadTimer = setTimeout(() => { try { if (!frame.contentDocument?.getElementById('app')?.children.length) fail.hidden = false; } catch { /* cross-origin means it loaded something */ } }, 15000);
  const poll = setInterval(() => {
    try {
      const t = frame.contentDocument?.title;
      if (t) ctx.setTitle(t.length > 40 ? `${t.slice(0, 40)}...` : t);
    } catch { /* ignore */ }
  }, 1200);
  const offDl = downloads.on('change', () => {
    const latest = downloads.all()[0];
    if (latest && Date.now() - latest.startedAt < 2500) ctx.os.desktop.notify({ title: 'Download started', body: latest.name, appId: 'browser', silent: !ctx.isActive?.() ? false : true });
  });
  return {
    destroy() { clearTimeout(loadTimer); clearInterval(poll); offDl(); frame.src = 'about:blank'; },
    onLaunchArgs(args) {
      // The browser inside the frame may still be starting, so keep trying for a few seconds.
      let tries = 0;
      const apply = () => {
        const b = (() => { try { return frame.contentWindow?.__awproxBrowser; } catch { return null; } })();
        if (!b) { if (++tries < 30) setTimeout(apply, 300); return; }
        if (args.engine) b.useEngine(args.engine);
        if (args.url) b.navigate(args.url, { newTab: true });
        if (args.diagnostics) b.navigate('awprox://diagnostics', { newTab: true });
      };
      apply();
    },
    onFocus() { try { frame.contentWindow?.focus(); } catch { /* ignore */ } },
  };
}
