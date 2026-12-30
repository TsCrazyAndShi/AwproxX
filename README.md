# AWprox X

A web OS you run yourself: a desktop in the browser, a proxy browser with its own engine (AWprox, straight from this server or through Tor), a Cloud Gaming hub of now.gg games, accounts, chat and calls.

**Only `/` can be visited.** Everything else runs inside the XDS Global page there, opened by the entry phrase. The apps below have names (used inside the OS and in its windows), but typing one into the address bar, or following a link to it from another site, shows **That page does not exist**.

| App | What it is |
| --- | --- |
| `/` | **XDS Global**, a Pre-K to Grade 12 practice site. Typing the entry phrase into its "First name" box opens AWprox OS in the same page (the address stays `/`). |
| AWprox OS | The desktop: a floating taskbar, Start with a search over everything, windows that snap, quick settings, desktop icons (apps, site shortcuts and games you add; a site shortcut opens as an app of its own, see Site shortcuts), and the apps Files, Browser, Terminal, Task Manager, Notes, Calculator, Games, Movies, Soundboard, AI, Messenger, Settings (see [The desktop](#the-desktop)). Phones get a phone layout (a bar at the top and a dock). App, file and folder icons are Fluent Emoji 3D pictures (MIT licence, see `public/img/apps/LICENSE.txt`), the typeface is Inter (OFL, `public/fonts/LICENSE.txt`); the rest of the artwork is original, with no Microsoft logos or wallpapers. It has no address at all (`/os` just leads to `/`). First run is an 8-step setup; there is a lock screen, a [startup console](docs/CONSOLE.md) (Esc or F2 while it starts) and a recovery mode (hold Shift while it starts, or offered after two failed starts). |
| AWprox home (`/home`) | A short boot animation, then an explainer (what a proxy is, how AWprox works, browser proxying vs cloud gaming, privacy and safety, setup, limits, FAQ) with buttons to every mode. Opened from the OS menu. |
| AWprox browser (`/awprox`) | The proxy browser. In the OS it is the **Browser** app. The first time its engine starts in a window, a boot screen shows the logo, a gliding bar and the real step the engine is on (Settings, Startup, Boot animation turns it off; Animations off, Low power and Epilepsy mode keep it still). If the proxy is not connected it shows a Connect the proxy panel. It accepts `?url=`. |
| Cloud Gaming (`/cloud`) | 760 games from now.gg (459 Android games and 301 web games), Roblox among them as one entry, with covers, genres, search and favorites. **Install** puts a game in Start and on the AWprox OS desktop, where it opens on a screen through the proxy, with fullscreen (the store itself has no Play button). Any other now.gg game can be added by its link. In the OS it is the **Games** app. |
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

Node.js 22.23.5 or newer (the current 22.x LTS; `.nvmrc` names it). After switching Node versions, run `npm ci` again so the database module (better-sqlite3) is rebuilt for the new version, or the server will not start. SQLite is used unless `DATABASE_URL` points at PostgreSQL or MySQL/MariaDB ([docs/DATABASE.md](docs/DATABASE.md)). `npm test` runs the test suite (browser tests need Chrome or Edge and are skipped without one).

Service workers, camera and microphone need **HTTPS or localhost**. For a real deployment see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): nginx (`npm run nginx` writes the configuration, `deploy/nginx/` has it for xdsglobal.com), a Cloudflare Tunnel, or Docker (`docker-compose.yml` with PostgreSQL and an optional coturn, `docker-compose.mysql.yml` with MySQL).

| Command | What it does |
| --- | --- |
| `npm run cli` | The server's console: settings with checks, network, Tor, I2P, packages, database, nginx ([docs/CONSOLE.md](docs/CONSOLE.md)) |
| `npm run db:check` | Tries the database and says in plain words what is wrong |
| `npm run test:databases` | The server tests on SQLite, PostgreSQL and MySQL/MariaDB, with the ones it finds here |
| `npm run nginx -- --check` | Tries the nginx configuration with the nginx on this computer |
| `npm run passcode -- <username>` | Sets an owner's passcode for the IDE ([docs/IDE.md](docs/IDE.md)) |
| `npm run languages` | What the interface's seven languages lack |

**On a server behind a Cloudflare Tunnel or nginx**, put these in `.env` and restart:

```ini
NODE_ENV=production
PUBLIC_URL=https://your-domain
APP_ORIGINS=https://your-domain
TRUST_PROXY=loopback
```

`TRUST_PROXY` says which proxy to believe about who each visitor is. `loopback`, the default, means a proxy on the same machine, such as a Cloudflare Tunnel, nginx or Caddy. If the proxy runs somewhere else, such as another machine or a Docker container, use `1`. With Cloudflare in front of nginx, use `2`, because there are two proxies. With a wrong value, every visitor looks like the same address, so they all share one set of sign-in, AI and connection limits. When that happens, the server log says once which value to set, and the owner's Server view shows it too. Without `NODE_ENV=production`, scripts and styles are still cached (their addresses change with every update), but other files are checked again on every visit and logs are plain text. With neither, sign-in cookies are not marked secure. Without `PUBLIC_URL`, password reset links point to localhost.

**Any number of domains.** Every domain that points at the server shows the same site under its own name. Nothing redirects to one main domain (the app never did; `deploy/nginx/any-domain.conf` answers every name too). To add a domain:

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
- **One page for everything.** `public/index.html` is the only page file. The server fills it in with XDS Global at `/` and with each app when the XDS page or an OS window asks for it (`server/views.js`). After the phrase, the OS runs in the XDS page itself, and the proxy works in it as usual (checked by test/one-page.test.js).
  - **No app can be visited directly** (see the table at the top): `/os` leads to `/`, and the other app addresses say the page does not exist. Nothing in the apps links to or loads `/os`: the **AWprox OS** buttons point at `/` and open the OS there.
  - Inside the OS, its menus and links to other apps (for example **AWprox home**) open in the same page. From XDS Global the app is swapped in without loading a page. Between two apps, the page reloads into the new one (still at `/`, no history entry), so nothing of the old app is left running or styled.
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

The Cloud Gaming hub (`/cloud`, or the **Games** app in AWprox OS) lists 760 games from now.gg (459 Android games and 301 HTML5 web games, labelled Web), in now.gg's own order and genres, with search, genre pages, favorites and recently played (both follow your account if sync is on).

- An installed game opens from Start or the desktop on a **screen** inside the hub: now.gg's page, loaded through the AWprox proxy, with Reload, **Fullscreen** (the screen fills the display; on iPhone, which has no fullscreen for pages, it fills the window). Press now.gg's own **Play in browser** button to start the game.
- The status next to the title only says what really happened: how long now.gg's page took to load, and **Streaming** once now.gg's video is actually playing. If now.gg cannot be reached through the proxy, the screen says so and offers Try again and Open on now.gg.
- **Only the game:** the screen hides now.gg's own page around the game (its header, ad columns and lists of other games), so the game fills it. This works for Android and web games alike. now.gg's sign-in and other dialogs still show. If now.gg changes its page so the game cannot be found, the whole page shows instead (`public/js/games/player.js`).
- **Roblox** is one entry, with the Roblox app icon, and opens now.gg's page for the Roblox app itself (`now.gg/apps/a/19900/b.html`, which says "Roblox will launch after the ad"; found with now.gg's own search box on 2026-12-19). now.gg's game list and genre pages leave that page out (its old Roblox page, `/apps/roblox-corporation/5349/roblox.html`, sends you to the front page), so the catalog builder reads it directly. now.gg's other Roblox pages each run the Roblox app inside one game; they are not listed any more: a link to one, or one you had installed, favorited or played, now leads to Roblox. That includes Brookhaven, which Roblox opened until 2026-12-19.
- **Add a game:** paste the link of any other now.gg game (now.gg has more than this list).
- **Install:** a game's page has **Install**. The game then shows under **Installed** in the hub, in Start and on the AWprox OS desktop, and opening it starts the Games window straight into play. Nothing is downloaded: the game still runs on now.gg's servers. To remove it, press **Uninstall** on the game's page or right-click its desktop icon and pick **Uninstall**. The list follows your account like favorites.
- **Games open through the AWprox engine**, the only engine since 2026-12-16. **Web games play:** Micro Racer loaded through it and showed its menu after Play, on the game screen (checked 2026-12-17; the other web games were not each checked). **Android games stream:** Roblox and Among Us were started on the game screen on 2026-12-23. Their picture ran about 7 seconds after opening, behind now.gg's advert, and then Roblox came up to its own sign-in and Among Us to its first dialog. Nobody signed in or played on, and the other games were not each tried. If one does not start, use **Open on now.gg**.
- While a game screen is open, ad blocking (below) is paused, because now.gg refuses to start a game when its ads are blocked ("Ad blocker detected").

