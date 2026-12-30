/* Task Manager: open windows with focus and end-task controls, plus real numbers from this browser. */
import { h, mount as put, formatBytes, formatDuration } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { APP_BY_ID, appTile } from '../apps.js';
import { vfs } from '../vfs.js';
import { get } from '../../core/api.js';

export function mount(body, ctx) {
  const root = h('div', { class: 'tm' });
  body.append(root);
  const wm = ctx.os.desktop.wm;
  let sys = { storage: null, server: null };

  async function sample() {
    try { const e = await navigator.storage?.estimate?.(); sys.storage = e || null; } catch { sys.storage = null; }
    const t0 = performance.now();
    try { await get('/api/health', { timeout: 3000 }); sys.server = Math.round(performance.now() - t0); } catch { sys.server = null; }
    paint();
  }

  function paint() {
    const wins = wm.list.filter((w) => w.id !== ctx.id);
    const all = wm.list;
    const heap = performance.memory?.usedJSHeapSize;
    const proxy = ctx.os.desktop.proxy();
    const stat = (label, value, sub) => h('div', { class: 'card tm-stat' }, h('span', { class: 'dim' }, label), h('strong', {}, value), sub ? h('span', { class: 'dim' }, sub) : null);
    put(root,
      h('div', { class: 'tm-stats' },
        stat('Windows', String(all.length), `${all.filter((w) => w.state.minimized).length} minimized`),
        stat('Page memory', heap ? formatBytes(heap) : 'n/a', heap ? 'JavaScript heap' : 'Not reported by this browser'),
        stat('Storage', sys.storage ? formatBytes(sys.storage.usage || 0) : 'n/a', sys.storage ? `of ${formatBytes(sys.storage.quota || 0)} allowed` : ''),
        stat('Files', String(vfs.stats().files), formatBytes(vfs.stats().bytes)),
        stat('Proxy', { ready: 'Connected', degraded: 'Reconnecting', starting: 'Connecting', error: 'Not connected' }[proxy.status] || 'Not started', proxy.latencyMs != null ? `${proxy.latencyMs} ms` : ''),
        stat('Server', sys.server != null ? `${sys.server} ms` : 'unreachable', `Up ${formatDuration(performance.now() / 1000)}`)),
      h('h2', { class: 'tm-h' }, 'Running apps'),
      all.length ? h('div', { class: 'tm-list' }, all.map((w) => {
        const app = APP_BY_ID.get(w.appId);
        const mine = w.id === ctx.id;
        return h('div', { class: 'tm-row' }, app ? appTile(app, 30) : icon('monitor'), h('div', { class: 'grow' }, h('strong', {}, app?.name || w.appId), h('div', { class: 'dim truncate' }, mine ? 'This window' : w.title)),
          h('span', { class: `chip ${w.state.minimized ? '' : wm.activeId === w.id ? 'ok' : 'info'}` }, w.state.minimized ? 'Minimized' : wm.activeId === w.id ? 'In focus' : 'Running'),
          h('button', { class: 'btn btn-sm', type: 'button', onclick: () => wm.focus(w.id) }, 'Switch to'),
          h('button', { class: 'btn btn-sm btn-danger', type: 'button', disabled: mine && wins.length === 0 && false, onclick: () => wm.close(w.id) }, 'End task'));
      })) : h('p', { class: 'dim' }, 'No windows are open.'),
      h('p', { class: 'hint' }, 'These are the windows of this desktop, not operating system processes. Ending a task closes its window and anything unsaved in it.'));
  }

  const offs = [wm.on('change', paint)];
  const timer = setInterval(sample, 4000);
  sample();
  return { destroy() { clearInterval(timer); offs.forEach((f) => f()); } };
}
