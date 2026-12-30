'use strict';
/**
 * The site has one page: public/index.html. Every address is that file filled in with a view, which is everything that
 * differs between the apps (title, description, styles, the elements the app starts in, and its entry script).
 * A view can also be opened in the page that is already showing, without loading a new one (public/js/core/views.js):
 * that is how the XDS Global entry phrase opens AWprox OS while the address bar stays on the XDS address. The browser
 * asks for such a view at "/" with an X-AWX-View header, which a normal visit to an address cannot send.
 * AWprox OS has no address of its own (/os goes to the landing page): it only ever runs inside the XDS Global page.
 * <html data-view="..."> tells the browser side which view is on screen.
 */

// Shared by every AWprox view.
const APP = {
  html: 'data-theme="dark" data-accent="teal"',
  viewport: 'width=device-width, initial-scale=1, viewport-fit=cover',
  icon: '/favicon.svg',
  preboot: '/js/core/preboot.js',
};
const noscript = (what) => `<p style="padding:2rem;color:#fff">${what} needs JavaScript to run. Please enable it and reload.</p>`;

const VIEWS = [
  {
    id: 'xds',
    match: /^\/$/,
    html: '',
    viewport: 'width=device-width, initial-scale=1',
    themeColor: '#2f5bff',
    description: 'XDS Global offers free practice activities for Pre-K through Grade 12 in math, reading, science, world studies, computer science and the arts.',
    title: 'XDS Global | Learning for Pre-K through Grade 12',
    icon: '/xds-logo.svg',
    preboot: '/js/xds/preboot.js',
    styles: ['/css/xds-base.css', '/css/xds-pages.css', '/css/xds-play.css'],
    content: '<a class="skip-link" href="#main">Skip to content</a>\n<div id="xds-app"><p class="boot-note">Loading XDS Global...</p></div>',
    noscript: '<p class="boot-note">XDS Global needs JavaScript to run its activities. Please turn it on and reload.</p>',
    entry: '/js/xds/main.js',
    alwaysOpen: true, // the landing page stays up during maintenance
  },
  {
    id: 'awprox',
    match: /^\/awprox\/?$/,
    ...APP,
    themeColor: '#111923',
    description: 'AWprox: a fast browser-based proxy with tabs, bookmarks and server profiles.',
    title: 'AWprox',
    styles: ['/css/ui.css', '/css/loading.css', '/css/shell.css', '/css/browser.css', '/css/settings.css'],
    bodyClass: 'shell',
    content: '<div id="app"><div class="boot-fallback">Loading AWprox...</div></div>',
    noscript: noscript('AWprox'),
    entry: '/js/proxy/app.js',
  },
  {
    id: 'os',
    match: null, // no address of its own: AWprox OS only runs inside the XDS Global page (see the top of this file)
    ...APP,
    themeColor: '#111923',
    description: 'AWprox OS: a desktop in your browser with a proxy browser, files, notes, games and chat.',
    title: 'Awprox X - OS',
    styles: [
      '/css/ui.css', '/css/loading.css', '/css/shell.css', '/css/settings.css', '/css/browser.css', '/css/os-desktop.css', '/css/os-desktop2.css',
      '/css/os-dock.css', '/css/os-launcher.css', '/css/os-popovers.css', '/css/os-windows.css', '/css/os-boot.css',
      '/css/os-recovery.css', '/css/os-wizard.css', '/css/os-wizard2.css', '/css/os-files.css', '/css/os-apps.css', '/css/os-ide.css',
      '/css/chat.css', '/css/chat-call.css',
    ],
    bodyClass: 'shell os-body',
    content: '<div id="os-desktop" hidden></div>\n<div id="os-layer"><div class="boot"><div class="boot-title boot-wait">Starting AWprox OS...</div></div></div>',
    noscript: noscript('AWprox OS'),
    entry: '/js/os/main.js',
  },
  {
    id: 'cloud',
    match: /^\/cloud\/?$/,
    ...APP,
    themeColor: '#08080c',
    description: 'AWprox Cloud Gaming: Android games that stream from now.gg, played on a screen through the proxy.',
    title: 'Cloud Gaming | AWprox X',
    styles: ['/css/ui.css', '/css/loading.css', '/css/shell.css', '/css/settings.css', '/css/browser.css', '/css/hub.css'],
    bodyClass: 'shell',
    content: '<div id="app" class="hub"><div class="boot-fallback" style="grid-column:1/-1">Loading the game hub...</div></div>',
    noscript: noscript('The game hub'),
    entry: '/js/games/app.js',
  },
  {
    id: 'home',
    match: /^\/home\/?$/,
    ...APP,
    viewport: 'width=device-width, initial-scale=1',
    themeColor: '#111923',
    description: 'AWprox X explained: what a web proxy is, how AWprox works, browser proxying versus game sites, privacy and safety, setup steps, limitations and FAQs.',
    title: 'AWprox X | What a proxy is and how AWprox works',
    styles: ['/css/ui.css', '/css/loading.css', '/css/os-boot.css', '/css/home.css'],
    content: '<div id="app"><p style="padding:2rem;text-align:center;color:#9ab">Loading AWprox...</p></div>',
    noscript: noscript('This page'),
    entry: '/js/home/main.js',
  },
  {
    id: 'ai',
    match: /^\/ai\/?$/,
    ...APP,
    themeColor: '#08080c',
    description: 'AWprox AI: chat with free OpenRouter models. Your key stays on the server.',
    title: 'AI | AWprox X',
    styles: ['/css/ui.css', '/css/loading.css', '/css/shell.css', '/css/ai.css'],
    bodyClass: 'shell',
    content: '<div id="app"><div class="boot-fallback">Loading AI...</div></div>',
    noscript: noscript('AI'),
    entry: '/js/ai/app.js',
  },
  {
    id: 'updates',
    match: /^\/updates\/?$/,
    ...APP,
    themeColor: '#08080c',
    description: 'What is new in AWprox X: features, improvements and fixes.',
    title: 'Update log | AWprox X',
    styles: ['/css/ui.css', '/css/loading.css', '/css/shell.css', '/css/ai.css', '/css/updates.css'],
    bodyClass: 'shell',
    content: '<div id="app"><div class="boot-fallback">Loading updates...</div></div>',
    noscript: noscript('The update log'),
    entry: '/js/updates/app.js',
  },
  {
    id: 'admin',
    match: /^\/admin\/?$/,
    ...APP,
    viewport: 'width=device-width, initial-scale=1',
    robots: 'noindex',
    title: 'AWprox X Admin',
    styles: ['/css/ui.css', '/css/loading.css', '/css/shell.css', '/css/admin.css'],
    bodyClass: 'shell',
    content: '<div id="app"><div class="boot-fallback">Loading admin...</div></div>',
    entry: '/js/admin/app.js',
    alwaysOpen: true, // staff need the console to turn maintenance off again
  },
];

