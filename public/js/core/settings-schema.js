/* Declarative settings registry. Every entry is implemented by a module that subscribes to prefs.
 * Fields: id, cat, label, desc, type (toggle|select|range|text|custom|action), default, options, min, max,
 * step, unit, placeholder, requires (label for external hosting/accounts), device (never synced to the account),
 * keywords (extra search terms), renderer (for type=custom), action (for type=action). */

export const CATEGORIES = [
  { id: 'appearance', label: 'Appearance', icon: 'palette', desc: 'Theme, accent colour, text size and effects' },
  { id: 'wallpaper', label: 'Wallpaper', icon: 'wallpaper', desc: 'Desktop background and dimming' },
  { id: 'dock', label: 'Taskbar', icon: 'grid', desc: 'Behaviour and pinned apps' },
  { id: 'browser', label: 'Browser', icon: 'globe', desc: 'Engine, search, tabs and history' },
  { id: 'proxy', label: 'Proxy', icon: 'shield', desc: 'Server profiles, transport and diagnostics' },
  { id: 'games', label: 'Games', icon: 'gamepad', desc: 'now.gg games and the proxy engine they use' },
  { id: 'account', label: 'Account', icon: 'user', desc: 'Sign in, profile and sync' },
  { id: 'chat', label: 'Chat', icon: 'message', desc: 'Messenger notifications and privacy' },
  { id: 'events', label: 'Live events', icon: 'sparkles', desc: 'Epilepsy mode, admin events, sound and staff messages' },
  { id: 'cloak', label: 'Tab cloak and panic key', icon: 'eye-off', desc: 'Tab title and icon, about:blank and blob: tabs, and a panic key' },
  { id: 'privacy', label: 'Privacy', icon: 'eye-off', desc: 'History, site data and incognito' },
  { id: 'security', label: 'Security', icon: 'lock', desc: 'Lock screen, PIN and sessions' },
  { id: 'performance', label: 'Performance', icon: 'zap', desc: 'Effects, preloading and diagnostics overlay' },
  { id: 'startup', label: 'Startup', icon: 'power', desc: 'Boot, restore and first-run setup' },
];

export const ACCENTS = [
  { id: 'teal', label: 'Teal', color: '#63e5cf' },
  { id: 'crimson', label: 'Crimson', color: '#e11d48' },
  { id: 'ruby', label: 'Ruby', color: '#be123c' },
  { id: 'orange', label: 'Ember', color: '#ea580c' },
  { id: 'amber', label: 'Amber', color: '#d97706' },
  { id: 'emerald', label: 'Emerald', color: '#059669' },
  { id: 'cyan', label: 'Cyan', color: '#0891b2' },
  { id: 'blue', label: 'Blue', color: '#2563eb' },
  { id: 'violet', label: 'Violet', color: '#7c3aed' },
  { id: 'pink', label: 'Pink', color: '#db2777' },
  { id: 'mono', label: 'Mono', color: '#e7e7ee' },
];

