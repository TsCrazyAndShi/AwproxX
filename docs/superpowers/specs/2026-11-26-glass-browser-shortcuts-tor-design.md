# Glass browser, site shortcuts, incognito, browser features and Tor

Date: 2026-11-26. Project: AWprox X (self-hosted web OS; the proxy browser is the AWprox app inside AWprox OS).

## Intent and why

The owner wants the AWprox proxy browser to look far better and do much more, so it feels like a real modern browser
rather than a bare proxy page:

- quick access to popular sites (YouTube, Discord and others) from the new-tab page and the OS desktop, with real site
  icons;
- a "Glass" look for the whole browser;
- incognito as a visible, first-class mode;
- loading animations everywhere something loads;
- the browser features people expect (listed below);
- Tor, so traffic can leave the server through the Tor network and `.onion` sites work.

The owner chose every option offered during the design conversation; this document records those choices.

## Decided in the conversation (the owner's choices)

1. **New-tab page: "Launcher grid" (mockup A).** Below the logo, the search box and the connection line, a grid of
   rounded-square site icons, six per row, like a phone home screen. Each tile shows the site's icon and its name, lifts
   and glows on hover, and opens the site in the current tab. The last tile is "+ Add".
2. **Shortcut sites by default:** YouTube, Discord, TikTok, Instagram, Reddit, Spotify, Twitch, X, Google, Wikipedia,
   GitHub (the mockup set). The builder may add a few more popular sites, but only ones that load usefully through the
   proxy (check each; see Constraints).
3. **The same shortcuts on the OS desktop**, as desktop icons alongside the existing app icons. Opening one opens the
   site in a Browser window (`desktop.launch('browser', { url })`).
4. **Browser look: "Glass" (mockup B, option A).** Floating rounded tabs over a slowly drifting teal and violet glow,
   a glass pill address bar showing the lock, the address, and a chip with the engine and latency (for example
   "Scramjet · 12 ms"), round toolbar buttons, and an Incognito button in the toolbar. The page sits in a rounded
   glass panel under the toolbar.
5. **Loading animations everywhere:** shortcut icons load with a shimmer and then pop in, one after another; a loading
   tab shows a spinning ring in place of its icon; a thin glowing progress line runs under the toolbar while a page
   loads. "Everything" also covers other places that load: OS app windows, the Cloud Gaming covers, the switch into
   the OS, and the internal pages (history, downloads and the rest).
6. **Incognito mode, made visible.** Incognito tabs already exist (nothing goes into history or the speed cache) but
   are buried in a menu. They get the Incognito toolbar button and Ctrl+Shift+N, a violet look (violet tab with a mask
   icon, violet tint on the toolbar while one is active), and their own new-tab page ("You're incognito", with what
   that does and does not do, plus the launcher grid).
