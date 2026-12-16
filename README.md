# AWprox X

A web OS you run yourself: a desktop in the browser, a proxy browser with four engines (Rammerhead, the default; Scramjet; Ultraviolet; and AWprox, made here), a Cloud Gaming hub of now.gg games, accounts, chat and calls.

**Only `/` can be visited.** Everything else runs inside the XDS Global page there, opened by the entry phrase. The apps below have names (used inside the OS and in its windows), but typing one into the address bar, or following a link to it from another site, shows **That page does not exist**.

| App | What it is |
| --- | --- |
| `/` | **XDS Global**, a Pre-K to Grade 12 practice site. Typing the entry phrase into its "First name" box opens AWprox OS in the same page (the address stays `/`). |
| AWprox OS | The desktop, laid out like Windows: a taskbar (Start, Search and the apps in the middle, the status icons and clock at the right), a Start menu, windows with Windows-style title bars, and desktop icons (apps, site shortcuts and games you add). Phones keep a phone layout (a bar at the top and a dock). App, file and folder icons are Fluent Emoji 3D pictures (MIT licence, see `public/img/apps/LICENSE.txt`); the rest of the artwork is original, with no Microsoft logos or wallpapers. Apps: Files, Browser, Terminal, Task Manager, Notes, Calculator, Cloud Gaming, Messenger, Settings. It has no address at all (`/os` just leads to `/`). First run is an 8-step wizard; there is a lock screen and a recovery mode (hold Shift while it starts, or offered after two failed starts). |
| AWprox home (`/home`) | A short boot animation, then an explainer (what a proxy is, how AWprox works, browser proxying vs cloud gaming, privacy and safety, setup, limits, FAQ) with buttons to every mode. Opened from the OS menu. |
| AWprox browser (`/awprox`) | The proxy browser. In the OS it is the **Browser** app. The first time its engine starts in a window, a boot screen shows the logo, a gliding bar and the real step the engine is on (Settings, Startup, Boot animation turns it off; Animations off, Low power and Epilepsy mode keep it still). If no server is connected it shows a Connect a server panel. It accepts `?url=` and `?engine=` (`scramjet`, `ultraviolet` or `rammerhead`). |
| Cloud Gaming (`/cloud`) | 532 Android games from now.gg with covers, genres, search and favorites. **Play** opens the game on a screen inside the hub, through the proxy, with fullscreen. Any other now.gg game can be added by its link. In the OS it is the **Games** app. |
| AWprox AI (`/ai`) | Chat with the free models on OpenRouter. Needs `OPENROUTER_API_KEY` on the server and a session (account or guest). An app in AWprox OS. |
| Update log (`/updates`) | What changed, newest first, filterable by type. An app in AWprox OS. Staff write the posts in the staff console. |
| Staff console (`/admin`) | A different panel for admins, co-owners and the owner (see below). In the OS it is the staff's **Owner/Co-owner/Admin Panel** app. |

How the server tells them apart: an app's page is only sent when the XDS Global page asks for it in place (an `X-AWX-View` request header), or when a window inside AWprox OS loads it (browsers mark that as a frame on this site with `Sec-Fetch-Dest: iframe` and `Sec-Fetch-Site: same-origin`, which a page cannot fake). Very old browsers that send neither (Safari before 16.4) are recognised by a `Referer` from this site. A typed address has none of these.

Addresses are exact. A trailing slash is fine (`/awprox/`), but anything after an address (`/home/abc`, `/cloud/library`, `/os/anything`) shows **That page does not exist** (HTTP 404), the same as any unknown address. That page looks like XDS Global (its header, footer, logo and styles, with links only into XDS Global), never mentions AWprox, and never repeats the mistyped address.

## Quick start

```bash
npm install
npm run init-env     # creates .env with random keys (never overwrites an existing one)
npm start            # node cloud-server.js  ->  http://localhost:8080
```

Node.js 22.23.5 or newer (the current 22.x LTS; `.nvmrc` names it). After switching Node versions, run `npm ci` again so the database module (better-sqlite3) is rebuilt for the new version, or the server will not start. SQLite is used unless `DATABASE_URL` points at PostgreSQL. `npm test` runs the test suite (browser tests need Chrome or Edge and are skipped without one).

Service workers, camera and microphone need **HTTPS or localhost**. Use the reverse proxy in `deploy/nginx.conf` for a real deployment, or `docker compose up -d` (app + PostgreSQL, optional coturn with `--profile turn`).

**On a server behind a Cloudflare Tunnel or nginx**, put these in `.env` and restart:

```ini
NODE_ENV=production
PUBLIC_URL=https://your-domain
APP_ORIGINS=https://your-domain
TRUST_PROXY=loopback
```

`TRUST_PROXY` says which proxy to believe about who each visitor is. `loopback`, the default, means a proxy on the same machine, such as a Cloudflare Tunnel, nginx or Caddy. If the proxy runs somewhere else, such as another machine or a Docker container, use `1`. With Cloudflare in front of nginx, use `2`, because there are two proxies. With a wrong value, every visitor looks like the same address, so they all share one set of sign-in, AI and connection limits. When that happens, the server log says once which value to set, and the owner's Server view shows it too. Without `NODE_ENV=production`, scripts and styles are still cached (their addresses change with every update), but other files are checked again on every visit and logs are plain text. With neither, sign-in cookies are not marked secure. Without `PUBLIC_URL`, password reset links point to localhost.

**Any number of domains.** Every domain that points at the server shows the same site under its own name. Nothing redirects to one main domain (the app never did; `deploy/nginx.conf` now answers every name too). To add a domain:

- **Cloudflare Tunnel:** add the domain to Cloudflare and route it to the same service as the first one (`http://localhost:8080`) in the tunnel's settings. With a config file, one catch-all rule serves every name routed to the tunnel, and a DNS record `*` (a CNAME to `<tunnel id>.cfargotunnel.com`) gives you unlimited subdomains:

  ```yaml
  ingress:
    - service: http://localhost:8080
  ```

  Then each new domain in your Cloudflare account needs one command: `cloudflared tunnel route dns <tunnel name> new-domain.example`. A tunnel set up only in the dashboard answers names it has no rule for with a 404, so either add a public hostname there for each domain, or use the config file above.