export const SEARCH_ENGINES = [
  { id: 'duckduckgo', label: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s' },
  { id: 'google', label: 'Google', url: 'https://www.google.com/search?q=%s' },
  { id: 'bing', label: 'Bing', url: 'https://www.bing.com/search?q=%s' },
  { id: 'brave', label: 'Brave Search', url: 'https://search.brave.com/search?q=%s' },
  { id: 'startpage', label: 'Startpage', url: 'https://www.startpage.com/do/search?q=%s' },
  { id: 'wikipedia', label: 'Wikipedia', url: 'https://en.wikipedia.org/w/index.php?search=%s' },
  { id: 'custom', label: 'Custom...', url: '' },
];

export const LOCALES = [
  { value: 'auto', label: 'Match my browser' },
  { value: 'en-US', label: 'English (United States)' },
  { value: 'en-GB', label: 'English (United Kingdom)' },
  { value: 'de-DE', label: 'Deutsch (Deutschland)' },
  { value: 'fr-FR', label: 'Francais (France)' },
  { value: 'es-ES', label: 'Espanol (Espana)' },
  { value: 'pt-BR', label: 'Portugues (Brasil)' },
  { value: 'it-IT', label: 'Italiano (Italia)' },
  { value: 'nl-NL', label: 'Nederlands (Nederland)' },
  { value: 'ja-JP', label: 'Japanese (Japan)' },
];

const t = (id, cat, label, desc, def, extra = {}) => ({ id, cat, label, desc, type: 'toggle', default: def, ...extra });
const s = (id, cat, label, desc, def, options, extra = {}) => ({ id, cat, label, desc, type: 'select', default: def, options, ...extra });
const r = (id, cat, label, desc, def, min, max, step, unit, extra = {}) => ({ id, cat, label, desc, type: 'range', default: def, min, max, step, unit, ...extra });
const x = (id, cat, label, desc, def, extra = {}) => ({ id, cat, label, desc, type: 'text', default: def, ...extra });
const c = (id, cat, label, desc, renderer, def, extra = {}) => ({ id, cat, label, desc, type: 'custom', renderer, default: def, ...extra });
const a = (id, cat, label, desc, action, extra = {}) => ({ id, cat, label, desc, type: 'action', action, default: null, ...extra });

export const DEFAULT_PINNED = ['files', 'browser', 'store', 'ai', 'messenger', 'terminal', 'notes', 'calculator', 'settings'];

export const SETTINGS = [
  // ---- appearance
  s('appearance.theme', 'appearance', 'Theme', 'Dark is the default. AMOLED uses pure black for OLED screens.', 'dark', [
    { value: 'dark', label: 'Dark' }, { value: 'amoled', label: 'AMOLED black' }, { value: 'light', label: 'Light' },
  ], { keywords: 'dark light black mode colour color' }),
  c('appearance.accent', 'appearance', 'Accent colour', 'Used for buttons, highlights and focus rings.', 'accent', 'teal', { keywords: 'color teal crimson red blue' }),
  t('appearance.glass', 'appearance', 'Glass transparency', 'Blurred translucent panels. Turn off for solid panels.', true, { keywords: 'blur transparency acrylic' }),
  t('appearance.animations', 'appearance', 'Animations', 'Window, menu and page transitions.', true, { keywords: 'motion transitions reduce' }),
  r('appearance.fontScale', 'appearance', 'Text size', 'Scales the whole interface.', 100, 85, 130, 5, '%', { keywords: 'font zoom size accessibility' }),
  s('appearance.locale', 'appearance', 'Language and region formats', 'Sets date, time and number formats. Interface text is English.', 'auto', LOCALES, { keywords: 'language region locale format' }),
  t('appearance.clock24', 'appearance', '24-hour clock', 'Applies to the status bar and lock screen.', false, { keywords: 'time format' }),

  // ---- wallpaper
  c('wallpaper.id', 'wallpaper', 'Wallpaper', 'Pick a built-in wallpaper or upload your own image.', 'wallpaper', 'ribbons', { keywords: 'background desktop image' }),
  r('wallpaper.dim', 'wallpaper', 'Dim wallpaper', 'Darkens the wallpaper so windows stand out.', 18, 0, 70, 1, '%'),
  r('wallpaper.blur', 'wallpaper', 'Blur wallpaper', 'Softens the wallpaper behind the desktop.', 0, 0, 24, 1, 'px'),
  t('wallpaper.animated', 'wallpaper', 'Animated wallpaper', 'Slow ambient motion on built-in wallpapers. Respects reduced motion.', true),

  // ---- dock
  t('dock.autohide', 'dock', 'Auto-hide taskbar', 'Hide the taskbar until the pointer reaches the bottom edge.', false),
  t('dock.labels', 'dock', 'Show app names', 'Show a label when hovering a taskbar icon.', true),
  t('dock.indicators', 'dock', 'Running indicators', 'A line under apps that have open windows.', true),
  t('desktop.icons', 'dock', 'Desktop icons', 'Show app shortcuts and the files in your Desktop folder on the desktop.', true),
  c('dock.pinned', 'dock', 'Pinned apps', 'Choose which apps live in the taskbar and their order.', 'dock-pinned', DEFAULT_PINNED),

  // ---- browser
  s('browser.engine', 'browser', 'Proxy engine', 'Rammerhead (the default) rewrites pages on the AWprox server: it keeps logins well and works without a service worker. Scramjet and Ultraviolet rewrite pages in your browser. AWprox is this site\'s own engine: it does not rewrite page scripts, so pages start quickly, but sites that read their own address (many single-page apps) can show the wrong page there.', 'rammerhead', [
    { value: 'rammerhead', label: 'Rammerhead' }, { value: 'scramjet', label: 'Scramjet' }, { value: 'ultraviolet', label: 'Ultraviolet' }, { value: 'awprox', label: 'AWprox (made here)' },
  ], { keywords: 'scramjet ultraviolet uv rammerhead rh hammerhead awprox own engine rewriting' }),
  s('browser.searchEngine', 'browser', 'Search engine', 'Used when you type words instead of a web address.', 'duckduckgo', SEARCH_ENGINES.map((e) => ({ value: e.id, label: e.label }))),
  x('browser.customSearch', 'browser', 'Custom search URL', 'Use %s where the search words go, for example https://example.com/?q=%s', '', { placeholder: 'https://example.com/search?q=%s' }),
  x('browser.homepage', 'browser', 'Home page', 'Leave empty for the AWprox start page.', '', { placeholder: 'https://example.com' }),
  c('browser.shortcuts', 'browser', 'Site shortcuts', 'The sites on the new tab page and the AWprox OS desktop. Right-click one there to rename, move or remove it.', 'site-shortcuts', null, { keywords: 'youtube discord tiktok instagram reddit new tab desktop shortcuts' }),
  t('browser.restoreTabs', 'browser', 'Restore tabs on start', 'Reopen the tabs from your last session.', true),
  t('browser.saveHistory', 'browser', 'Save browsing history', 'History stays on this device.', true),
  t('browser.showBookmarksBar', 'browser', 'Show bookmarks bar', 'Quick access to favourites under the address bar.', true),
  s('browser.urlDisplay', 'browser', 'Address bar display', 'How the page address is shown in the address bar.', 'full', [
    { value: 'full', label: 'Full address' }, { value: 'simplified', label: 'Simplified (hide https://)' }, { value: 'domain', label: 'Domain only' },
  ], { keywords: 'url appearance' }),
  t('browser.tabMirror', 'browser', 'Mirror page title and icon on this tab', 'The browser tab shows the title and favicon of the active page.', false, { keywords: 'tab title favicon cloak' }),
  x('browser.tabTitle', 'browser', 'Custom tab title', 'Shown on the proxy browser tab when mirroring is off. Tab cloak (its own settings section) overrides this on every page.', '', { placeholder: 'AWprox', keywords: 'tab title' }),
  s('browser.tabIcon', 'browser', 'Tab icon', 'Icon shown on this browser tab when mirroring is off.', 'default', [
    { value: 'default', label: 'AWprox' }, { value: 'globe', label: 'Globe' }, { value: 'document', label: 'Document' }, { value: 'notes', label: 'Notes' }, { value: 'calculator', label: 'Calculator' },
  ], { keywords: 'favicon icon' }),

  c('account.syncData', 'account', 'Sync across devices', 'Keep notes, bookmarks, AI chats, your game library, calculator history and cloak settings on your account, so every device you sign in on has them.', 'sync-center', { disabled: [] }, { keywords: 'sync devices account cloud backup notes bookmarks across devices' }),

  // ---- live events
  t('events.epilepsy', 'events', 'Epilepsy mode', 'Blocks every admin event on this device, such as Disto, Disco and Confetti, and turns off animations across AWprox. It cannot change other websites or games you open.', false, { keywords: 'epilepsy seizure photosensitive flashing flicker strobe safe accessibility admin abuse effects disto events turn off disable motion' }),
  t('events.sound', 'events', 'Allow sound in events', 'A few events can play a quiet sound. Off unless you turn it on.', false, { keywords: 'audio volume disto noise' }),
  t('events.messages', 'events', 'Show staff messages', 'Show notes and photos from the staff on the desktop, new tab and home pages.', true, { keywords: 'admin owner message home screen photo' }),

  // ---- tab cloak
  c('cloak.config', 'cloak', 'Tab cloak', 'Change the title and icon this browser tab shows, or open the page in an about:blank or blob: tab.', 'tab-cloak', { on: false, title: '', icon: 'default', href: '' }, { device: true, // synced through account sync instead (it can be bigger than the settings blob)
     keywords: 'cloak disguise hide tab title favicon icon about:blank blob address url rename' }),

  c('panic.config', 'cloak', 'Panic key', 'One keystroke that hides the screen, closes the tab, or leaves for another page.', 'panic-key', { on: false, combo: 'Alt+Shift+KeyX', action: 'hide', url: '', silence: true }, { device: true, keywords: 'panic key hotkey shortcut hide boss close tab quick' }),

  // ---- proxy
  c('proxy.profile', 'proxy', 'Server profile', 'Choose which Wisp or Bare server carries your browsing traffic.', 'proxy-profiles', 'builtin', { device: true, keywords: 'wisp bare server connect' }),
  t('proxy.blockAds', 'proxy', 'Block ads and trackers', 'Stops proxied pages from loading known ad and tracking addresses, so pages load with far fewer requests. A site that needs one of them may show a gap or ask you to turn this off. It pauses while a game screen is open, because now.gg will not start a game when its ads are blocked.', true, { keywords: 'ad block adblock trackers fast speed privacy' }),
  t('proxy.assetCache', 'proxy', 'Speed cache', 'Keeps the scripts, styles, images and fonts that sites allow to be cached, so pages you come back to load much faster. Pages, logins and private files are never kept. Stored only on this device.', true, { device: true, keywords: 'fast speed cache performance' }),
  a('proxy.clearCache', 'proxy', 'Clear the speed cache', 'Deletes the files the speed cache is keeping on this device.', 'clear-asset-cache', { keywords: 'cache delete free space' }),
  s('proxy.connection', 'proxy', 'Connection', 'Direct gives Scramjet its own connection (fastest for one tab). BareMux shares one connection across every tab and window and between both engines, so extra tabs open faster. Ultraviolet always uses BareMux.', 'direct', [
    { value: 'direct', label: 'Direct' }, { value: 'baremux', label: 'BareMux (shared)' },
  ], { keywords: 'bare mux baremux shared worker connection multiplex tabs' }),
  s('proxy.transport', 'proxy', 'Transport', 'Epoxy and libcurl both encrypt traffic end to end over Wisp. Bare profiles ignore this.', 'epoxy', [
    { value: 'epoxy', label: 'Epoxy (Wisp)' }, { value: 'libcurl', label: 'libcurl (Wisp)' },
  ], { keywords: 'epoxy libcurl wisp' }),
  t('proxy.autoConnect', 'proxy', 'Connect automatically', 'Start the proxy when the browser opens.', true),
  t('proxy.autoReconnect', 'proxy', 'Reconnect automatically', 'Try to reconnect when the server stops responding.', true),
  x('proxy.testUrl', 'proxy', 'Connection test URL', 'Fetched through the proxy when you run a connection test.', 'https://example.com/', { placeholder: 'https://example.com/' }),
  s('proxy.latencyInterval', 'proxy', 'Latency check', 'How often to measure server latency while connected.', '30', [
    { value: '0', label: 'Off' }, { value: '15', label: 'Every 15 seconds' }, { value: '30', label: 'Every 30 seconds' }, { value: '60', label: 'Every minute' },
  ]),
  x('proxy.remoteUrl', 'proxy', 'Remote browser URL', 'Optional cloud browser (for example a Neko or Kasm instance). Use {url} for the page address.', '', { requires: 'Requires an external remote-browser service', placeholder: 'https://browser.example.com/?url={url}', device: true, keywords: 'remote cloud browsing isolation' }),
  a('proxy.diagnostics', 'proxy', 'Run diagnostics', 'Checks the service worker, transport and server.', 'proxy-diagnostics'),

  // ---- games
  s('games.proxyEngine', 'games', 'Proxy engine for games', 'Which engine opens now.gg games. In testing, now.gg games streamed through Rammerhead and Scramjet; Ultraviolet stopped responding after Play.', 'rammerhead', [{ value: 'rammerhead', label: 'Rammerhead (recommended)' }, { value: 'scramjet', label: 'Scramjet' }, { value: 'ultraviolet', label: 'Ultraviolet' }], { keywords: 'now.gg android cloud games engine' }),


  // ---- account
  c('account.panel', 'account', 'Your account', 'Sign in to sync settings and use Messenger.', 'account', null, { requires: 'Requires the AWprox X server', keywords: 'login logout profile password sign' }),
  t('account.syncSettings', 'account', 'Sync settings to my account', 'Saves preferences on the server when you are signed in.', true, { requires: 'Requires the AWprox X server' }),

  // ---- chat
  t('chat.notifications', 'chat', 'Desktop notifications', 'Show a notification for new messages when the tab is in the background.', false, { requires: 'Requires browser notification permission', device: true }),
  t('chat.sounds', 'chat', 'Message sounds', 'Play a short sound for incoming messages.', true, { device: true }),
  t('chat.readReceipts', 'chat', 'Send read receipts', 'Let people know when you have read their messages.', true),
  t('chat.typing', 'chat', 'Send typing indicators', 'Show others when you are typing.', true),
  s('chat.presence', 'chat', 'Online status', 'Who can see that you are online.', 'online', [
    { value: 'online', label: 'Online' }, { value: 'away', label: 'Away' }, { value: 'invisible', label: 'Appear offline' },
  ]),
  t('chat.enterToSend', 'chat', 'Enter sends message', 'When off, Ctrl+Enter sends and Enter adds a new line.', true),

  // ---- privacy
  t('privacy.incognitoDefault', 'privacy', 'Open new tabs in incognito', 'Incognito tabs are not saved to history.', false),
  t('privacy.clearOnExit', 'privacy', 'Clear browsing data when closing', 'Removes history and proxy site data when you close the page.', false),
  a('privacy.clearHistory', 'privacy', 'Clear browsing history', 'Deletes the pages you have visited on this device.', 'clear-history'),
  a('privacy.clearSiteData', 'privacy', 'Clear proxy site data', 'Removes cookies and storage kept for proxied sites.', 'clear-site-data'),
  a('privacy.clearDownloads', 'privacy', 'Clear downloads list', 'Removes the download log. Files already saved are not touched.', 'clear-downloads'),
  a('privacy.wipe', 'privacy', 'Erase all AWprox data on this device', 'Settings, files, notes, bookmarks, history and the local profile.', 'wipe-data', { danger: true }),

  // ---- security
  s('security.lockMinutes', 'security', 'Lock after inactivity', 'Show the lock screen after this long without input.', '0', [
    { value: '0', label: 'Never' }, { value: '1', label: '1 minute' }, { value: '5', label: '5 minutes' }, { value: '15', label: '15 minutes' }, { value: '30', label: '30 minutes' },
  ], { device: true }),
  a('security.pin', 'security', 'Lock screen PIN', 'Set, change or remove the PIN that unlocks this desktop.', 'set-pin', { device: true }),
  a('security.sessions', 'security', 'Signed-in devices', 'See and sign out sessions on your account.', 'sessions', { requires: 'Requires the AWprox X server and an account' }),

  // ---- performance
  t('performance.lowPower', 'performance', 'Low power mode', 'Turns off blur, animations and animated wallpapers.', false, { keywords: 'battery slow lag fast' }),
  t('performance.fps', 'performance', 'Show frame rate counter', 'Small overlay with the current frames per second.', false, { device: true }),
  t('performance.preload', 'performance', 'Preload proxy engine', 'Download the proxy engine in the background so browsing starts faster.', true),

  // ---- startup
  t('startup.boot', 'startup', 'Boot animation', 'Short AWprox logo animation when the desktop, the home page or the proxy browser starts.', true),
  t('startup.restoreSession', 'startup', 'Restore windows', 'Reopen the windows you had open last time.', true),
  c('startup.apps', 'startup', 'Startup apps', 'Apps that open automatically after you sign in.', 'startup-apps', []),
  a('startup.setup', 'startup', 'Restart setup', 'Run the first-time setup wizard again.', 'restart-setup'),
  a('startup.export', 'startup', 'Export settings', 'Download your settings as a file.', 'export-settings'),
  a('startup.import', 'startup', 'Import settings', 'Restore settings from a file.', 'import-settings'),
  a('startup.reset', 'startup', 'Reset all settings', 'Restores defaults. Your files and notes are kept.', 'reset-settings', { danger: true }),
];

export const SETTINGS_BY_ID = new Map(SETTINGS.map((it) => [it.id, it]));

export function defaults() {
  const out = {};
  for (const it of SETTINGS) if (it.type !== 'action') out[it.id] = it.default;
  return out;
}

export function searchSettings(query) {
  const q = query.trim().toLowerCase();
  if (!q) return SETTINGS;
  const terms = q.split(/\s+/);
  return SETTINGS.filter((it) => {
    const hay = `${it.label} ${it.desc} ${it.cat} ${it.keywords || ''} ${it.requires || ''}`.toLowerCase();
    return terms.every((term) => hay.includes(term));
  });
}
