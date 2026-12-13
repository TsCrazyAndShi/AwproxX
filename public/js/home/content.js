/* Copy for the AWprox home page. Plain, accurate statements only: no claims about anonymity or guaranteed access. */
export const CARDS_WHAT = [
  ['What a proxy does', 'A web proxy loads a page for you. Your browser talks to the proxy server, and the proxy server talks to the website. The site sees the server\'s address instead of yours.'],
  ['Why people use one', 'To keep their own address away from the sites they visit, to reach sites from a network that blocks them (where that is allowed), and to test how a site behaves from another place.'],
  ['What it does not do', 'It does not make you anonymous, it does not hide you from the server operator, and it cannot get around every block, login or paywall.'],
];

export const CARDS_HOW = [
  ['A service worker in your browser', 'AWprox installs a service worker that rewrites the pages you open, so their requests go through the proxy instead of straight to the site.'],
  ['Three engines', 'Scramjet is the newer, faster engine. Ultraviolet is the older, widely compatible one. Rammerhead rewrites pages on the AWprox server instead, so it works without a service worker. If a site misbehaves in one, try another in Settings.'],
  ['Transports and servers', 'Requests travel over Wisp or Bare to a server. Use the built-in server of this deployment or add your own, then run a connection test and see the latency.'],
  ['Profiles and diagnostics', 'Save several servers as profiles, switch between them, and use the diagnostics page to see exactly which step fails when something does not load.'],
];

export const COMPARE = {
  head: ['', 'Browser proxying', 'Cloud Gaming in AWprox'],
  rows: [
    ['What it is', 'Loading ordinary websites through a proxy server.', 'Playing Android games that stream from now.gg, on a screen inside AWprox, through that same proxy.'],
    ['Where the work happens', 'The website runs normally; the proxy relays it.', 'The game runs on now.gg\'s servers and is streamed to you as video. AWprox does not host or stream games.'],
    ['What you need', 'A reachable Wisp or Bare server and a modern browser.', 'All of that, plus a fast, stable connection. Some games ask you to sign in to now.gg.'],
    ['Where it can fail', 'Sites that block proxies or use features that cannot be rewritten.', 'now.gg may be busy or ask you to wait, and streaming relies on features proxies do not always support. Scramjet works best; you can also open the game on now.gg directly.'],
  ],
};

export const WHO_SEES = [
  ['The website', 'The proxy server\'s address, not yours. It can still recognise you by cookies, logins and what you type.'],
  ['The proxy server operator', 'Which sites you connect to and when. Only use a server you trust or run yourself.'],
  ['Your network (school, work, Wi-Fi)', 'That your device connects to the proxy server, and how much data moves. Not usually the pages themselves.'],
  ['Your internet provider', 'The same as your network: the proxy server\'s address and traffic volume.'],
];

export const SAFETY = [
  'Prefer https:// addresses. The padlock still matters through a proxy.',
  'Do not sign in to banking, email or other sensitive accounts through a proxy you do not run yourself.',
  'Never share passwords, codes or personal details because a page asked for them.',
  'Clear site data (Settings > Privacy) on shared computers, or turn on clear-on-exit.',
  'Follow the rules of your school, workplace or country. A proxy does not make breaking them safe.',
];

export const SETUP = [
  ['Run the server', 'Install Node.js 22.23.5 or newer, then run npm install and npm start. Serve it over HTTPS (or use localhost), because service workers, the camera and the microphone need a secure page.'],
  ['Open AWprox', 'Go to /awprox. The proxy opens right away. If no server is connected you will see a clear Connect a server panel, never a fake connected state.'],
  ['Connect a server', 'Connect the built-in server, or add the address of your own Wisp or Bare server as a profile.'],
  ['Choose an engine', 'Pick Scramjet, Ultraviolet or Rammerhead in Settings > Browser. You can change it at any time.'],
  ['Run a connection test', 'The test checks the service worker, the transport and the server, and shows the latency, so you know it is working before you browse.'],
  ['Explore the rest', 'Open AWprox OS for a full desktop with Files, Notes, Messenger and more, or Cloud Gaming for Android games from now.gg.'],
];

export const LIMITS = [
  'A proxy does not guarantee anonymity or privacy from the server operator.',
  'It cannot bypass every restriction. Some sites and networks block proxies.',
  'Video calls, streaming and games depend on features that may not work through a proxy.',
  'Proxied pages run beside the app in the same browser origin. Hosting the proxy on its own domain reduces that risk.',
  'Speed depends on the server you connect to and the distance to it.',
  'Messenger and accounts need the AWprox X server. Calls across strict networks need a TURN relay to be configured.',
];

export const FAQ = [
  ['Is AWprox X a VPN?', 'No. A VPN protects all of your device\'s traffic. AWprox only handles pages opened inside its own browser.'],
  ['Does it make me anonymous?', 'No. It changes the address websites see, but the server operator, the sites you sign in to and your own behaviour can still identify you.'],
  ['Why does a site not load?', 'It may block proxies, need a feature the engine cannot rewrite, or the server may be down. Try the other engine, run Diagnostics, or switch servers.'],
  ['Do I need an account?', 'Not for the proxy. Accounts unlock Messenger and settings sync. You can also continue as a guest.'],
  ['What is the difference between /awprox, /os and /cloud?', '/awprox is the proxy browser on its own. /os is the full desktop, which includes the browser as an app. /cloud is the Cloud Gaming hub with Android games from now.gg.'],
  ['Does the AI use the proxy?', 'No. AWprox AI sends your message to the AWprox server, which asks OpenRouter for a reply from a free model. That path does not go through Scramjet or Ultraviolet, so the proxy does not hide it from the server owner or from OpenRouter. Free models may keep what you send, so keep private details out of it. To use another AI website through the proxy, open it in the Browser.'],
  ['Can it run games itself?', 'No. The Cloud Gaming hub opens Android games that run on now.gg\'s servers. AWprox does not host or stream games, and it only says a game is streaming once the video is really playing.'],
  ['Where is my data stored?', 'Settings, bookmarks, history and files stay in your browser on this device. Account data and chat live on the server.'],
  ['What do I need to run my own?', 'Node.js 22.23.5 or newer, a place to host it with WebSocket support, and HTTPS. Optional extras are a TURN server for calls and a PostgreSQL database.'],
];