**No guarantees.** The games come from now.gg: Android games run on its servers, web games are loaded from it. Whether one starts depends on now.gg (sign-in, queues, regions, and its "Servers overloaded" message) and on your connection: the picture comes as a video call (WebRTC), straight from now.gg to the browser, so a network that blocks those shows no game.

**The list** comes from now.gg's public pages: its site-search list, its front page (trending and featured, with ratings), its 16 game-genre pages and the page of its Roblox app (which the search list leaves out). Apps from non-game categories are not included, and now.gg's Casino category is left out on purpose. `npm run build:catalog` refreshes it: covers and icons are downloaded once, shrunk to small WebP files in `public/img/games` (about 8 KB instead of up to 2 MB), and served from this server with a year of caching, so the hub never loads images from now.gg. A rebuild keeps Roblox as one entry, read from now.gg's Roblox app page (`ROBLOX` in `scripts/build-catalog.js`); if that page stops working, the build stops and the list is left as it was, so saved Roblox keeps working. Web games are always included. **A game whose play link leads off now.gg is left out:** now.gg sends many of its web games (346 of 647 on 2026-12-17) and a few Android games to its now.us site, which refuses this server (every request gets 403, its front page too), and players reach now.gg only through this server, so those games could not load for anyone. Links now.gg no longer has are left out too. If more than half the games fail that check (now.gg down or changed), the build stops and leaves the list as it was.

## The AWprox engine

