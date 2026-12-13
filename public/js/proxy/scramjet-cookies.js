/* Scramjet keeps each site's cookies in a jar on this page. When a site sets a cookie, Scramjet re-reads its saved cookies from
 * storage before adding the new one, and requests do not wait for that, so `document.cookie = ...; fetch(...)` could send the
 * request without the cookie. This adds the cookie the moment it arrives. Scramjet still does its own read and adds it again, so
 * tabs stay in sync as before. Scramjet is pinned in package.json; if a later version changes these names, this does nothing. */
export function fixCookieTiming(controller) {
  const { methods } = controller;
  const connect = methods?.initRemoteTransport;
  if (typeof connect !== 'function' || typeof controller.applyCookieSyncEntries !== 'function') return;
  methods.initRemoteTransport = (port) => {
    port.addEventListener('message', ({ data }) => {
      const call = data?.transport;
      if (call?.$type !== 'request' || call.$method !== 'sendSetCookie' || call.$args?.options?.clear) return;
      try { controller.applyCookieSyncEntries(call.$args.cookies); } catch { /* Scramjet adds it again and reports any problem */ }
    });
    return connect(port);
  };
}