const escapeAttr = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Shown instead of AWprox's apps while maintenance is on, with the staff's message. XDS Global itself stays up. */
const maintenanceView = (text) => ({
  id: 'maintenance',
  ...APP,
  themeColor: '#08080c',
  robots: 'noindex',
  title: 'Back soon | AWprox X',
  styles: ['/css/ui.css', '/css/shell.css', '/css/ai.css'],
  bodyClass: 'shell',
  content: `<main class="ai-gate"><div class="ai-gate-card"><img src="/favicon.svg" width="56" height="56" alt="AWprox"><h1>Back soon</h1><p class="muted">${escapeAttr(text || 'We are making some improvements. Please check back shortly.')}</p><a class="btn btn-primary" href="/">Back to the home page</a></div></main>`,
});

/** The view for an address path, or null. */
function viewFor(pathname) {
  return VIEWS.find((v) => v.match?.test(pathname)) || null;
}

/**
 * public/index.html filled in with `view`. The view's own two scripts are marked (data-page-preboot, data-page-entry):
 * switching in place runs only those, never scripts a CDN adds to every page on the way (Cloudflare's analytics beacon
 * is one, and once made the switch reload forever).
 */
function renderView(template, view) {
  const head = [
    `<meta name="viewport" content="${view.viewport}">`,
    view.themeColor && `<meta name="theme-color" content="${view.themeColor}">`,
    view.description && `<meta name="description" content="${escapeAttr(view.description)}">`,
    view.robots && `<meta name="robots" content="${view.robots}">`,
    `<title>${escapeAttr(view.title)}</title>`,
    `<link rel="icon" href="${view.icon}" type="image/svg+xml">`,
    `<script src="${view.preboot}" data-page-preboot></script>`,
    ...view.styles.map((s) => `<link rel="stylesheet" href="${s}">`),
  ].filter(Boolean).join('\n');
  const body = [
    view.content,
    view.noscript && `<noscript>${view.noscript}</noscript>`,
    view.entry && `<script type="module" src="${view.entry}" data-page-entry></script>`,
  ].filter(Boolean).join('\n');
  for (const mark of ['<html lang="en">', '<!--view:head-->', '<body>', '<!--view:body-->']) {
    if (!template.includes(mark)) throw new Error(`public/index.html is missing ${mark}`);
  }
  return template
    .replace('<html lang="en">', () => `<html lang="en" data-view="${view.id}"${view.html ? ` ${view.html}` : ''}>`)
    .replace('<!--view:head-->', () => head)
    .replace('<body>', () => (view.bodyClass ? `<body class="${view.bodyClass}">` : '<body>'))
    .replace('<!--view:body-->', () => body);
}

module.exports = { VIEWS, viewFor, renderView, maintenanceView };