- **Domains that are not in your Cloudflare account** (someone else's, or on another DNS host) cannot point at the tunnel directly. Use Cloudflare for SaaS on your zone: set its fallback origin to a proxied hostname that goes through the tunnel, add each outside domain as a custom hostname, and have its owner add the CNAME and verification record Cloudflare shows. The catch-all rule above then serves them too. Check Cloudflare's plan page for how many custom hostnames are free.
- **nginx:** get a certificate for the name with `sudo certbot certonly --webroot -w /var/www/letsencrypt -d new-domain.example` (create that folder once; one certificate per name). nginx picks the certificate by name on each new connection, so there is no config edit or reload.
- If visitors still land on `www`, the redirect is a Cloudflare rule (Rules > Redirect Rules or Page Rules), not the app: delete it there.
- The browser treats each domain as its own site. Settings, saved games and the sign-in are kept per domain, so sign in again on a new domain; account sync brings your data across. Password reset links always use `PUBLIC_URL`, so a visitor cannot make them point elsewhere. `APP_ORIGINS` is only for other sites calling the API, so the domains need no entry there.

## The landing page and the entry phrase

`/` is a genuine educational site: grade bands from Pre-K to 12, six subjects and 21 interactive activities (counting, math facts, fractions, graphing, spelling, quizzes, a periodic table, a coding puzzle, typing practice, music and more). Everything runs in the browser. It stores a first name, grade band, stars and accessibility choices in `localStorage` only, and sends nothing anywhere.

**Typing the exact phrase `XaineS` (capital X, capital S, nothing else capitalized) into any "First name" box opens the AWprox OS desktop in the same page.** The address bar keeps showing `/` and no history entry is added.

- The check is case-sensitive and happens in the browser. It runs after a short pause in typing, or when the form is submitted. Leading and trailing spaces are ignored.
- **One page for everything.** `public/index.html` is the only page file. The server fills it in with XDS Global at `/` and with each app when the XDS page or an OS window asks for it (`server/views.js`). After the phrase, the OS runs in the XDS page itself, and the proxy works in it as usual (both Scramjet and Ultraviolet were checked through it).
  - **No app can be visited directly** (see the table at the top): `/os` leads to `/`, and the other app addresses say the page does not exist. Nothing in the apps links to or loads `/os`: the **AWprox OS** buttons point at `/` and open the OS there.
  - Inside the OS, its menus and links to other apps (for example **AWprox home**, or a game's **Open in a browser tab**) open in the same page. From XDS Global the app is swapped in without loading a page. Between two apps, the page reloads into the new one (still at `/`, no history entry), so nothing of the old app is left running or styled.
  - The about:blank and blob: tab cloaks work too: they show the OS (or the app on screen) inside that tab, and the panic key there covers the whole OS.
  - A reload, or Back and Forward, brings the app back. The panic key, a link back to XDS Global, closing the tab, or typing the address again ends it, so the next visit to `/` shows XDS Global.
  - If another app cannot be reached (for example while the server restarts), the one that is open stays open and says so. If the OS itself cannot be opened from the phrase, the page tries once more, then stays on XDS Global. It can never reload over and over.
  - **Behind Cloudflare:** Cloudflare's Web Analytics adds its own script to every page. The switch only ever runs the scripts the server marks as an app's own (`data-page-entry`), so that script is ignored. Counting it once made the phrase reload the page forever. The app's security policy blocks that script anyway, so turning off Web Analytics for this site in Cloudflare loses nothing. Also check **Caching > Browser Cache TTL** is set to "Respect Existing Headers": the live site was sending `sw.js` with a 4-hour cache that the app does not ask for.
  - **Speed:** about the same as before. From the phrase to the desktop took 0.58-0.74 s (0.58-0.80 s as a separate page), or 2.0-2.1 s with the boot animation on (Settings, Startup). Proxied sites load exactly as before. While the OS's styles load, the landing page is hidden: left on screen, it was laid out again under the OS's styles, which cost about 150 ms.
- Only a salted SHA-256 hash is shipped (`public/js/xds/gate-hash.js`). The phrase itself is not in any file the server sends.
- Change it with `npm run entry-phrase -- "YourPhrase"` (3 to 24 characters, case-sensitive).
- This is a convenience door, **not access control**. Anyone who knows the phrase gets in, the scripts the apps are made of are still public files, and a network operator can still see that your device talks to this server. Do not rely on it to hide anything, and follow the rules of any school or workplace network you use.
- The "a proxy does not guarantee anonymity" explanation lives inside the proxy: Browser menu, **About AWprox**.

## Cloud Gaming: now.gg games

The Cloud Gaming hub (`/cloud`, or the **Games** app in AWprox OS) lists 532 Android games from now.gg, in now.gg's own order and genres, with search, genre pages, favorites and recently played (both follow your account if sync is on).

- **Play** opens the game on a **screen** inside the hub: now.gg's page, loaded through the AWprox proxy, with Reload, **Fullscreen** (the screen fills the display; on iPhone, which has no fullscreen for pages, it fills the window) and Open in a browser tab. Press now.gg's own **Play in browser** button to start the game.
- The status next to the title only says what really happened: how long now.gg's page took to load, and **Streaming** once now.gg's video is actually playing. If now.gg cannot be reached through the proxy, the screen says so and offers Try again and Open on now.gg.
- **Only the game:** the screen hides now.gg's own page around the game (its header, ad columns and lists of other games), so the game fills it. now.gg's sign-in and other dialogs still show, and **Open in a browser tab** shows the whole page. If now.gg changes its page so the game cannot be found, the whole page shows instead (`public/js/games/player.js`).
- **Roblox:** now.gg no longer hosts the Roblox app itself (its page sends you to now.gg's front page), but it runs many single Roblox games (Brookhaven, Blox Fruits, Welcome to Bloxburg and others). They keep their own genre and are also listed under the **Roblox** genre; searching "roblox" finds them.
- **Add a game:** paste the link of any other now.gg game (now.gg has more than this list).
- **Install:** a game's page has **Install**. The game then shows under **Installed** in the hub, in Start and on the AWprox OS desktop, and opening it starts the Games window straight into play. Nothing is downloaded: the game still runs on now.gg's servers. To remove it, press **Uninstall** on the game's page or right-click its desktop icon and pick **Uninstall**. The list follows your account like favorites.
- **Settings > Games > Proxy engine for games:** Rammerhead (the default), Scramjet or Ultraviolet. In testing, a now.gg game streamed through Rammerhead and Scramjet; Ultraviolet stopped responding after Play. The AWprox engine is not offered here: the game page loads through it, but after Play no stream starts.
- While a game screen is open, ad blocking (below) is paused, because now.gg refuses to start a game when its ads are blocked ("Ad blocker detected").

**No guarantees.** The games run on now.gg's servers. Whether one starts depends on now.gg (sign-in, queues, regions, and its "Servers overloaded" message) and on the proxy. In automated testing here, now.gg's page loaded through Scramjet (its Play button appeared about 2 s after Play) and reached the same point as visiting now.gg directly, but now.gg answered "Servers overloaded" in both cases, so a running game stream was never seen in testing. Try it in your own browser.

**The list** comes from now.gg's public pages: its site-search list, its front page (trending and featured, with ratings) and its 16 game-genre pages. Apps from non-game categories are not included, and now.gg's Casino category is left out on purpose. `npm run build:catalog` refreshes it: covers and icons are downloaded once, shrunk to small WebP files in `public/img/games` (about 8 KB instead of up to 2 MB), and served from this server with a year of caching, so the hub never loads images from now.gg. `--web` also adds now.gg's 647 HTML5 web games (labelled Web).

## Rammerhead (the third engine)

Rammerhead ([binary-person/rammerhead](https://github.com/binary-person/rammerhead), used through Ruby Network's maintained build `@rubynetwork/rh`) rewrites pages **on the AWprox server** instead of in your browser. Pick it in Settings > Browser > Proxy engine, in Connect a server, or with `/awprox?engine=rammerhead`.

- It needs no service worker, so it also works where Scramjet and Ultraviolet cannot start, and it keeps logins well because cookies live on the server.
- Every Rammerhead page goes through this server. Each browser gets a session (`/newsession`); sessions are tied to the network that made them (`RAMMERHEAD_SESSION_IP_LOCK`), kept in `DATA_DIR/rammerhead/sessions` and removed after 3 days unused. Settings > Clear site data ends the session.
- It runs in its own process, because the package changes Node globally (it hides every crash). That process refuses private, loopback and reserved addresses, blocked ports and blocked hosts for every connection it makes, like Wisp and Bare (`PROXY_ALLOW_PRIVATE`, `PROXY_ALLOW_LOOPBACK`), and the visitor's AWprox sign-in cookie and address are never passed to websites. It restarts by itself if it stops.
- Its localStorage sync is turned off: in this build it causes a script error on every page. Sites keep their storage in the browser.
- The browser side speaks the same protocol as `@rubynetwork/rammerhead-browser` (also in `package.json`) but with timeouts and real errors, in `public/js/proxy/rammerhead.js`.
- Settings: `RAMMERHEAD_ENABLED` (default `true`), `RAMMERHEAD_JS_CACHE_MB` (rewritten-script cache on disk, default 256), `RAMMERHEAD_SESSION_IP_LOCK` (default `true`), `RAMMERHEAD_THREADS` (threads that rewrite scripts, default one less than the CPU cores, at most 4; `0` turns them off).
- **Speed.** Rammerhead rewrites every script a page loads before the browser may run it, and on its own does that on one CPU core (two of GitHub's bundles take about half a second each). Scripts are now rewritten in parallel on worker threads (`server/rammerhead-scripts.mjs`), with exactly the same result (a test compares them byte for byte); the threads start when Rammerhead is first used. Rewritten scripts are kept in memory as well as on disk, disk reads and writes no longer block, and address lookups are remembered for `PROXY_DNS_TTL`. Measured on GitHub on this machine: the median time a script waited on the server fell from about 210 ms to about 120 ms. The whole page time did not change measurably here, because on a direct HTTP/1.1 connection the browser opens only 6 connections to the server and Rammerhead sends every file as its own request (requests waited a median 1.2 s for a free connection). Behind Cloudflare or nginx with HTTP/2 that limit does not exist, so serve AWprox through one of them when using Rammerhead.
- **Faster pages.** Rammerhead's page script started every page and every frame with a *synchronous* request (for a storage sync that is turned off), which froze the page for a round trip; it is now served without it. Ad and tracker blocking (the same list and the same Settings switch as the other engines, passed to the server in a small cookie) answers ad requests at once and keeps ad frames, which each load Rammerhead's scripts again, from starting: wikiHow through Rammerhead fully loaded in 2.4 to 3.6 s instead of 4.7 to 6.9 s, with half the requests (69 instead of 139) and frames (6 instead of 13). Files a page asks this server for because Rammerhead missed rewriting them (Wikipedia's logo, for example) are now sent on to the real site in the same session instead of failing with this server's 404 (`server/rammerhead-pages.mjs`).

**Measured** (this machine, two visits each, seconds until the page finished loading):

| Site | Rammerhead | Scramjet |
| --- | --- | --- |
| example.com | 0.8 / 0.4 | 0.6 / 0.5 |
| Wikipedia article | 3.1 / 1.8 | 2.6 / 2.2 |
| BBC News | did not render (a script error from its rewriting) | 2.0 / 3.1 |
| GitHub repository page | 7.1 / 17.4 | 3.1 / 2.8 |

Since 2026-12-15 Rammerhead is the default engine for the browser and for games (the owner's choice). A now.gg game (Evad) streamed through it in testing: a live 1280x720 video for the whole minute measured. On a server with `RAMMERHEAD_ENABLED=false`, the browser and games use Scramjet instead.

## The AWprox engine (the fourth engine, made here)

AWprox's own engine (Settings > Browser > Proxy engine > **AWprox (made here)**). An address is `/ax/<the site's origin in base64url>/<path>?<query>`, so the site's name does not appear in the address and a page's relative links work with nothing rewritten.

- **Server** (`server/awx-engine.js`): fetches the page, drops the headers that would stop it inside AWprox (CSP, X-Frame-Options, COOP/COEP, HSTS, Clear-Site-Data), keeps redirects inside the engine and puts `/ax/cookies.js` and `/ax/rt.js` first in every HTML page (streamed, not buffered). A site's cookies are kept in the visitor's browser under AWprox names (`public/ax/cookies.js`, the same rules on the server and in the page): under that site's own path, or, for a cookie set for a whole domain (`Domain=`), for that domain and all its subdomains, so sign-ins that hop between subdomains work. AWprox's own cookies and the visitor's address (`X-Forwarded-For`, Cloudflare's `CF-*`) are never sent to a website. Destinations pass the same address guard as Rammerhead: no private, local or blocked addresses. Up to 256 requests per visitor at once; WebSockets share `PROXY_CONNECTIONS_PER_IP`.
- **Browser:** its own service worker (`public/ax/sw.js`, scope `/ax/`) sends every other request a page makes (other sites, and site-root addresses like `/api/x`) through the engine, and blocks ads with the same list as the other engines. `public/ax/rt.js` keeps links, forms, `window.open`, history, frames, workers and WebSockets inside the engine, and shows a page only its own site's cookies.
- **Page scripts are not rewritten.** That is why it starts pages quickly, and its main limit: a site that reads its own address (`location.host`, `location.pathname`) sees the AWprox address. When a page changes its own address in a way the page script did not catch (YouTube takes a clean `history.replaceState` from a new frame), the address is put back under the engine in place; before 2026-12-15 that reloaded YouTube over and over. YouTube now works on it: the home page loads and a video played in testing. If a site still misbehaves, use Rammerhead or Scramjet for it.
- **Clear proxy data** (Settings) signs you out of sites on AWprox too: it starts a new cookie generation, so every older AWprox cookie, HttpOnly ones included, stops being sent at once and is deleted the next time that site is visited.
- **Other limits:** cookies for a whole domain share a 6 KB budget (they go with every AWprox request); past it a new one is kept for its own site only. A site's own storage (`localStorage`, IndexedDB) lands in AWprox's own and is not removed by Clear proxy data. No Tor. now.gg games do not stream.

**Measured** (this machine, 2026-12-15, one visit each, seconds until the page finished loading, in the AWprox browser):

| Site | AWprox | Rammerhead | Scramjet |
| --- | --- | --- | --- |
| Wikipedia article | 1.9 | 2.5 | 1.7 |
| DuckDuckGo results | 1.7 | 3.3 | 2.3 |
| GitHub repository page | 2.1 | 7.8 | 36.3 |
| Discord home page | 18.7 | did not finish in 40 s | did not finish in 40 s |
| YouTube home page (re-measured after the reload fix) | 2.3 | 6.9 | 3.2 |

**Compare them yourself:** the browser's menu > Diagnostics > **Engine speed test** loads one page once in each engine (through the server you chose; not while Through Tor is on, since Rammerhead and AWprox would load it outside Tor) and shows the time until it finished loading and the title it reached. One try each, in a fixed order, so treat small differences as noise.

Reddit works on all three: it first shows its own short browser check, then the page. (A blank Reddit page in earlier tests came from the headless test browser's user agent, which Reddit refuses, not from the engines.)

No engine makes the site "unblocked" on its own: school and work filters block by domain name, so that depends on the address AWprox is reached at, not on the engine.

## Tor

AWprox can send browsing through the Tor network, so websites see a Tor exit instead of this server, and `.onion` sites open.

- **Setup:** set `TOR_SOCKS=npm` in `.env` and restart AWprox. Nothing to install on Linux: `npm install` already brought Tor (0.4.9.5, from the `kmp-tor.resource-exec-tor` packages, pinned in `package.json`). On start AWprox unpacks the build for this machine into `DATA_DIR/tor`, runs it on a free local port with its own empty settings file, and stops it with the server (Tor also quits by itself if the server dies). The first start takes about half a minute to reach the Tor network; the server log says when it has. Builds exist for Linux with glibc (Debian, Ubuntu and the Docker image; x86_64, ARM and others) and Windows. Empty, the default, turns Tor off.
- **Your own tor instead:** set `TOR_SOCKS` to its SOCKS port, for example `127.0.0.1:9050` after `sudo apt install tor`. Use this on macOS or Alpine (no build there), or to get Tor updates from your system before a newer `kmp-tor.resource-exec-tor` version is out.
- **Whose Tor build:** the npm packages are built by the kmp-tor-resource project (Matthew Nelson, Apache 2.0), not by the Tor Project or Debian. `package-lock.json` pins their exact contents. Tor updates come when that project publishes; bump both packages to the same new version then.
- **How it works:** a second Wisp address, `/tor/`, on the Wisp server that already runs (`server/tor.js`). Its connections go to Tor's SOCKS port and Tor looks up every name, so no name is looked up on this server and `.onion` names work.
- **In the browser:** open the connection panel (the engine chip at the end of the address bar) and turn on **Through Tor**. Every tab in every AWprox window then goes through Tor (open pages reload), and the chip starts with "Tor". When Tor cannot be used, the switch says why: sign in, not set up on this server, or not reachable right now.
- **Tor tabs:** with any engine, the menu has **New Tor tab** (the Tor tab itself runs on Scramjet). Only that tab goes through Tor; the other tabs stay as they are. A Tor tab is incognito (nothing from it is kept, and it is not reopened next time) and keeps your sign-ins, and links it opens in a new tab open as Tor tabs too. When Tor cannot be used, the tab says why and opens nothing.
- **Signed-in accounts only.** The server checks the sign-in on the connection itself; guests and signed-out browsers are refused. Tor connections count toward the same per-address limit as direct ones (`PROXY_CONNECTIONS_PER_IP`).
- **Never falls back to direct.** If Tor cannot be reached, pages sent through Tor fail; nothing goes out directly instead.
- **The same rules as direct browsing:** blocked ports and host names, and no private or local addresses. TCP only (Tor does not carry UDP).
- **Engines:** Scramjet and Ultraviolet. Not Rammerhead: it can only use an HTTP proxy, and Tor's HTTP port cannot carry plain-http sites or most `.onion` sites. Not AWprox either: it fetches pages from this server directly. With Tor on, a choice of Rammerhead or AWprox runs on Scramjet instead (so the default engine works with Tor).
- **"Is Tor working?"** The server asks `https://check.torproject.org/api/ip` through Tor at start and every 5 minutes (the `tor-request` package), and the browser shows the answer. A single request over Tor fails now and then (a circuit dies, or the PC just woke from sleep), so a failed check is tried twice more, 3 seconds apart, before Tor shows as not reachable; the log says "Tor is working again" when it recovers. That is the only thing `tor-request` does: one fixed address, never anything a user typed. It brings the old `request` library, so `npm audit` reports it and its helpers (form-data, qs, tough-cookie, uuid, ip); this is known and accepted.
- Tor is slower than direct browsing. It hides your address from websites, not your use of this site from your network.

## AI: free OpenRouter models

Set `OPENROUTER_API_KEY` in `.env` (see `.env.example`) and restart. The page then lists the free chat models your OpenRouter account can use at that moment. The number changes; when this was added it was 12, not 50.

- **The key never reaches the browser.** The server relays requests, checks the model against the free list, adds the key itself and streams the reply back. Anything that is not priced at zero is refused, so this key cannot spend credits through AWprox.
- **Limits:** a session is required (guests count), 12 requests a minute per user, two replies at a time, capped input and output size. Change them with `AI_REQUESTS_PER_MINUTE`, `AI_MAX_INPUT_CHARS` and `AI_MAX_OUTPUT_TOKENS`. OpenRouter also limits free models itself, so a busy model can answer 429; the page then suggests another one.
- **Busy models:** when a free model is busy, broken or silent, the server tries up to two other free models and the reply says which one answered. Failed tries count toward OpenRouter's per-minute limit, so a model that just failed is left alone for 30 seconds (`AI_BUSY_REST_SECONDS`). A silent model is swapped after 25 seconds (`AI_FIRST_WORD_SECONDS`).
- **If only a few models appear:** the settings at openrouter.ai/settings/privacy decide which free models the key can use. No free chat model has a zero data retention endpoint, so requiring it for a model group blocks that group's free models, and requiring it everywhere leaves none. Allowing them means those providers may keep what people send.
- **Screen sharing:** the screen button next to the message box shares a screen, window or tab (the browser asks which, and shows that it is sharing). While it is on, each message you send carries one picture of the screen (a JPEG at most 1280 px wide), and it only goes to models marked **images**: other models are refused before anything is sent. The picture travels like the message (AWprox server, OpenRouter, the company running the model) and is not kept in the chat, which only notes that a picture went with it. Press the button again, or the browser's own Stop sharing, to end it.
- **It does not use the proxy.** Messages go browser to AWprox server to OpenRouter and the model provider, not through Scramjet or Ultraviolet. Free models may keep what they are sent. Chats are kept in the browser, and in your account when account sync is on.
- Rotate the key at openrouter.ai if it was ever pasted somewhere public.

## Staff roles and the update log

Roles, lowest to highest: **user, admin, co-owner, owner**. No email is needed for any of them.

| Role | Can do |
| --- | --- |
| Admin | Suspend members, handle chat reports, write update-log posts and edit their own. |
| Co-owner | Everything an admin does, plus give or remove the admin role and edit or delete any update. |
| Owner | Everything, plus give or remove the co-owner role. |

- **Nobody can change or suspend someone of the same or higher rank, or change their own role.** Guests cannot hold roles.
- **Owners are made on the server only**, so nobody can claim the role through sign-up: `npm run set-role -- yourname owner`. If the account does not exist it is created with no email and a random password, printed once (or pass `--password`). The same command makes co-owners and admins, or sets someone back to `user`.
- Co-owners and owners can also change roles in `/admin` on the Users and Staff tabs. `ADMIN_API_KEY` still works and counts as owner level. (The old `ADMIN_EMAILS` setting is gone: it made anyone who signed up with a listed address an admin, without checking the address.)
- An account with no email cannot receive a password-reset email. A co-owner or owner can make a reset link for it in `/admin` (Users tab).
- A reset link opens XDS Global (`/#reset=...`). Open AWprox from there the usual way and it asks for the new password.

**Terminal.** Staff also get an `admin` command in the OS Terminal (members see "command not found", exactly as for any unknown command): `admin whoami`, `overview`, `users [text]`, `staff`, `ban <user> [hours] [reason]`, `unban <user>`, `role <user> <user|admin|coowner>`, `updates`, `post <type> "Title" "Details"`, `unpost <id>`, `server` (owner) and `panel`. Each one calls the same API as the Admin Panel, and the server checks your role every time.

**Staff panels.** Staff get an extra app in AWprox OS that ordinary members never see: **Owner Panel**, **Co-owner Panel** or **Admin Panel**, with its own colour and a menu that matches the role (it is the `/admin` console).

| Role | Menu |
| --- | --- |
| Admin | Overview, Users, Reports, Updates |
| Co-owner | Those, plus Staff and roles |
| Owner | Those, plus Server (runtime, feature switches, people and content counts) |

The app is pinned to the dock the first time a staff account signs in, and it appears or disappears as the signed-in role changes. The Server view is owner-only on the server too, is read-only, and only ever shows numbers and on/off flags, never keys. The menu only decides what is shown; the server checks the role on every request.

The **update log** is at `/updates` for everyone. Admins and above post from the Updates tab in `/admin`; you can edit or delete your own posts, and co-owners and owners can change any. A few starter entries are added the first time the server runs.

## Proxy speed and BareMux

**Connection: Direct or BareMux.** Every server (the built-in one and any you add under Connect a server) has a **Connection** choice, and Settings, Proxy has the default for servers that do not set their own:

- **Direct** gives Scramjet its own connection in each tab. Lowest per-request overhead for one tab.
- **BareMux (shared)** runs one connection in a shared worker used by every tab and window and by both engines, so extra tabs and windows reuse it instead of connecting again. If you change servers, the shared connection is repointed once for all tabs.
- **Ultraviolet always uses BareMux.** The setting only changes Scramjet.

**Transports.** Epoxy and libcurl both encrypt end to end over Wisp. On the benchmark below, Epoxy loaded a many-request page about 2.4 times faster than libcurl when the site was 80 ms away, so Epoxy is the default. Epoxy's HTTP/2 client cannot load some sites, though: YouTube's servers reset every request it makes (epoxy-transport 3.0.2 and 2.1.29, with any options). So a request that fails that way is sent again with libcurl, and that site stays on libcurl for the rest of the page (`public/js/proxy/fallback-transport.js`, for Scramjet and for Ultraviolet's BareMux connection). Other sites keep Epoxy's speed. libcurl is loaded only when a site first needs it.

**What was changed for speed:**

- **Speed cache (the biggest gain).** Responses made by a service worker never reach the browser's normal cache, so every proxied file was downloaded and rewritten again on every load. The worker now keeps the finished copy of scripts, styles, images and fonts, shared by every tab. It follows HTTP rules: pages, logins, API calls and anything marked private, no-store or varying by cookie are never kept; nothing is kept for more than a week; it is limited to 256 MB; and incognito tabs add nothing. Turn it off or clear it in Settings, Proxy.
- **Pre-compressed engines.** The big engine files are compressed once with Brotli and kept on disk (`PROXY_PRECOMPRESS`), instead of being gzipped for every visitor.
- Startup steps now overlap (service worker, engine files, transport code, server check) instead of running one after another, and the work starts the moment the page opens.
- A startup race in Ultraviolet is fixed: its first page request could hang forever (2 of 24 cold starts in testing, 0 of 40 after the fix). The likely cause is the shared connection being set up twice when the first requests arrive together, so it is now set up before any real request.
- The server tells the browser about every module a page needs up front (module preloading), so they download together instead of one level at a time.
- DNS: the proxy server tries IPv4 first (`PROXY_DNS_ORDER`), remembers addresses for 5 minutes (`PROXY_DNS_TTL`), and Node's lookup thread pool is raised from 4 to 32 so a page with many hosts does not queue lookups.
- Engine files are cached for an hour and refreshed in the background for a day, instead of being re-checked each time. Pages are re-checked on every visit. Scripts and styles are linked under a release address (`/v/<version>/js/...`, the version is a hash of those files), so in production they are kept for good and an update changes every address at once: a browser or Cloudflare can never mix files from two releases. A page left open across an update shows a **Reload** notice. Set `ASSET_VERSIONS=false` to turn this off.
- `deploy/nginx.conf`: keep-alive to the app (it was sending `Connection: close` on every request), TLS session reuse, and unbuffered, uncompressed `/wisp/` and `/bare/` locations. That file was not run through `nginx -t` here, so run `nginx -t` before reloading.
- **Ad and tracker blocking** (Settings > Proxy > Block ads and trackers, on by default). Requests from proxied pages to about 230 known ad-exchange, ad-server and cookie-sync domains are answered by the service worker at once, without touching the network. On now.gg's game page this cut the requests in the first 40 seconds from 2,275 to 209. Content sites, logins, payments and consent tools are not on the list. It pauses while a game screen is open (now.gg will not start games without its ads). Rammerhead applies the same list on the server (see the Rammerhead section).
- **Pre-compressed app files.** Every script, style and SVG in `public/` is compressed once with Brotli and gzip and answered from memory (`STATIC_PRECOMPRESS`, kept in `DATA_DIR/cache/static`), instead of being gzipped again for each visitor. Measured on this machine: the files of `/cloud` went from 211 KB to 194 KB and from 77 to 37 ms of server time, `/os` from 158 KB to 134 KB and 109 to 45 ms.
- **Cached in development mode too.** Scripts and styles are kept for good in every mode now, because their address changes whenever they do (in development the server notices an edited file within 2 seconds). A repeat visit to `/cloud` on a development server sends 3 requests instead of re-checking about 70 files.
- **Scramjet: its rewriter is built once per page.** Profiling showed Scramjet does its rewriting, and Epoxy its encryption, on the main thread of the page that shows the site, which the site needs too (on GitHub that thread was busy for all but 0.27 s of a 4.1 s load). Scramjet 2.1 also rebuilt its 583 KB WebAssembly rewriter on every single rewrite and threw it away (about 0.3 s per page). The server now serves `scramjet.js` with that one expression changed so it is built once (`server/proxy.js`, exact-text fix, skipped automatically if Scramjet changes; `PROXY_ENGINE_FIXES=false` serves the package file unchanged). Measured: wikiHow 3.1 s to 2.6 s (median of 4); GitHub, which is limited by how fast its 140 files pass through the proxy, did not change measurably. Epoxy now reads with a 64 KB buffer: the transport alone downloads 20% faster (53-65 instead of 44-52 MB/s), though through the whole Scramjet pipeline an 8 MB file stays around 27 MB/s. BareMux (which moves the transport off the page's thread) was measured again and was slower on wikiHow (4.5-6.6 s instead of 2.7 s), so Direct stays the default.
- **Ultraviolet: faster rewriting, same output.** Ultraviolet rewrites every script in the service worker, one at a time, so while one script is rewritten every other proxied file waits. Profiling showed more than half of that time went to the loop that visits each part of a script, which re-read every property up to three times and made a new function for every list. `uv.bundle.js` is now served with three exact-text fixes (`server/proxy.js`, skipped automatically if Ultraviolet changes, off with `PROXY_ENGINE_FIXES=false`):
  - a tighter version of that loop;
  - listeners called directly instead of through a general event emitter;
  - one shared connection to its cookie database instead of a new one before every request.

  Results:
  - **Scripts rewritten in Chrome:** 7 real ones (2 MB from wikiHow, GitHub and Wikipedia) took 345-360 ms instead of 769-849 ms.
  - **Service worker busy time per load:** wikiHow about 600 ms instead of 870-970 ms; GitHub 1.4 s instead of 3.1 s.
  - **Same output:** a test checks that the rewritten scripts and pages are byte-for-byte what the packaged Ultraviolet makes.
  - **Cookie lookups:** with 60 requests at once, 14 ms each instead of 32 ms (median).
  - **A bug fixed on the way:** with the old code, the first Ultraviolet request after **Clear site data** hung for more than 8 seconds, because leftover cookie connections held up the delete. It now answers in about 15 ms, with the cookies gone.
  - **Whole page loads:** wikiHow now loads in 3.9-4.0 s, against 3.1-6.1 s in plain Chrome on the same connection. GitHub varied from 4.4 to 11.8 s between runs with or without the fixes, too much to show a difference.
  - **Transport:** Ultraviolet's Epoxy (inside BareMux) now uses the same 64 KB read buffer as Scramjet's. An 8 MB download measured 49-63 MB/s instead of 40-54, and 34-37 instead of 31-34 with 80 ms of delay.
- **Speed cache: storing costs less.** Files are now handed to the cache as the browser's own copy instead of being copied through the worker's JavaScript. On GitHub the worker spent 86-90 ms storing files instead of 139-157 ms.
- **Only proxied requests wake the service worker.** It now tells Chrome (123 and newer) that only Scramjet's `/~/sj/` and Ultraviolet's `/service/` addresses need it. Everything else (the app's own pages, scripts and API calls, and all Rammerhead traffic) goes straight to the network instead of waiting for the worker to start or for it to finish rewriting another tab's files. Checked in Chrome: on `/os`, 71 of 71 requests now bypass the worker. Other browsers behave as before.
- **Faster site icons.** The browser fetches a site's icon (through the proxy) as soon as the page starts loading, shrinks it off the main thread, handles SVG icons (they always failed before), and redraws the tabs, bookmarks bar and new-tab page as soon as saved icons are read at start (before, they could stay as letters until something else redrew). The small PNG that is saved is now encoded off the main thread too. Before, that cost 28-48 ms in the middle of the first visit to every site; now it costs 2-3 ms.

**Measured on real websites** (Chrome on one Windows machine, Epoxy transport, median of 3 runs before and 5 runs after, in milliseconds; "before" is the previous version):

| Site and engine | First visit | Same page again | Same page, new tab |
| --- | --- | --- | --- |
| Wikipedia, Ultraviolet | 1634 to 1373 | 990 to 453 | 931 to 602 |
| Wikipedia, Scramjet | 1568 to 1435 | 1001 to 528 | 1364 to 930 |
| MDN, Ultraviolet | 867 to 638 | 335 to 201 | 492 to 349 |
| MDN, Scramjet | 1019 to 988 | 336 to 241 | 1087 to 511 |
| BBC, Ultraviolet | 2636 to 2382 | 757 to 559 | 2086 to 970 |
| BBC, Scramjet | 2932 to 2810 | 548 to 551 | 2675 to 1158 |
| Plain Chrome, no proxy (Wikipedia / MDN / BBC) | 655 / 392 / 2034 | 228 / 77 / 678 | 411 / 194 / 1178 |

So pages you have been to before load about 1.4 to 2.3 times faster in a new tab and up to 2.2 times faster when revisited, and first visits are 3 to 26% faster. A first visit is still slower than plain Chrome, because the proxy has to download and rewrite everything once. How much the cache helps depends on the site: only files the site marks as cacheable are kept. This was not compared against other proxies, and HTTP/2 through nginx was not measured.

**Measure it yourself:** `npm run bench:real` times real public websites through the proxy next to plain Chrome. `npm run bench:proxy` loads a local test site (45 resources plus an 8 MB file) through the real proxy in Chrome and prints, for each engine and transport, the cold start, a second tab, a repeat load, the time for one small request, and download speed. Options: `--latency 80` makes the test site behave as if it were 80 ms away, `--runs 5`, `--transports epoxy,libcurl`, `--prefs '{"proxy.connection":"baremux"}'`.

## Home messages and admin events

**Home messages.** A card on the OS desktop, the proxy new tab page and `/home` shows one note or photo from the staff. Click it for another at random. Any staff member can post from **Home messages** (or `admin msg "text"` in the Terminal). Photos are shrunk and their hidden location data is removed in the browser first; the server only accepts real PNG, JPEG, WebP or GIF files up to 4 MB. New posts appear for everyone right away. Five starter tips are added on a new install; delete them like any other message. The XDS Global landing page never shows any of this.

**Admin abuse.** Staff can run 25 live effects on every open page, or on one person: Disto, Earthquake, Dizzy, Spin, Upside down, Mirror, Shrink ray, Zoom pulse, Disco, Negative, Noir, Retro TV, Neon, Spotlight, Confetti, Snow, Rain, Meteors, Matrix, Fireworks, Bubbles, Emoji rain, DVD logo, Shout and Comic Sans.

**Holiday events.** Eight more for special days: New Year (Dec 31 to Jan 2), Valentine's Day (Feb 7 to 14), St. Patrick's Day (Mar 14 to 17), Pride Month (June), Fourth of July (Jul 1 to 4), Halloween (Oct 24 to 31), Thanksgiving (the week ending on the fourth Thursday of November) and Winter holidays (Dec 1 to 30). Admins and co-owners can run each one only during its season; the owner can run them all year. Dates follow the server's clock. They use the same safety rules: nothing flashes, and Epilepsy mode blocks them.

If an effect does not show on your own screen, the Admin Abuse panel says why: events are off in Site controls, Epilepsy mode is on for that device, or none of your pages is connected to live events.

| Role | Longest effect | Between effects | At once |
| --- | --- | --- | --- |
| Admin | 30 seconds | 15 seconds | 1 |
| Co-owner | 90 seconds | 5 seconds | 2 |
| Owner | 5 minutes | none | 4 |

Safety rules built in: every effect ends by itself; everyone gets them, including devices set to reduce motion; every viewer gets a **Stop** button and an **Epilepsy mode** button (also in Settings, Live events, and on the first step of the OS setup), and Epilepsy mode blocks every event on that device and turns off animations; anyone who had turned events off with the old switch is moved to Epilepsy mode; nothing strobes; sound is off unless the viewer turns it on, and is quiet and limited when on; the panic key clears everything instantly. You can only target people ranked below you. Every use is in the audit log.

**More staff tools**

| Tool | Who | What it does |
| --- | --- | --- |
| Broadcast | All staff | A banner on every open page, for 2 minutes to an hour |
| Manage (on Users) | All staff | Sign someone out everywhere, send a warning they must read, mute them in Messenger, keep private staff notes |
| Password reset link | Co-owner, owner | A one-time link, the way back in for accounts with no email |
| Audit log | Admins see their own; co-owners and owners see everyone's | Every staff action. The owner can export it as CSV |
| Site controls | Owner | Turn sign-ups, guests, AI, home messages and events on or off without a restart, or switch on **maintenance mode** (everyone but staff gets a "back soon" page and the proxy stops for them) |
| Admin apps | Owner | One place to open the Admin Panel, Co-owner Panel and every staff tool. In the OS each opens in its own window |

The Terminal has all of it too: type `admin` for the list (`admin abuse disto 20`, `admin say "text"`, `admin kick name`, `admin site maintenance on`, ...).

## Account sync (your data follows your account)

Sign in with a real account and your data is stored under that **account on the server**, not in one browser or tied to one network address. Sign in on another device and it is there. Settings: **Account, Sync across devices** shows each item, when it last synced, how much of your storage is used, **Sync now**, and **Delete server copy**.

| Syncs | Notes |
| --- | --- |
| Settings | Already synced through the account settings (unchanged). |
| Notes | Text notes in the Notes folder (small ones, up to 64 KB each). Edits, new notes, deletions and pinning all carry over. Other files do not sync. |
| Bookmarks | Browser bookmarks. |
| AI chats | Your saved AI conversations (newest first, up to about 500 KB). |
| Game library | Favorites, library, recently played and installed games. |
| Calculator | History and memory. |
| Tab cloak and panic key | Your cloak title and icon, and your panic key choices. |

- **Merging, not overwriting.** If two devices changed the same list, the lists are combined and, for a note or chat both edited, the newer one wins. If only one device changed something, the others simply take its copy, so a deletion on one device reaches the rest. The server rejects a stale write and hands back the current copy, so one device can never silently erase another's changes.
- **Guests do not sync.** Guest sessions are temporary. Create an account to keep data.
- **A different account in the same browser** is asked first: add this browser's data to the new account, use the new account's data instead, or do not sync. Nothing is shared until you choose.
- **Limits:** `SYNC_QUOTA_MB` (default 8) per account and `SYNC_MAX_ITEM_KB` (default 600) per item, set in `.env`. Syncing runs when a page opens, when you return to it, a few seconds after you change something, and about once a minute while it is open, so another device can take up to a minute to show a change.
- **Not synced:** other files, browsing history, saved passwords, and device-specific settings such as your proxy server choice. The server stores your synced data as readable text, so treat it like any other data on the server and do not put secrets in notes.

## App features

- **Notes:** search looks inside notes, not just titles; pin notes to keep them on top; duplicate a note.
- **Calculator:** a unit converter (length, mass, volume, speed, area, time, data, temperature).
- **AI:** rename chats and export a chat as Markdown.
- All of the above work offline on one device and sync when you are signed in.

## Site shortcuts

YouTube, Discord, TikTok, Instagram, Reddit, Spotify, Twitch, X, Google, Wikipedia and GitHub sit on the browser's new tab page (six to a row, with **Add** at the end) and on the AWprox OS desktop beside the apps. A click opens the site through the proxy: in the current tab, or on the desktop in a Browser window.

- Right-click a shortcut to rename, move or remove it; **Add** takes any web address. Settings > Browser > Site shortcuts, or the right-click menu, restores the built-in list.
- The list is a setting (`browser.shortcuts`), so it follows a signed-in account to other devices.
- The built-in sites' icons ship with AWprox (`public/img/sites`, about 26 KB in all), so they show at once and the browser never asks a site for its icon. `npm run build:site-icons` fetches them again (`scripts/build-site-icons.js`, needs Chrome or Edge). Sites you add get the icon captured through the proxy, like bookmarks.
- Some of these sites may not work fully through the proxy (logins, video and live features vary by site and engine); they were not each checked.

## Tab cloak and panic key

Settings, **Tab cloak**: change what this browser tab shows, on every page (the landing page, home, proxy browser, OS, games, AI, updates and admin).

- **Title:** any text, up to 80 characters. Leave it empty to keep each page's own title.
- **Icon:** pick a neutral built-in one (document, notes, book, calendar, chart, folder, mail, calculator, globe), upload a small image (about 100 KB or less), or give an https:// address. Only image addresses are accepted.
- **Address bar:** "Open in an about:blank tab" opens the current page inside a new tab whose address bar reads about:blank. "Open in a blob: tab" does the same in a tab whose address reads blob: followed by this site and a random code. A blob: tab can only be reloaded while the tab that opened it is still open: the browser forgets the page when that tab closes (the open blob: tab keeps working).
- It is applied before the page paints, and it is put back if a page rewrites its own title or icon. Turning it off restores the page. The choice is saved on this device and follows your account when account sync is on.

**Panic key** (same Settings section, off until you turn it on). One shortcut, default Alt+Shift+X, that you can change by clicking the shortcut and pressing new keys. A shortcut must include Ctrl, Alt or Meta (or be an F key), so it can never fire while you type. It does one of three things:

- **Hide the screen:** covers the page with a blank screen, pauses media, and swaps the real tab title and icon for your cloak, or a blank tab named "New Tab". Press the key again to come back.
- **Close the tab:** browsers only let a page close a tab that a page opened (such as the about:blank or blob: tab). Any other tab is blanked instead, never left showing.
- **Go to another page:** replaces the tab with an https:// address you choose (or about:blank).

It works from inside OS apps (the whole desktop goes blank, not just one window) and is attached to proxied pages in the AWprox browser. It cannot reach pages from other sites that are not running through AWprox, such as a site opened in its own tab. "Try it" in Settings hides the screen for three seconds so you can test it safely.

**What the cloak and panic key do not do:** they only change what is on your own screen. It does not hide your traffic, the proxy does not guarantee anonymity, and a school, workplace or network operator can still see which sites your device connects to. Browsers may also keep the real address in history. Follow the rules of any network you use. No real company logos or lookalike sites are included.

## Security notes

- Passwords use scrypt; sessions are server-side with HttpOnly cookies; state-changing requests are origin-checked; sign-in is rate-limited with lockout.
- The Wisp proxy blocks private and loopback addresses by default (`PROXY_ALLOW_PRIVATE`, `PROXY_ALLOW_LOOPBACK`) so it cannot be pointed at your internal network. Rammerhead's process applies the same rules to every connection it opens, checked after the name is looked up, and a Rammerhead session cannot be pointed at another proxy.
- **Proxied pages run on the same origin as the app.** A malicious site viewed through the proxy could try to read this origin's storage. For anything beyond personal use, serve the proxy from its own domain.
- Chat uploads are type-checked by content, size- and quota-limited, and served with safe headers.

## What has and has not been verified

Verified by automated tests in this repository (`npm test`): accounts and sessions, chat (messages, groups, permissions, attachments, calls signalling), the Messenger UI with two browsers including "Online now", Appear offline and a real WebRTC video call using fake devices, the XDS Global site (entry phrase and 71 activity/band combinations), the game hub (list, search, favorites, adding a game by link, the game screen with fullscreen and the engine choice, inside AWprox OS too), ad blocking and its pause, the pre-compressed files, Rammerhead (sessions, the network lock, refused private addresses, what websites are not told, and a page loading through it in Chrome), and the page routes.

**Not verified:** a now.gg game actually streaming. In automated tests now.gg's page loaded through Scramjet and reached the same point as a direct visit, but now.gg answered "Servers overloaded" in both cases. Whether a game starts depends on now.gg and on your network, so try the games you care about. now.gg through Rammerhead was not tested. TURN relays for calls were not tested either. AI screen sharing was tested in Chrome with a made-up screen and a stand-in for OpenRouter, not with a real model. `deploy/nginx.conf` has not been checked with `nginx -t` (no nginx on the development machine), and extra domains through a Cloudflare Tunnel were not tried on the live site; the app itself was tested answering on made-up domains. Call state is held per server instance.

## Data and trademarks

`public/js/games/nowgg-data.js` lists 532 now.gg games (names, genres, ratings where now.gg shows them, play links) gathered from now.gg's public pages, and `public/img/games` holds small copies of their icons and covers; regenerate both with `npm run build:catalog`. Game names, icons and covers belong to their publishers. The site icons in `public/img/sites` belong to their sites and are only used to link to them. This project does not distribute games: they run on now.gg. Use now.gg and other sites only in line with their terms of service and the rules of your network.
