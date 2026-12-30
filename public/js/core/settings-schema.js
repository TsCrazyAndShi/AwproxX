/* Declarative settings registry. Every entry is implemented by a module that subscribes to prefs.
 * Fields: id, cat, label, desc, type (toggle|select|range|text|custom|action), default, options, min, max,
 * step, unit, placeholder, requires (label for external hosting/accounts), device (never synced to the account),
 * keywords (extra search terms), renderer (for type=custom, or another look for a select), action (for type=action),
 * verb (what the button of an action says),
 * part (a heading: this setting begins a new card in its category), needs ([id, value]: shown only while that one is set so). */

/** In the order of the menu, under the headings of their groups. */
export const CATEGORIES = [
  { id: 'appearance', group: 'Look and feel', label: 'Appearance', icon: 'palette', desc: 'Theme, accent colour, text size and effects' },
  { id: 'wallpaper', group: 'Look and feel', label: 'Wallpaper', icon: 'wallpaper', desc: 'Desktop background and dimming' },
  { id: 'dock', group: 'Look and feel', label: 'Taskbar and desktop', icon: 'layout', desc: 'Style, size, pinned apps and desktop icons' },
  { id: 'sound', group: 'Look and feel', label: 'Sound', icon: 'volume', desc: 'What makes a sound, which one, and how loud' },
  { id: 'browser', group: 'Internet', label: 'Browser', icon: 'globe', desc: 'Search, tabs and history' },
  { id: 'proxy', group: 'Internet', label: 'Proxy', icon: 'shield', desc: 'Connection, Tor, ad blocking and diagnostics' },
  { id: 'privacy', group: 'Internet', label: 'Privacy', icon: 'incognito', desc: 'History, site data and incognito' },
  { id: 'cloak', group: 'Internet', label: 'Tab cloak and panic key', icon: 'eye-off', desc: 'Tab title and icon, about:blank and blob: tabs, and a panic key' },
  { id: 'account', group: 'People', label: 'Account', icon: 'user', desc: 'Sign in, profile and sync' },
  { id: 'chat', group: 'People', label: 'Chat', icon: 'message', desc: 'Messenger notifications and privacy' },
  { id: 'events', group: 'People', label: 'Live events', icon: 'sparkles', desc: 'Epilepsy mode, admin events, sound and staff messages' },
  { id: 'security', group: 'System', label: 'Security', icon: 'lock', desc: 'Lock screen, PIN, sessions and post-quantum protection' },
  { id: 'performance', group: 'System', label: 'Performance', icon: 'zap', desc: 'Effects, preloading and diagnostics overlay' },
  { id: 'startup', group: 'System', label: 'Startup', icon: 'power', desc: 'Boot, startup console, restore and first-run setup' },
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
  { value: 'fr-FR', label: 'Français (France)' },
  { value: 'es-ES', label: 'Español (España)' },
  { value: 'pt-BR', label: 'Português (Brasil)' },
  { value: 'it-IT', label: 'Italiano (Italia)' },
  { value: 'nl-NL', label: 'Nederlands (Nederland)' },
  { value: 'ja-JP', label: '日本語 (日本)' },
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
  ], { renderer: 'theme', keywords: 'dark light black mode colour color' }),
  c('appearance.accent', 'appearance', 'Accent colour', 'Used for buttons, highlights and focus rings.', 'accent', 'teal', { keywords: 'color teal crimson red blue' }),
  t('appearance.glass', 'appearance', 'Glass transparency', 'Blurred translucent panels. Turn off for solid panels.', true, { keywords: 'blur transparency acrylic' }),
  t('appearance.animations', 'appearance', 'Animations', 'Window, menu and page transitions.', true, { part: 'Motion and text', keywords: 'motion transitions reduce' }),
  r('appearance.fontScale', 'appearance', 'Text size', 'Scales the whole interface.', 100, 85, 130, 5, '%', { keywords: 'font zoom size accessibility' }),
  s('appearance.locale', 'appearance', 'Language and region', 'The language of AWprox, and how dates, times and numbers look.', 'auto', LOCALES, { part: 'Region', keywords: 'language region locale format translate deutsch français español português italiano nederlands 日本語' }),
  t('appearance.clock24', 'appearance', '24-hour clock', 'Applies to the status bar and lock screen.', false, { keywords: 'time format', regional: true }), // until somebody chooses, core/i18n.js sets the region's

  // ---- wallpaper
  c('wallpaper.id', 'wallpaper', 'Wallpaper', 'Pick a built-in wallpaper or upload your own image.', 'wallpaper', 'tideline', { keywords: 'background desktop image' }),
  t('sound.effects', 'sound', 'System sounds', 'Short sounds when AWprox OS starts, windows open and close, notifications arrive, errors happen and the screen unlocks.', true, { keywords: 'audio sound effects beep chime' }),
  t('sound.proxy', 'sound', 'Proxy browser sounds', 'Quiet sounds for a new or closed tab, a page that opened or could not open, a download, and when the proxy connects.', true, { keywords: 'audio sound effects tab page download connected' }),
  r('sound.volume', 'sound', 'Volume', 'For system sounds, the proxy browser and the Soundboard app.', 60, 0, 100, 5, '%', { keywords: 'audio loud quiet' }),
  c('sound.picks', 'sound', 'Choose the sounds', 'Give any of them another sound, one of your own, or none.', 'sound-picks', {}, { keywords: 'custom own file change sound effects' }),
  r('wallpaper.dim', 'wallpaper', 'Dim wallpaper', 'Darkens the wallpaper so windows stand out.', 18, 0, 70, 1, '%', { part: 'Adjust it' }),
  r('wallpaper.blur', 'wallpaper', 'Blur wallpaper', 'Softens the wallpaper behind the desktop.', 0, 0, 24, 1, 'px'),
  t('wallpaper.animated', 'wallpaper', 'Animated wallpaper', 'Slow ambient motion on built-in wallpapers. Respects reduced motion.', true),

  // ---- dock
  s('dock.style', 'dock', 'Taskbar style', 'A floating taskbar docks to the edge while a window is maximized.', 'floating', [
    { value: 'floating', label: 'Floating' }, { value: 'full', label: 'Full width' },
  ], { keywords: 'dock bar look' }),
  s('dock.align', 'dock', 'Apps on the taskbar', 'Where Start and the apps sit.', 'center', [
    { value: 'center', label: 'In the middle' }, { value: 'left', label: 'At the left' },
  ], { keywords: 'dock align centre center left position' }),
  s('dock.size', 'dock', 'Taskbar size', '', 'medium', [
    { value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' },
  ], { keywords: 'dock height big' }),
  t('dock.autohide', 'dock', 'Auto-hide taskbar', 'Hide the taskbar until the pointer reaches the bottom edge.', false),
  t('dock.labels', 'dock', 'Show app names', 'Show a label when hovering a taskbar icon.', true),
  t('dock.indicators', 'dock', 'Running indicators', 'A line under apps that have open windows.', true),
  t('desktop.icons', 'dock', 'Desktop icons', 'Show app shortcuts and the files in your Desktop folder on the desktop.', true, { part: 'Desktop' }),
  s('desktop.iconSize', 'dock', 'Icon size', 'For the icons on the desktop.', 'medium', [
    { value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' },
  ], { keywords: 'desktop icons big' }),
  c('dock.pinned', 'dock', 'Pinned apps', 'Choose which apps live in the taskbar and their order.', 'dock-pinned', DEFAULT_PINNED, { part: 'Pinned apps' }),

  // ---- browser
  s('browser.searchEngine', 'browser', 'Search engine', 'Used when you type words instead of a web address.', 'duckduckgo', SEARCH_ENGINES.map((e) => ({ value: e.id, label: e.label }))),
  x('browser.customSearch', 'browser', 'Custom search URL', 'Use %s where the search words go, for example https://example.com/?q=%s', '', { needs: ['browser.searchEngine', 'custom'], placeholder: 'https://example.com/search?q=%s' }),
  x('browser.homepage', 'browser', 'Home page', 'Leave empty for the AWprox start page.', '', { placeholder: 'https://example.com' }),
  c('browser.shortcuts', 'browser', 'Site shortcuts', 'The sites on the new tab page and the AWprox OS desktop. Right-click one there to rename, move or remove it.', 'site-shortcuts', null, { keywords: 'youtube discord tiktok instagram reddit new tab desktop shortcuts' }),
  t('browser.restoreTabs', 'browser', 'Restore tabs on start', 'Reopen the tabs from your last session.', true, { part: 'Tabs and history' }),
  t('browser.saveHistory', 'browser', 'Save browsing history', 'History stays on this device.', true),
  t('browser.showBookmarksBar', 'browser', 'Show bookmarks bar', 'Quick access to favourites under the address bar.', true),
  s('browser.urlDisplay', 'browser', 'Address bar display', 'How the page address is shown in the address bar.', 'full', [
    { value: 'full', label: 'Full address' }, { value: 'simplified', label: 'Simplified (hide https://)' }, { value: 'domain', label: 'Domain only' },
  ], { part: 'Address bar and this tab', keywords: 'url appearance' }),
  t('browser.tabMirror', 'browser', 'Mirror page title and icon on this tab', 'The browser tab shows the title and favicon of the active page.', false, { keywords: 'tab title favicon cloak' }),
  x('browser.tabTitle', 'browser', 'Custom tab title', 'Shown on the proxy browser tab when mirroring is off. Tab cloak (its own settings section) overrides this on every page.', '', { placeholder: 'AWprox', keywords: 'tab title' }),
  s('browser.tabIcon', 'browser', 'Tab icon', 'Icon shown on this browser tab when mirroring is off.', 'default', [
    { value: 'default', label: 'AWprox' }, { value: 'globe', label: 'Globe' }, { value: 'document', label: 'Document' }, { value: 'notes', label: 'Notes' }, { value: 'calculator', label: 'Calculator' },
  ], { keywords: 'favicon icon' }),

  c('account.syncData', 'account', 'Sync across devices', 'Keep your settings, notes and text files, bookmarks, AI chats, game library, calculator history and cloak settings on your account, so every device you sign in on has them.', 'sync-center', { disabled: [] }, { keywords: 'sync devices account cloud backup notes bookmarks across devices' }),

  // ---- live events
  t('events.epilepsy', 'events', 'Epilepsy mode', 'Blocks every admin event on this device, such as Disto, Disco and Confetti, and turns off animations across AWprox. It cannot change other websites or games you open.', false, { keywords: 'epilepsy seizure photosensitive flashing flicker strobe safe accessibility admin abuse effects disto events turn off disable motion' }),
  t('events.sound', 'events', 'Allow sound in events', 'A few events can play a quiet sound. Off unless you turn it on.', false, { keywords: 'audio volume disto noise' }),
  t('events.messages', 'events', 'Show staff messages', 'Show notes and photos from the staff on the desktop, new tab and home pages.', true, { keywords: 'admin owner message home screen photo' }),

  // ---- tab cloak
  c('cloak.config', 'cloak', 'Tab cloak', 'Change the title and icon this browser tab shows, or open the page in an about:blank or blob: tab.', 'tab-cloak', { on: false, title: '', icon: 'default', href: '' }, { device: true, // synced through account sync instead (it can be bigger than the settings blob)
     keywords: 'cloak disguise hide tab title favicon icon about:blank blob address url rename' }),

  c('panic.config', 'cloak', 'Panic key', 'One keystroke that hides the screen, closes the tab, or leaves for another page, and a backup key that shows a Chromebook-style desktop with working apps.', 'panic-key', { on: false, combo: 'Alt+Shift+KeyX', action: 'hide', url: '', silence: true, backup: false, backupCombo: 'Alt+Shift+KeyC' }, { device: true, keywords: 'panic key hotkey shortcut hide boss close tab quick backup chromebook chrome os decoy desktop' }),

  // ---- proxy
  c('proxy.profile', 'proxy', 'Connection', 'Browse straight from this server, or through Tor or I2P (signed-in accounts only).', 'proxy-profiles', 'builtin', { device: true, keywords: 'server connect tor onion i2p eepsite' }),
  t('proxy.blockAds', 'proxy', 'Block ads and trackers', 'Stops proxied pages from loading known ad and tracking addresses, so pages load with far fewer requests. A site that needs one of them may show a gap or ask you to turn this off. It pauses while a game screen is open, because now.gg will not start a game when its ads are blocked.', true, { part: 'While you browse', keywords: 'ad block adblock trackers fast speed privacy' }),
  t('proxy.autoConnect', 'proxy', 'Connect automatically', 'Start the proxy when the browser opens.', true, { part: 'Connecting' }),
  t('proxy.autoReconnect', 'proxy', 'Reconnect automatically', 'Try to reconnect when the server stops responding.', true),
  x('proxy.testUrl', 'proxy', 'Connection test URL', 'Fetched through the proxy when you run a connection test.', 'https://example.com/', { placeholder: 'https://example.com/' }),
  s('proxy.latencyInterval', 'proxy', 'Latency check', 'How often to measure server latency while connected.', '30', [
    { value: '0', label: 'Off' }, { value: '15', label: 'Every 15 seconds' }, { value: '30', label: 'Every 30 seconds' }, { value: '60', label: 'Every minute' },
  ]),
  x('proxy.remoteUrl', 'proxy', 'Remote browser URL', 'Optional cloud browser (for example a Neko or Kasm instance). Use {url} for the page address.', '', { part: 'More', requires: 'Requires an external remote-browser service', placeholder: 'https://browser.example.com/?url={url}', device: true, keywords: 'remote cloud browsing isolation' }),
  a('proxy.diagnostics', 'proxy', 'Run diagnostics', 'Checks the service worker and the server.', 'proxy-diagnostics', { verb: 'Run' }),


  // ---- account
  c('account.panel', 'account', 'Your account', 'Sign in to sync settings and use Messenger.', 'account', null, { requires: 'Requires the AWprox X server', keywords: 'login logout profile password sign' }),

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
  a('privacy.clearHistory', 'privacy', 'Clear browsing history', 'Deletes the pages you have visited on this device.', 'clear-history', { part: 'Clear now', verb: 'Clear' }),
  a('privacy.clearSiteData', 'privacy', 'Clear proxy site data', 'Removes cookies and storage kept for proxied sites.', 'clear-site-data', { verb: 'Clear' }),
  a('privacy.clearDownloads', 'privacy', 'Clear downloads list', 'Removes the download log. Files already saved are not touched.', 'clear-downloads', { verb: 'Clear' }),
  a('privacy.wipe', 'privacy', 'Erase all AWprox data on this device', 'Settings, files, notes, bookmarks, history and the local profile.', 'wipe-data', { danger: true, verb: 'Erase' }),

  // ---- security
  s('security.lockMinutes', 'security', 'Lock after inactivity', 'Show the lock screen after this long without input.', '0', [
    { value: '0', label: 'Never' }, { value: '1', label: '1 minute' }, { value: '5', label: '5 minutes' }, { value: '15', label: '15 minutes' }, { value: '30', label: '30 minutes' },
  ], { device: true }),
  a('security.pin', 'security', 'Lock screen PIN', 'Set, change or remove the PIN that unlocks this desktop.', 'set-pin', { device: true, verb: 'Change' }),
  a('security.sessions', 'security', 'Signed-in devices', 'See and sign out sessions on your account.', 'sessions', { part: 'Your account', verb: 'Show', requires: 'Requires the AWprox X server and an account' }),
  c('security.pqc', 'security', 'Post-quantum protection', 'Whether your connections already use key exchange that quantum computers cannot break (ML-KEM).', 'pqc', null, { part: 'Encryption', device: true, keywords: 'quantum ml-kem kyber encryption tls https cryptography secure connection' }),

  // ---- performance
  t('performance.lowPower', 'performance', 'Low power mode', 'Turns off blur, animations and animated wallpapers.', false, { keywords: 'battery slow lag fast' }),
  t('performance.fps', 'performance', 'Show frame rate counter', 'Small overlay with the current frames per second.', false, { device: true }),
  t('performance.preload', 'performance', 'Start the proxy early', 'Start the proxy\'s service worker in the background so browsing starts faster.', true),

  // ---- startup
  t('startup.boot', 'startup', 'Boot animation', 'Short AWprox logo animation when the desktop, the home page or the proxy browser starts.', true),
  s('startup.console', 'startup', 'Startup console', 'A command line that opens before the desktop: startup settings, network, proxy, Tor, I2P and checks.', 'key', [
    { value: 'key', label: 'When I press Esc or F2 while it starts' }, { value: 'always', label: 'Every time' }, { value: 'off', label: 'Never' },
  ], { device: true, keywords: 'cli terminal command line boot shell bios' }),
  t('startup.restoreSession', 'startup', 'Restore windows', 'Reopen the windows you had open last time.', true),
  c('startup.apps', 'startup', 'Startup apps', 'Apps that open automatically after you sign in.', 'startup-apps', []),
  a('startup.openConsole', 'startup', 'Open the startup console', 'The command line for startup settings, network, proxy, Tor and I2P.', 'startup-console', { verb: 'Open', keywords: 'cli terminal' }),
  a('startup.setup', 'startup', 'Restart setup', 'Run the first-time setup wizard again.', 'restart-setup', { part: 'Setup and backup', verb: 'Restart' }),
  a('startup.export', 'startup', 'Export settings', 'Download your settings as a file.', 'export-settings', { verb: 'Export' }),
  a('startup.import', 'startup', 'Import settings', 'Restore settings from a file.', 'import-settings', { verb: 'Import' }),
  a('startup.reset', 'startup', 'Reset all settings', 'Restores defaults. Your files and notes are kept.', 'reset-settings', { danger: true, verb: 'Reset' }),
];

export const SETTINGS_BY_ID = new Map(SETTINGS.map((it) => [it.id, it]));

export function defaults() {
  const out = {};
  for (const it of SETTINGS) if (it.type !== 'action') out[it.id] = it.default;
  return out;
}

/** Whether two words differ by one letter at most: one wrong, one missing, one too many, or two swapped. */
function nearly(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const rest = (s, by) => s.slice(i + by);
  return rest(a, 1) === rest(b, 1) || rest(a, 1) === rest(b, 0) || rest(a, 0) === rest(b, 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(a, 2) === rest(b, 2));
}

const CATEGORY = new Map(CATEGORIES.map((cat) => [cat.id, cat.label]));

/** The settings that match every word, the best first: a name counts more than keywords, and those more than descriptions.
 * When none does, words with one wrong letter count too. `tr` (core/i18n.js) lets people search in their language; English always works. */
export function searchSettings(query, tr = (s) => s) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return SETTINGS;
  const rated = (rate) => SETTINGS.map((it) => ({ it, points: terms.map((term) => rate(it, term)) })).filter((r) => r.points.every(Boolean))
    .map((r) => ({ it: r.it, total: r.points.reduce((a, b) => a + b) })).sort((a, b) => b.total - a.total).map((r) => r.it);
  const hits = rated((it, term) => {
    const names = [it.label, tr(it.label)].map((s) => s.toLowerCase());
    if (names.some((n) => n.split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(term)))) return names.some((n) => n.startsWith(term)) ? 6 : 5;
    if (names.some((n) => n.includes(term))) return 4;
    if (`${it.keywords || ''}`.toLowerCase().includes(term)) return 3;
    return `${it.desc} ${tr(it.desc)} ${it.cat} ${it.requires || ''} ${CATEGORY.get(it.cat)} ${tr(CATEGORY.get(it.cat))}`.toLowerCase().includes(term) ? 1 : 0;
  });
  if (hits.length) return hits;
  return rated((it, term) => (term.length > 3 && `${it.label} ${it.keywords || ''}`.toLowerCase().split(/[^a-z0-9]+/).some((w) => nearly(term, w) || nearly(term, w.slice(0, term.length))) ? 1 : 0));
}