AWprox's own engine, and since 2026-12-16 the only one. It was rebuilt on 2026-12-22. An address is `/ax/~<the site's origin in base64url>/<path>?<query>`, so the site's name does not appear in it and a page's relative links work as they are.

- **Server** (`server/awx-engine.js`): fetches the page and drops the headers that would stop it inside AWprox (CSP, X-Frame-Options, COOP/COEP, HSTS, Clear-Site-Data). It changes the HTML while it streams through (`public/ax/html.js`), sends it compressed, keeps redirects inside the engine, and tries once more when a site closes an idle connection just as it is used. Websites see the requests of a page in a tab of its own, not of a frame. AWprox's own cookies and the visitor's address (`X-Forwarded-For`, Cloudflare's `CF-*`) are never sent to a website. Destinations pass the address guard (`server/net-guard.js`): no private, local or blocked addresses. Up to 256 requests per visitor at once; WebSockets share `PROXY_CONNECTIONS_PER_IP`.
- **Browser:** the engine's service worker (`public/ax/sw.js`) sends every request a page makes through the engine and blocks ads with the list in `public/sw-block.js`. `public/ax/rt.js` runs first in every page and keeps links, forms, popups, history, frames, workers and WebSockets inside the engine. What a service worker never sees (blank and sandboxed frames, popups a page writes itself, connection hints) gets a page rule that allows engine addresses only. More than 130 ways for a page to connect past AWprox are tested (`test/awx-leaks.test.js`); the one left open on purpose is calls (WebRTC), which work on direct pages as in any browser and connect by themselves.
- **Page scripts see the site's own address.** Browsers do not let a page pretend to be somewhere else, so the few places where a script reads its address or asks whether it is in a frame are pointed at stand-ins (`public/ax/script.js`, on the server, big files in a helper thread). The rest of every script stays byte for byte, and a script the engine cannot follow to its end is sent as it came. Checked on 2,035 real scripts (157 MB) with a full parser: apart from the stand-ins, each is the same program before and after. now.gg's pages keep their scripts untouched. Changed scripts stay in the server's memory (64 MB), so each is changed once for everybody, and a big one is not downloaded again while the site says it is the same file. What a site makes for one visitor is never kept, and Tor and I2P do not use that memory at all: a site could notice.
- **Every site has its own storage and cookies.** `localStorage`, IndexedDB, caches, broadcast channels and locks are kept under the site's name, and cookies follow the browser's rules for `Domain`, `Path` and `HttpOnly` (`public/ax/cookies.js`). A site that clears its storage clears only its own. WebSockets get the site's cookies too, and passwords a site asks for in the browser's own window are kept per site.
- **Speed**, measured on 2026-12-23 against the engine before the rebuild, over a simulated home line (40 ms, 50 Mbit/s), three visits each, medians. Coming back to a page until all of it is loaded: Wikipedia 0.4 s before, 0.3 s now; GitHub 1.6 and 0.7; Netflix 4.2 and 0.8; YouTube and Spotify about the same. On a first visit pages appear about as fast as before, but the last parts of GitHub, Netflix and YouTube came 0.8 to 1.8 s later. The very first visitor after a server start also waits up to a second longer on big sites, while their scripts are prepared.
- **Clear proxy data** (Settings) signs you out of sites on AWprox and removes what they stored.

### Websites on an address of their own (recommended)

Without this, websites run on AWprox's own address. A hostile website could then read AWprox's settings in the browser and act as the signed-in account. Set `PROXY_SUBDOMAIN=web` and every website opens at `web.<your address>` instead, where it can reach neither: that address serves nothing but the engine, and AWprox and the pages only talk by message.

1. Point the name at the same server. With a Cloudflare Tunnel: Zero Trust > Networks > Tunnels > your tunnel > Public Hostnames > Add: subdomain `web`, your domain, and the same service as the first one. With nginx: a DNS record and a certificate for `web.<your domain>`.
2. Put `PROXY_SUBDOMAIN=web` in `.env` and restart.

Everyone signs in to their websites once more after the switch, because the browser keeps sign-ins per address. `localhost` and plain IP addresses always keep one address.

### Limits

- All websites share one address (AWprox's or `web.`). They do not get in each other's way, but a hostile website open in the same browser could, on purpose, reach another website's page or show a false address in the bar. Do not use AWprox for banking, and use the Tor Browser when your safety depends on it.
- Bot checks see this server, and some can tell a proxy from a browser. Tested on 2026-12-22: CNN and Amazon refused AWprox but let a plain browser on the same machine in; Google searches ("too many requests"), eBay, npm and Stack Overflow showed their check to the plain browser too. AWprox does not try to get around them: it shows what the site said.
- Not changed: code in strings that a page runs with `eval`.
- PDFs: Chrome shows none inside a frame like AWprox's tabs, so a PDF opened in a tab is saved instead, and listed under Downloads. One that is part of a page stays blank.
- Off for websites, because the browser would ask the site directly: "Continue with Google" bubbles (FedCM), passkeys, the browser's payment sheet, and service workers of their own.
- Cookies for a whole domain share a 6 KB budget, because they go along with every AWprox request.
- The engine does not make a site "unblocked" on its own: school and work filters block by domain name, so that depends on the address AWprox is reached at.

## Tor

AWprox can send browsing through the Tor network, so websites see a Tor exit instead of this server, and `.onion` sites open.

- **Setup:** set `TOR_SOCKS=npm` in `.env` and restart AWprox. Nothing to install on Linux: `npm install` already brought Tor (0.4.9.5, from the `kmp-tor.resource-exec-tor` packages, pinned in `package.json`). On start AWprox unpacks the build for this machine into `DATA_DIR/tor`, runs it on a free local port with its own empty settings file, and stops it with the server (Tor also quits by itself if the server dies). The first start takes about half a minute to reach the Tor network; the server log says when it has. Builds exist for Linux with glibc (Debian, Ubuntu and the Docker image; x86_64, ARM and others) and Windows. Empty, the default, turns Tor off.
- **Your own tor instead:** set `TOR_SOCKS` to its SOCKS port, for example `127.0.0.1:9050` after `sudo apt install tor`. Use this on macOS or Alpine (no build there), or to get Tor updates from your system before a newer `kmp-tor.resource-exec-tor` version is out.
- **Whose Tor build:** the npm packages are built by the kmp-tor-resource project (Matthew Nelson, Apache 2.0), not by the Tor Project or Debian. `package-lock.json` pins their exact contents. Tor updates come when that project publishes; bump both packages to the same new version then.
- **How it works:** the AWprox engine's second address space, `/axt/` (`server/awx-engine.js` with `server/tor.js`): the same engine, but every connection goes to Tor's SOCKS port and Tor looks up every name, so no name is looked up on this server and `.onion` names work. Cookies of Tor pages are kept under `/axt/`, apart from those of direct pages.
- **In the browser:** open the connection panel (the status chip at the end of the address bar) and turn on **Through Tor**. Every tab in every AWprox window then goes through Tor (open pages reload), and the chip starts with "Tor". When Tor cannot be used, the switch says why: sign in, not set up on this server, or not reachable right now.
- **Tor tabs:** the menu has **New Tor tab**. Only that tab goes through Tor; the other tabs stay as they are. A Tor tab is incognito (nothing from it is kept, and it is not reopened next time) and keeps your sign-ins, and links it opens in a new tab open as Tor tabs too. When Tor cannot be used, the tab says why and opens nothing.
- **Signed-in accounts only.** The server checks the sign-in on every request and connection; guests and signed-out browsers are refused. Tor connections count toward the same per-address limit as direct ones (`PROXY_CONNECTIONS_PER_IP`).
- **Never falls back to direct.** If Tor cannot be reached, pages sent through Tor fail; nothing goes out directly instead. Nor may a page in a Tor tab connect by itself: the same 130 ways are tested there, and calls (WebRTC), which would show your address, are off. Chrome from version 152 on is also told to refuse everything but AWprox by itself (the `Connection-Allowlist` header). Other browsers may not have that second lock, so there it rests on the engine alone. Embedded documents (`<object>`, `<embed>`) stay empty in Tor tabs. The same goes for I2P. **All this needs websites on an address of their own** (above): on one shared address a hostile page can reach AWprox's own page, and through it make a call that shows your address.
- **The same rules as direct browsing:** blocked ports and host names, and no private or local addresses. Local names (`localhost`, `*.local`) are refused by name too, since a name sent to Tor is not looked up here: Tor would refuse them itself and log "Rejecting SOCKS request for anonymous connection to private address". TCP only (Tor does not carry UDP).
- **"Is Tor working?"** The server asks `https://check.torproject.org/api/ip` through Tor at start and every 5 minutes, and the browser shows the answer. A single request over Tor fails now and then (a circuit dies, or the PC just woke from sleep), so a failed check is tried twice more, 3 seconds apart, before Tor shows as not reachable; the log says "Tor is working again" when it recovers. It is one fixed address, never anything a user typed.
- Tor is slower than direct browsing. It hides your address from websites, not your use of this site from your network.

## I2P

AWprox can also send browsing through the I2P network: `.i2p` sites open, and other websites through a way out of it.