7. **Browser features (all accepted):**
   - reopen a closed tab (Ctrl+Shift+T, and a menu item);
   - search your open tabs;
   - pin a tab (small, icon-only, kept on the left, restored with the session);
   - mute a tab (silences the proxied page's audio and video);
   - drag tabs to reorder;
   - keyboard shortcuts: Ctrl+T new tab, Ctrl+W close, Ctrl+L focus the address, Ctrl+R / F5 reload, Ctrl+Tab and
     Ctrl+Shift+Tab to switch, Ctrl+1 to 9 to jump, Ctrl+F find, Ctrl+plus / minus / 0 zoom, Ctrl+Shift+N incognito;
   - find in page;
   - zoom per site (remembered per site);
   - picture-in-picture for the video playing in the page;
   - split view: two tabs side by side, with a draggable divider.
8. **Tor, all three ways the owner was offered:**
   - **"Through Tor" connection:** a switch in the connection panel (and a built-in connection profile). While it is
     on, every tab's traffic leaves the server through Tor, and `.onion` sites work.
   - **Tor tabs:** onion-purple tabs where only that tab goes through Tor and the other tabs stay direct. Only
     possible with the Scramjet engine. This must be proved with a spike before it is promised in the interface (see
     Risks).
   - **The `tor-request` package** (https://www.npmjs.com/package/tor-request), which the owner asked for by name. It
     is used only for the server's "is Tor working?" check: one request to a fixed Tor Project address, never anything
     a user typed. It depends on the abandoned `request` library, so `npm audit` will report it; this is expected and
     known to the owner.

## Settled after the builder check

- **Tor tabs share logins with normal tabs and save nothing** (the builder's recommendation, accepted when the owner
  said "go ahead and build it"). Like incognito tabs they leave nothing in history, the speed cache or the restored
  session. They are never restored, duplicated or reopened as normal tabs: anything that would do so either opens a
  Tor tab again or does nothing.
- **Tor is for signed-in accounts only** (the builder's recommendation, accepted the same way). Guests do not get it.
  The server enforces this on the Tor connection itself, not only by hiding the switch.
- **Motion:** the new animations follow AWprox's own settings (Animations off, Low power, Epilepsy mode), not the
  operating system's reduced-motion signal. This matches the owner's earlier choice for the admin effects. The owner's
  own PC reports reduced motion, so without it they would never see any of this. (Builder's call.)
- **Shortcuts:** use the Ctrl keys where the browser hands them to the page, make all of them work in full screen
  (Keyboard Lock), and keep the Alt versions (Alt+T, Alt+W, Alt+1 to 9) that always work. Show the always-working keys
  in tooltips and menus. No "Leave site?" prompt, because it would get in the way of the panic key. (Builder's call.)

## Approaches considered

- **New-tab layout:**
  - A: launcher grid (**chosen**);
  - B: frosted pills sorted into tabs;
  - C: labelled rows with each site's own colour glowing behind it.
- **Browser look:**
  - A: Glass (**chosen**);
  - B: tabs in a sidebar;
  - C: one compact row where tabs and the address share a line.
- **Site icons for the built-in shortcuts:**
  - fetched live through the proxy each time: slow, and the icons depend on the proxy working;
  - fetched live straight from each site: rejected outright, because the project never lets the browser contact a
    site directly;
  - **shipped with AWprox (chosen, the builder's call):** fetched once by a build script, the same way the now.gg game
    covers are, and served from this server, so they appear instantly. Icons for shortcuts a user adds are captured
    through the proxy by the existing site-icon system (`public/js/proxy/site-icons.js`).
- **Tor:** the owner was offered `tor-request`, a whole-browser Tor connection, and per-tab Tor tabs, and chose all
  three in the roles listed above. The builder's recommendation was the whole-browser connection alone.

## Goals

- The new-tab page and the OS desktop give one-click access to popular sites, with correct icons that show at once.
- The browser looks clearly more polished (Glass), and loading always shows motion rather than a blank wait.
- Incognito is easy to find and visibly different from normal browsing.
- The listed features work in all three engines unless a feature is noted as limited below.
- Tor works for every engine through the "Through Tor" connection, and per tab with Scramjet.

## Non-goals

- New proxy engines, changes to how proxying itself works, or Cloud Gaming changes (other than loading animations).
- Changing XDS Global (the cover site at "/"): it stays exactly as it is.
- Shipping Tor itself inside AWprox. The server owner installs the standard `tor` service; AWprox connects to it.
- Bookmark folders, extensions or an account-wide history.

## Anti-goals (would make this a failure even if it technically works)

- **Any request from the browser straight to a shortcut site or icon host** (Google's icon service included). The
  mockups used one for previews only.
- **Tor failing open:** if Tor is chosen (switch or Tor tab) and Tor is not reachable, nothing may go out directly.
  The tab says Tor is not available and loads nothing.
- **Animations that flash, strobe or pulse fast.** The project has an Epilepsy mode and a Reduce motion setting
  (`html.reduce-motion` in `core/theme.js`): all new motion must stop or simplify under them. Nothing may blink faster
  than a gentle shimmer.
- **Slower page loads.** Loading animations must not delay anything (no waiting for an animation before showing
  content), and the Glass effects must not make scrolling or typing in proxied pages laggy. Use blur sparingly, never
  over the proxied page itself.
- **Anything that reveals AWprox on the cover site** or brings back app addresses that can be visited (see Constraints).
- **Breaking existing features:** the test suite (currently 377 tests, all passing) must stay green.

## Constraints (how the project works today)

- **No build step:** plain ES modules and CSS in `public/`, served by Express 5 on Node 22.
- **Every app runs inside the single page at "/"** (`server/views.js`, `public/js/core/views.js`):
  - app addresses cannot be visited directly;
  - OS windows embed apps as frames (`/awprox?embed=1` and so on);
  - the AWprox browser is `public/js/proxy/` (`browser.js`, `browser-pages.js`, `runtime.js`), styled by
    `public/css/browser.css` and `shell.css`.
- **Content Security Policy:** scripts from this site only, no inline scripts, no `eval`. Inline styles are allowed.
- **Privacy rule for icons:** the browser never fetches a site's icon directly (`site-icons.js` header).
- **Engines:**
  - Scramjet runs per page through `$scramjetController.Controller` with a transport (Epoxy over Wisp, `runtime.js`);
  - Ultraviolet always goes through the shared BareMux worker;
  - Rammerhead rewrites on the server, in a child process.
  - Features that reach into the proxied page (find, mute, picture-in-picture, zoom) may only work where the page is
    reachable from the browser (same origin). Where an engine cannot do one, the builder says so in the interface
    rather than failing silently.
- **Server:**
  - Wisp server: `@mercuryworkshop/wisp-js`;
  - an SSRF guard patches `net.Socket.prototype.connect` (`server/net-guard.js`);
  - Rammerhead sessions support an external proxy setting (`RammerheadSession.externalProxySettings`);
  - configuration lives in `server/config.js` and `.env.example`.
- **Existing systems to reuse:**
  - prefs (`core/prefs.js`) and account sync (`server/sync.js`, keys `notes, bookmarks, aichats, games, calc, cloak`);
    the shortcuts list can follow the account the same way;
  - OS desktop icons (`os/desktop-icons.js`);
  - icons (`core/icons.js`);
  - the now.gg cover build script (`scripts/build-catalog.js`) as the model for fetching and shrinking icons once.
- **Production:** behind Cloudflare. Cloudflare injects its own scripts into HTML; the in-place switch ignores
  anything not marked as a view's own.
- **Tor on the server:** the owner runs Linux. Tor's SOCKS port is normally `127.0.0.1:9050`. Settings go in `.env`
  (for example `TOR_SOCKS=127.0.0.1:9050`, off when empty). DNS for Tor traffic must be resolved by Tor (remote
  hostnames), never locally, both for `.onion` and to avoid leaks.

## Risks to settle early

- **Tor tabs (per-tab Tor)** need a second Scramjet controller with its own transport in the same page, and the
  service worker must route each tab's requests to the right one. Prove this with a throwaway spike first. If it
  cannot work reliably, Tor tabs open the tab in a separate frame or window that runs Scramjet with the Tor transport.
  If even that fails, drop Tor tabs and tell the owner, keeping the "Through Tor" connection.
  - **Settled 2026-11-27 (spike), verdict A: two controllers work in one page.** A second
    `new $scramjetController.Controller({ serviceworker, transport })`, whose transport is an Epoxy transport for
    `ws(s)://<host>/tor/` (`runtime.createScramjetTransport({ kind: 'wisp', transport: 'epoxy', url, mux: false })`),
    runs beside the normal one. No `config.prefix` is needed: every controller already gets its own prefix
    (`/~/sj/<controller id>/`), the service worker sends each request to the controller whose prefix it starts with,
    and a separate prefix such as `/~/sjt/` would not even reach the worker (its static routing only passes `/~/sj/*`).
    Checked in Chrome with a fake Tor: the Tor frame opened `http://hidden.onion/`, the direct frame's request never
    reached Tor, and the Tor frame sent a cookie that a site had set in the normal frame (controllers share saved
    cookies), so Tor tabs share logins as decided.
- **Rammerhead through Tor:** Rammerhead's external proxy expects an HTTP proxy. Tor can offer one (`HTTPTunnelPort`).
  If that does not work, the "Through Tor" switch is unavailable for Rammerhead and says so.
- **Proxied-page features** (find, mute, picture-in-picture, zoom) depend on reaching into the proxied page; Rammerhead
  pages may differ.

## Left to the builder

- Exact sizes, spacing, colours, easing, and the extra default shortcut sites (popular ones that work through the proxy).
- How shortcuts are stored (prefs or synced document), and how editing works: "+ Add" with address and name;
  right-click to rename, remove or move; drag to reorder; a "Restore defaults" option.
- How tab search, split view and find in page look, following the Glass style.
- Where the loading kit lives (a shared CSS file plus a small helper), as long as every loading place uses it.
- The order of work and how it is split into steps. Suggested:
  1. the loading kit;
  2. site shortcuts (data, icons, new tab, desktop);
  3. the Glass look and incognito;
  4. the browser features;
  5. Tor (server first, then the switch, then the Tor tabs spike);
  6. loading animations in the remaining places.
