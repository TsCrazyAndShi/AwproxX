/* Messenger app. Needs a real account: guests and signed-out visitors get a clear sign-in prompt instead of a fake inbox. */
import { h, mount as put } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { auth } from '../../core/auth.js';
import { openAuthDialog } from '../../ui/account.js';

export function mount(body, ctx) {
  const root = h('div', { class: 'msgr-host' });
  body.append(root);
  let app = null; let gone = false; let starting = false;

  const gate = (message, action) => put(root, h('div', { class: 'pb-empty msgr-gate' }, icon('message'), h('h3', {}, 'Messenger'), h('p', { class: 'muted' }, message), action));

  async function sync() {
    if (gone || starting) return;
    if (!auth.ready) { gate('Checking your account...'); return; }
    if (auth.offline) { gate('The AWprox X server is not reachable, so Messenger is unavailable. Everything else on the desktop still works.', h('button', { class: 'btn', type: 'button', onclick: () => auth.refresh().then(sync) }, 'Try again')); return; }
    const u = auth.user;
    if (!u || u.isGuest) {
      app?.destroy(); app = null;
      gate(u?.isGuest ? 'Guests cannot send messages. Create an account to chat and call.' : 'Sign in to send messages and make calls.', h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => { await openAuthDialog(); sync(); } }, u?.isGuest ? 'Create an account' : 'Sign in'));
      return;
    }
    if (app) return;
    starting = true;
    gate('Connecting...');
    try {
      const { createMessenger } = await import('../../chat/ui.js');
      put(root);
      app = await createMessenger(root, { me: u, onUnread: (n) => ctx.os.desktop?.setBadge('messenger', n), notify: (o) => ctx.os.notify(o) });
      if (ctx.args?.conversationId) app.open(ctx.args.conversationId);
    } catch (err) {
      app = null;
      gate(`Messenger could not start: ${err.message}`, h('button', { class: 'btn', type: 'button', onclick: () => sync() }, 'Try again'));
    } finally { starting = false; }
  }
  const off = auth.on('change', sync);
  sync();
  return { onLaunchArgs: (a) => a?.conversationId && app?.open(a.conversationId), destroy() { gone = true; off(); app?.destroy(); ctx.os.desktop?.setBadge('messenger', 0); } };
}