- **Setup on Windows:** `I2P_SAM=npm` (as in `.env.example`). No npm package ships an I2P router (unlike Tor), so AWprox downloads the official i2pd build itself the first time it starts (`server/i2p-process.js`, about 5 MB from i2pd's GitHub release), checks it against the SHA-512 the i2pd team publishes, and unpacks it into `data/i2pd/bin`. It runs with its own data in `data/i2pd/data` and only its SAM bridge open, on free local ports: no web console, HTTP or SOCKS proxy, UPnP or transit traffic for others. AWprox restarts it if it stops and stops it on shutdown; one left running by a killed server is stopped at the next start. Joining the I2P network takes a few minutes after the first start.
- **Setup on Linux:** i2pd has no ready-made Linux build to download, so install it (`sudo apt install i2pd`, SAM is on at `127.0.0.1:7656` by default) and set `I2P_SAM=127.0.0.1:7656`. Any router you run yourself works the same way; with Java I2P, turn on the SAM application bridge first. Empty turns I2P off.
- **When an antivirus removes i2pd** (Microsoft Defender has called it `Trojan:Win32/Kepavll!rfn`): AWprox says so in its log and leaves I2P off. Another way on Windows is [Java I2P](https://geti2p.net/en/download): install it, start **SAM application bridge** at `http://127.0.0.1:7657/configclients` (tick "Run at Startup" too), then set `I2P_SAM=127.0.0.1:7656` and restart AWprox.
- **How it works:** the AWprox engine's third address space, `/axi/` (`server/awx-engine.js` with `server/i2p.js`), through the `@diva.exchange/i2p-sam` package (pinned in `package.json`). `.i2p` names go to the router as names. Nothing is looked up on this server, and cookies of I2P pages are kept under `/axi/`.
- **Ordinary websites** are not in I2P, so they are reached by the first way out that answers (`I2P_OUTPROXY`, in this order): the out-proxies `exit.stormycloud.i2p` (I2P's own default) and `purokishi.i2p`, as HTTP CONNECT tunnels, then **Tor**, when this server has it. The two are asked for by address, because a router that has just been installed knows no names yet. The connection panel says which way is in use. Never straight: with no way out they do not open. `I2P_OUTPROXY=none` leaves only `.i2p` sites.
- **Names of the other network:** `.onion` sites open in I2P mode too, through Tor, and `.i2p` sites in Tor mode, through I2P, when the server has both. Without either, nobody else is asked about such a name.
- **Speed:** all connections share one I2P session, whose tunnels are built when AWprox starts (seconds to minutes). After that a connection takes a few seconds, so pages are slower than straight ones. The session asks for the keys and encryption of today (Ed25519; ML-KEM with X25519, or X25519 for older routers); without that a router takes those of 2003, which out-proxies do not speak.
- **In the browser:** open the connection panel and turn on **Through I2P**. Every tab then goes through I2P, and the chip starts with "I2P". When I2P cannot be used, the switch says why.
- **The same terms as Tor:** signed-in accounts only (checked on every request and connection), never falls back to direct, the same destination rules, and the same per-address limits.
- **"Is I2P working?"** The server asks at start and every 5 minutes (every minute while it fails, since a router that just started needs a few minutes to join the network): does the router build tunnels, and which out-proxy answers? The browser shows the answer.
- Out-proxies are run by volunteers: few, slow, and sometimes down. `.i2p` sites do not need one.

## AI: free OpenRouter models

Set `OPENROUTER_API_KEY` in `.env` (see `.env.example`) and restart. The page then lists the free chat models your OpenRouter account can use at that moment. The number changes; when this was added it was 12, not 50.

- **The key never reaches the browser.** The server relays requests, checks the model against the free list, adds the key itself and streams the reply back. Anything that is not priced at zero is refused, so this key cannot spend credits through AWprox.
- **Limits:** a session is required (guests count), 12 requests a minute per user, two replies at a time, capped input and output size. Change them with `AI_REQUESTS_PER_MINUTE`, `AI_MAX_INPUT_CHARS` and `AI_MAX_OUTPUT_TOKENS`. OpenRouter also limits free models itself, so a busy model can answer 429; the page then suggests another one.
- **Busy models:** when a free model is busy, broken or silent, the server tries up to two other free models and the reply says which one answered. Failed tries count toward OpenRouter's per-minute limit, so a model that just failed is left alone for 30 seconds (`AI_BUSY_REST_SECONDS`). A silent model is swapped after 25 seconds (`AI_FIRST_WORD_SECONDS`).
- **If only a few models appear:** the settings at openrouter.ai/settings/privacy decide which free models the key can use. No free chat model has a zero data retention endpoint, so requiring it for a model group blocks that group's free models, and requiring it everywhere leaves none. Allowing them means those providers may keep what people send.
- **Screen sharing:** the screen button next to the message box shares a screen, window or tab (the browser asks which, and shows that it is sharing). While it is on, each message you send carries one picture of the screen (a JPEG at most 1280 px wide), and it only goes to models marked **images**: other models are refused before anything is sent. The picture travels like the message (AWprox server, OpenRouter, the company running the model) and is not kept in the chat, which only notes that a picture went with it. Press the button again, or the browser's own Stop sharing, to end it.
- **It does not use the proxy.** Messages go browser to AWprox server to OpenRouter and the model provider, not through the proxy. Free models may keep what they are sent. Chats are kept in the browser, and in your account when account sync is on.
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
- Co-owners and owners can also change roles in `/admin` on the Users and Staff tabs. `ADMIN_API_KEY` still works and counts as owner level (see [Admin API](#admin-api)). (The old `ADMIN_EMAILS` setting is gone: it made anyone who signed up with a listed address an admin, without checking the address.)
- An account with no email cannot receive a password-reset email. A co-owner or owner can make a reset link for it in `/admin` (Users tab).
- A reset link opens XDS Global (`/#reset=...`). Open AWprox from there the usual way and it asks for the new password.

**Name tags.** Next to people's names in Messenger (chat list, chat header, group messages, people search, group members, incoming calls) and on your own account card in Settings: **Owner**, **Co-owner** or **Admin** in the staff panel's colours, and **OG** for accounts made while the app version (`version` in `package.json`) is 1.0.0 to 1.1.0. Members get no role tag, and guests get no tags. The OG mark is saved on each account when it is made (every account from before the tags existed has it), so raising the version past 1.1.0 ends OG for new sign-ups only. The About app's version number is a separate constant (`public/js/os/apps/about.js`): raise both together.

**Terminal.** Staff also get an `admin` command in the OS Terminal (members see "command not found", exactly as for any unknown command): `admin whoami`, `overview`, `users [text]`, `staff`, `ban <user> [hours] [reason]`, `unban <user>`, `role <user> <user|admin|coowner>`, `updates`, `post <type> "Title" "Details"`, `unpost <id>`, `server` (owner) and `panel`. Each one calls the same API as the Admin Panel, and the server checks your role every time.

**Staff panels.** Staff get an extra app in AWprox OS that ordinary members never see: **Owner Panel**, **Co-owner Panel** or **Admin Panel**, with its own colour and a menu that matches the role (it is the `/admin` console).

| Role | Menu |
| --- | --- |
| Admin | Overview, Users, Reports, Updates |
| Co-owner | Those, plus Staff and roles |
| Owner | Those, plus API keys and Server (runtime, feature switches, people and content counts) |

The app is pinned to the dock the first time a staff account signs in, and it appears or disappears as the signed-in role changes. The Server view is owner-only on the server too, is read-only, and only ever shows numbers and on/off flags, never keys. The menu only decides what is shown; the server checks the role on every request.

The **update log** is at `/updates` for everyone. Admins and above post from the Updates tab in `/admin`; you can edit or delete your own posts, and co-owners and owners can change any. A few starter entries are added the first time the server runs.

## Speed

- The server tells the browser about every module a page needs up front (module preloading), so they download together instead of one level at a time.
- DNS: the proxy server remembers addresses for 5 minutes (`PROXY_DNS_TTL`), and Node's lookup thread pool is raised from 4 to 32 (`UV_THREADPOOL_SIZE`) so a page with many hosts does not queue lookups. Requests for one name at the same moment share one lookup, a busy name server is asked once more, and while a lookup fails the last known address counts.
- **Files for everybody** (`server/awx-shared.js`). Public files of websites (scripts, styles, pictures, fonts) stay in the server's memory (96 MB) for as long as the site's own `Cache-Control` says, and people who ask for the same one at the same moment share one download. Measured on 2026-12-24 with ten people opening GitHub's front page at once (medians of three runs, old and new in turn): everybody had its files after 1.3 seconds instead of 7.0, and after 0.6 instead of 5.3 once somebody had opened the page before, with 117 requests to GitHub instead of 900. Never shared: pages, whatever a site marks as private or not to be stored, sets a cookie with or chooses by one, what it sends to a visitor who has cookies there (unless it says that the file is public and never changes), and everything through Tor or I2P.
- **Connections to websites are used again.** A page's files share about 16 connections to a site and wait at most half a second for one, instead of opening one each. That makes half as many new connections (GitHub's page of the Node project: 44 instead of 92). For a single visitor it is not faster: GitHub's 90 files were there after 1.1 seconds before and after (2026-12-24, medians of seven runs).
- For one visitor on a fast line a first visit still takes about 1.5 to 2 times as long as without AWprox. Most of that is the browser's own work, so there is no "10x" left to win there.
- Pages are re-checked on every visit. Scripts and styles are linked under a release address (`/v/<version>/js/...`, the version is a hash of those files), so in production they are kept for good and an update changes every address at once: a browser or Cloudflare can never mix files from two releases. A page left open across an update shows a **Reload** notice. Set `ASSET_VERSIONS=false` to turn this off.
- `deploy/nginx/`: keep-alive to the app, TLS session reuse, HTTP/2, and unbuffered `/ax/`, `/axt/` and `/axi/` locations for the engine. `test/nginx.test.js` puts the real nginx in front of AWprox wherever it is installed (last with 1.30.9).
- **Ad and tracker blocking** (Settings > Proxy > Block ads and trackers, on by default). Requests from proxied pages to about 230 known ad-exchange, ad-server and cookie-sync domains are answered by the service worker at once, without touching the network. On now.gg's game page this cut the requests in the first 40 seconds from 2,275 to 209. Content sites, logins, payments and consent tools are not on the list. It pauses while a game screen is open (now.gg will not start games without its ads).
- **Pre-compressed app files.** Every script, style and SVG in `public/` is compressed once with Brotli and gzip and answered from memory (`STATIC_PRECOMPRESS`, kept in `DATA_DIR/cache/static`), instead of being gzipped again for each visitor. Measured on this machine: the files of `/cloud` went from 211 KB to 194 KB and from 77 to 37 ms of server time, `/os` from 158 KB to 134 KB and 109 to 45 ms.
- **Cached in development mode too.** Scripts and styles are kept for good in every mode now, because their address changes whenever they do (in development the server notices an edited file within 2 seconds). A repeat visit to `/cloud` on a development server sends 3 requests instead of re-checking about 70 files.
- **Faster site icons.** The browser fetches a site's icon (through the proxy) as soon as the page starts loading, shrinks it off the main thread, handles SVG icons (they always failed before), and redraws the tabs, bookmarks bar and new-tab page as soon as saved icons are read at start (before, they could stay as letters until something else redrew). The small PNG that is saved is now encoded off the main thread too. Before, that cost 28-48 ms in the middle of the first visit to every site; now it costs 2-3 ms.

## When something goes wrong on the way

- **A connection that breaks.** Websites close connections they kept open, and sometimes just as the next request arrives. The server then asks once more on a new connection. A form is only sent again when a kept connection breaks within a second, because the site was just closing it, as browsers do. In every other case it may have arrived, so the error is shown instead. A script that breaks off halfway is fetched once more too.
- **A connection that never comes about.** When a website has not answered the first attempt after 4 seconds, a second one is made; the first can get lost on the way, and Windows takes about 21 seconds to notice.
- **The visitor's own line** (a school's Wi-Fi, a tunnel that starts again). The engine's worker in the browser asks for pages and files up to twice more, after 0.4 and 1.5 seconds. Forms are never repeated there.
- **A whole school behind one address.** One internet address may have 2,048 requests on the way at once, and 300 open WebSockets of websites (`PROXY_CONNECTIONS_PER_IP`).
- **An error nobody expected** is written to the log, and the server keeps running for everybody else.
- The server keeps idle connections open for 100 seconds, longer than Cloudflare's tunnel does (90). The other way round, a request can meet a connection that is just closing.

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
| Site controls | Owner | Turn sign-ups, guests, AI, home messages and events on or off without a restart, or switch on **maintenance mode** (everyone but staff gets a "Back soon" page instead of AWprox and the proxy stops for them; XDS Global stays as it is) |
| API keys | Owner | Keys for bots and scripts, and the list of every command (see [Admin API](#admin-api)) |
| Admin apps | Owner | One place to open the Admin Panel, Co-owner Panel and every staff tool. In the OS each opens in its own window |

The Terminal has most of it too (not reports, user tags, API keys, password reset links, staff notes and the CSV file): type `admin` for the list (`admin abuse disto 20`, `admin say "text"`, `admin kick name`, `admin site maintenance on`, ...).

## Admin API

A bot or a script can do what staff do in the panels: suspend people, post updates and home messages, start events, read the audit log and so on. Every command is an address under `/api/admin` that takes and answers JSON (only `/messages/photo` takes the picture itself, and `/audit.csv` answers CSV).

1. Open **Owner Panel, API keys**, name the key after what will use it ("Discord bot") and give it a rank: Admin or Co-owner.
2. Copy the key. It is shown only once, because the server keeps just a fingerprint (hash) of it.
3. Send it as the `x-admin-key` header:

```js
await fetch('https://your-site.example/api/admin/announce', {
  method: 'POST',
  headers: { 'x-admin-key': 'YOUR_KEY', 'content-type': 'application/json' },
  body: JSON.stringify({ text: 'Back in five minutes', tone: 'info', minutes: 5 }),
});
```

The same page lists every command with the rank it needs, an example in JavaScript, PowerShell or curl, and a **Run** button that shows the answer. Run does it for real, so try big things on a test copy first.

- **A key has the limits of its rank**, the same ones as a person: it cannot touch people of the same or a higher rank, and its events have the same time limits. The audit log shows its name and marks it as an API key.
- **Switch off** stops a key at once and for good. A key also stops while the owner who made it is not an owner. A new password does not stop it.
- Commands marked **Owner** (site controls, server, tags, keys) refuse every key made here. A script can run them with `ADMIN_API_KEY` from `.env`, which counts as the owner. Make that one long and random: a person chooses it, so 8 wrong tries from one address block it there for up to 15 minutes. If it ever gets out, change it and look through **Staff and roles** and **API keys**: what was made with it stays.
- Keep keys in a bot, on a server or in a private script. Browsers do not let the web pages of other sites use the API, except the sites in `APP_ORIGINS`.

## Account sync (your data follows your account)

Sign in with a real account and your data is stored under that **account on the server**, not in one browser or tied to one network address. Sign in on another device and it is there. Settings: **Account, Sync across devices** shows each item, when it last synced, how much of your storage is used, **Sync now**, and **Delete server copy**.

| Syncs | Notes |
| --- | --- |
| Settings | Theme, wallpaper, taskbar and pinned apps, site shortcuts and every other setting not marked for one device. For each setting the latest change wins, so a new device takes your account's settings instead of overwriting them with its own defaults. |
| Notes and text files | Notes and other text files in any folder (Desktop, Documents and the rest), into the same folders on every device, up to 64 KB each and about 450 KB in all, newest first. Edits, new files, moves, renames, deletions and pinning carry over. A text file too big to sync stays on its device, and other devices keep their own copy of it. |
| Bookmarks | Browser bookmarks. |
| AI chats | Your saved AI conversations (newest first, up to about 500 KB). |
| Game library | Favorites, library, recently played and installed games (installed games show on the desktop of every device, without opening Games first). |
| Calculator | History and memory. |
| Tab cloak and panic key | Your cloak title and icon, and your panic key choices. |

- **Merging, not overwriting.** If two devices changed the same list, the lists are combined and, for a note or chat both edited, the newer one wins. If only one device changed something, the others simply take its copy, so a deletion on one device reaches the rest. The server rejects a stale write and hands back the current copy, so one device can never silently erase another's changes.
- **Guests do not sync.** Guest sessions are temporary. Create an account to keep data.
- **A different account in the same browser** is asked first: add this browser's data to the new account, use the new account's data instead, or do not sync. Nothing is shared until you choose.
- **Limits:** `SYNC_QUOTA_MB` (default 8) per account and `SYNC_MAX_ITEM_KB` (default 600) per item, set in `.env`. Syncing runs when a page opens, when you return to it, a few seconds after you change something, and about once a minute while it is open, so another device can take up to a minute to show a change.
- **Not synced (kept on each device):** pictures and other files that are not text, an uploaded wallpaper picture (other devices show the default wallpaper), the lock-screen PIN and device name, open windows and browser tabs, browsing history, the downloads list, Terminal history, and settings marked for one device, such as the connection (Tor) choice. The server stores your synced data as readable text, so treat it like any other data on the server and do not put secrets in notes.

## The desktop

- **Taskbar:** floats over the wallpaper and docks to the edge while a window is maximized (or always: Settings > Taskbar and desktop, with its size, side and auto-hide). Drag its buttons to another place; rest on one to see the app's windows.
- **Start:** pinned apps, sites, your games, recent files, every app from A to Z. Typing searches apps, settings, files, actions and the web, and works out sums.
- **Windows:** drag to an edge for a half, near a corner for a quarter, to the top for the whole desktop; rest on the maximize button for more layouts. After a snap the other windows are offered for the free side. The title bar's menu keeps a window on top, or moves and resizes it with the arrow keys. Snapped and maximized windows come back as they were after a restart.
- **Quick settings, notifications and a calendar** at the right end. Every tile shows how things really are, and says why when it cannot be used.
- **Setup:** eight steps, each with a live picture of what it changes. **Wallpapers:** six new ones drawn in code, some with a day and a night version, and your own pictures.
- **Settings:** in groups, with a first page, a search that forgives a typo, and a layout for narrow windows.
- **Files:** sortable columns, search below a folder, cut, copy and paste (also on the desktop), details with a preview, and a viewer window for pictures, sounds, videos and PDFs.
- **Browser:** drag, pin and reopen tabs, search among them, and a box behind the lock that says how a site is reached and whether its encryption is ready for quantum computers.

| Keys | |
| --- | --- |
| Alt+Space, Alt+A, Alt+N | Start, quick settings, notifications |
| Alt+\`, Alt+O, Alt+D | Switch windows, all windows at a glance, show the desktop |
| Alt+arrows, Alt+Z | Snap, maximize, minimize; the menu of layouts |
| Alt+F, Alt+M, Alt+W | Maximize, minimize, close |
| Alt+1 to 9, Alt+L, Alt+/ | Taskbar apps, lock, the whole list |
| Alt+T, Alt+Shift+T, Alt+Shift+A | Browser: new tab, reopen a tab, search tabs |

## Languages

AWprox OS speaks English, German, French, Spanish, Portuguese (Brazil), Italian, Dutch and Japanese: Settings > Appearance > Language and region, or the first step of the setup. *Match my browser* takes the browser's language when AWprox has it. Dates, numbers and the clock follow the region (the clock until you choose one), and Start, Settings and Files search in the chosen language as well as in English.

- Every text in the code is English. `public/js/core/i18n.js` exchanges it on its way to the screen with the dictionary in `public/js/lang/`, so no call has to know about languages. What people wrote themselves (messages, names, files, pages) stays as it is: `THEIRS` in that file lists where it is, `translate="no"` marks single places. In a sentence the slot says it: `{}` stays (a person, a file), `{~}` is exchanged too (an app, a role, an error), `{#}` is a number; `scripts/languages.js` tells them apart by the code that fills them (`OURS`).
- `npm run languages` reads the code and says which texts a language lacks; `-- --list de` lists them, `-- --add de file.json` puts translations in. A test fails when a language lacks more than 2 of 100.
- The translations were made by a language model and looked at on the main screens, not checked by native speakers.
- Still English on purpose: the terminals and consoles, names of games, sounds and screen effects, messages from the staff, websites, XDS Global and the Chromebook-style screen.

## The owner's IDE

Owners have an IDE in AWprox OS: the server's files, a search, an editor, terminals and a restart. It always asks for the owner's passcode, which is set in the server's own terminal, and needs websites on an address of their own. [docs/IDE.md](docs/IDE.md) has the rules and the reasons.

## App features

- **Notes:** search looks inside notes, not just titles; pin notes to keep them on top; duplicate a note.
- **Calculator:** a unit converter (length, mass, volume, speed, area, time, data, temperature).
- **Terminal:** pipes (`ls | sort -r`), `>` and `>>` to a file from any command, `&&` (stops after a failure) and `;`, text tools (`grep [-i] [-v] [-c]`, `head`/`tail -n`, `wc [-l]`, `sort [-r] [-n]`, `uniq`), `find [-name "*.txt"]`, `tree`, `calc` (the Calculator's parser: `calc (1 + 2) * 3^2`), `!!` for the last line, Tab completion of commands (also after a pipe) and paths, and Ctrl+C to drop a line. History (the last 200 lines) is kept on this device only, not synced; `history -c` clears it. Type `help` for the list. `status`, `config`, `net`, `proxy`, `tor`, `i2p`, `pqc` and more are the startup console's commands ([docs/CONSOLE.md](docs/CONSOLE.md)).
- **AI:** rename chats and export a chat as Markdown.
- All of the above work offline on one device and sync when you are signed in.

## Movies

The **Movies** app lists free, legal full-length films and plays them in AWprox OS: public domain classics (Night of the Living Dead, His Girl Friday, Nosferatu, Detour and more) and the Blender Foundation's open movies (Big Buck Bunny, Sintel, Tears of Steel...), all from the Internet Archive.

- **Checked before listing:** `npm run build:movies` (`scripts/build-movies.js`, needs Chrome or Edge) reads each film's Internet Archive record and keeps it only if the record names an open license (public domain or Creative Commons BY), then plays it through AWprox's own engine in Chrome: it must start, seek and play. It writes the list (`public/js/os/apps/films.js`) and a still of each film (`public/img/movies`). Films that fail are left out; run it again to check the list.
- **Through the proxy:** a film streams from the Internet Archive through your AWprox server (`/ax/`), like any page in the Browser, with seeking (HTTP range requests pass through the engine). A film is 0.3 to 1.5 GB. Behind a free Cloudflare Tunnel, keep in mind that Cloudflare's terms of service limit serving video through it on the free plan.
- **Free movie sites:** Tubi, Pluto TV, Plex and YouTube Movies, free with ads, each open through the proxy in a window of its own, like the site shortcuts. They were not each checked through the proxy, and some are only available in some countries.
- The player shows each film's license and credit ("By Blender Foundation" for the open movies) with links to the license and the Internet Archive page.

## Sounds

- **System sounds:** AWprox OS plays short tones of its own, made in the browser with Web Audio, when it starts, when windows open and close, for notifications and error messages, and when the screen unlocks (`public/js/os/sounds.js`).
- **Proxy browser sounds:** quiet tones for a new tab, a closed tab, a page that opened, a page that could not open, a download, and the proxy connecting. Pages are heard only in the tab on screen, and what comes back by itself at the start is silent. Also silent: a page that is only a picture or a PDF, and a file that a page makes by itself.
- **Settings > Sound**, in AWprox OS and in the proxy browser, turns either kind off, sets the volume, and gives each of these twelve sounds another one: any from the Soundboard, one of your own, or none. They stay quiet while the panic screen is up, while the tab is hidden, and until you have clicked or typed on the page (browsers only allow sound after that). An iPhone or iPad plays sound files at its own volume; there only 0 counts.
- **Soundboard:** an app with 1,244 sounds in 16 groups, each with a picture, and a search. A click plays one at the Settings > Sound volume; **Stop all** ends them.
- **Your own sounds:** **Add your own** takes a sound file (up to 10 MB; MP3, WAV and OGG work), a name and a picture. They stay in that browser and are not uploaded, so account sync does not carry them: where a picked sound is missing, the default plays. Recovery's **Erase everything** removes them.
- **Where they come from:** all 1,244 are CC0 (no rights reserved), from Kenney, Wyzowl, and authors on OpenGameArt and Freesound (`public/sounds/CREDITS.txt`), about 30 MB together. `scripts/build-sounds.js` copied them and wrote the list; its first lines say from what.

## Site shortcuts

YouTube, Discord, TikTok, Instagram, Reddit, Spotify, Twitch, X, Google, Wikipedia and GitHub sit on the browser's new tab page (six to a row, with **Add** at the end) and on the AWprox OS desktop beside the apps. A click opens the site through the proxy: in the browser, in the current tab; on the desktop, as an app of its own, the way a game opens on its game screen.

- **A site's window** shows only the site, with no tabs or address bar: Back and Reload, and a status that says only what happened (connecting, loading, "Loaded in 1.4 s", or why it did not). It has the site's name and icon in its title bar and its own taskbar button, which can be pinned. Opening the shortcut again brings its window forward; the taskbar menu opens another. A link that opens a new tab opens it in the Browser. Back stays inside that window's own pages, as it now does in each Browser tab too: before, Back could move another window or tab that changed page since.
- Choosing another connection reloads the site that way; choosing Tor unloads it at once, so nothing keeps going out directly while Tor starts. Windows come back after a restart when Settings > Startup > Restore windows is on.

- Right-click a shortcut to rename, move or remove it; **Add** takes any web address. Settings > Browser > Site shortcuts, or the right-click menu, restores the built-in list.
- The list is a setting (`browser.shortcuts`), so it follows a signed-in account to other devices.
- The built-in sites' icons ship with AWprox (`public/img/sites`, about 26 KB in all), so they show at once and the browser never asks a site for its icon. `npm run build:site-icons` fetches them again (`scripts/build-site-icons.js`, needs Chrome or Edge).
- A site you add, and a bookmark, shows its own icon even before you open it: AWprox gets the site's `/favicon.ico`, or the icon its page names, through the proxy (never from your browser straight to the site), one site at a time, and keeps it with the other site icons. While the connection is Tor it waits until you open the site, so nothing goes around Tor. A site with no icon keeps its letter.
- Some of these sites may not work fully through the proxy (logins, video and live features vary by site); they were not each checked.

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

**Backup key** (same section, off until you turn it on). A second shortcut, default Alt+Shift+C, that covers the screen with a Chromebook-style desktop instead of a blank one: wallpaper, shelf, launcher, date, clock, Wi-Fi and battery, in full screen so the browser's own bars disappear. It is drawn from AWprox's own icons and wallpapers and Chromium's own logo (see `THIRD_PARTY_NOTICES.md`), with no Google logos or artwork. Press the key again to come back; its windows are still there the next time. While one key's screen is up, the other key switches to its own screen without showing the page in between. The two keys cannot share a shortcut. Chrome and Edge show "Press and hold Esc to exit full screen" for a few seconds; there a tap of Esc closes an open panel and holding Esc leaves full screen, while in other browsers and inside the about:blank cloak Esc leaves full screen. The desktop stays until you press the key.

Everything on that desktop works:

- **Its own apps** open in windows: Files, Text, Gallery, Camera, Canvas, Calculator, Clock, Explore (with the list of keyboard shortcuts) and Settings. What you save there stays in this browser, apart from the Files app of AWprox, and Text keeps what you type even without a press on Save; no photo or text is sent to the server, and **Erase everything** removes it all.
- **Chromium, Mail, Docs, Slides, Sheets, Drive and Classroom** open the real website in a new tab of your browser. These do not go through AWprox.
- **Videos, Store, Screencast and Terminal**, and settings a school usually locks (VPN, adding Wi-Fi networks or accounts, the lock screen, updates, Linux and others), say that the administrator has blocked them. **Settings, Managed by your administrator** lists them all.
- **It is a picture of a Chromebook, not a real one.** AWprox does not block or manage anything on your device, and switches such as Wi-Fi, Bluetooth and brightness change only this screen.

**What the cloak and panic key do not do:** they only change what is on your own screen. It does not hide your traffic, the proxy does not guarantee anonymity, and a school, workplace or network operator can still see which sites your device connects to. Browsers may also keep the real address in history. Follow the rules of any network you use. No real company logos or lookalike sites are included.

## Security notes

- Passwords use scrypt; sessions are server-side with HttpOnly cookies; state-changing requests are origin-checked; sign-in is rate-limited with lockout.
- The proxy engine blocks private and loopback addresses by default (`PROXY_ALLOW_PRIVATE`, `PROXY_ALLOW_LOOPBACK`) so it cannot be pointed at your internal network, checked after the name is looked up.
- **Give websites an address of their own** (`PROXY_SUBDOMAIN`, see The AWprox engine) when others use your server. Without it they run on AWprox's own address, where a hostile website could read AWprox's settings and act as the signed-in account.
- **Post-quantum key exchange** (ML-KEM) is used with every website that offers it, and by nginx or Cloudflare towards visitors: [docs/PQC.md](docs/PQC.md), `PQC_MODE`.
- A web page never installs packages, runs programs or changes the server's settings. What the owner sees of them in the browser is only read, with secrets shown as "set".
- Chat uploads are type-checked by content, size- and quota-limited, and served with safe headers.

## What has and has not been verified

Verified by automated tests in this repository (`npm test`): accounts and sessions, chat (messages, groups, permissions, attachments, calls signalling), the Messenger UI with two browsers including "Online now", Appear offline and a real WebRTC video call using fake devices, the XDS Global site (entry phrase and 71 activity/band combinations), the game hub (list, search, favorites, adding a game by link, the game screen with fullscreen, inside AWprox OS too), ad blocking and its pause, the pre-compressed files, the AWprox engine (refused private addresses, what websites are not told, cookies, storage per site, and pages in Chrome, direct and through a stand-in Tor, with one address and with websites on their own), and the page routes.

**Seen by hand, not part of the tests:** two of now.gg's Android games streaming (Roblox and Among Us, up to their first screen) and one web game (Micro Racer, up to its menu). **Not verified:** playing them on from there. TURN relays for calls were not tested either. AI screen sharing was tested in Chrome with a made-up screen and a stand-in for OpenRouter, not with a real model. The files in `deploy/nginx/` ran in a real nginx 1.30.9 in front of AWprox, on Windows and with certificates of their own; Linux, certbot and Docker were not tried. Every server test passes on SQLite, PostgreSQL 18.7, MySQL 8.4.10 and MariaDB 10.4. Extra domains through a Cloudflare Tunnel were not tried on the live site; the app itself was tested answering on made-up domains. Call state is held per server instance.

## Data and trademarks

The films in the Movies app are public domain in the US or under Creative Commons BY licenses, as their Internet Archive records say; the stills in `public/img/movies` are frames from those films. The Soundboard's sounds are CC0 (`public/sounds/CREDITS.txt`). The pictures of the sounds and of the Movies and Soundboard apps are Fluent Emoji 3D (MIT, `public/img/sounds/LICENSE.txt` and `public/img/apps/LICENSE.txt`).

`public/js/games/nowgg-data.js` lists 760 now.gg games (names, genres, ratings where now.gg shows them, play links) gathered from now.gg's public pages, and `public/img/games` holds small copies of their icons and covers; regenerate both with `npm run build:catalog`. Game names, icons and covers belong to their publishers. The site icons in `public/img/sites` belong to their sites and are only used to link to them. This project does not distribute games: they run on now.gg. Use now.gg and other sites only in line with their terms of service and the rules of your network.
