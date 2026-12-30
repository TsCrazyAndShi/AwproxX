/* The apps that ship with AWprox OS. Each app loads lazily the first time it is opened. */
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { auth } from '../core/auth.js';
import { shortcuts } from '../proxy/shortcuts.js';
import { MOVIE_SITES, shippedIconUrl } from '../proxy/shortcut-sites.js';
import { cachedIcon } from '../proxy/site-icons.js';

export const APPS = [
  { id: 'browser', name: 'Browser', icon: 'globe', color: ['#5b8cff', '#2740b3'], size: [1180, 740], minSize: [520, 360], load: () => import('./apps/browser.js'), keywords: 'web proxy internet search' },
  { id: 'files', name: 'Files', icon: 'folder', color: ['#fbbf24', '#b45309'], size: [900, 580], minSize: [520, 360], load: () => import('./apps/files.js'), keywords: 'documents pictures downloads explorer storage' },
  { id: 'store', name: 'Games', icon: 'gamepad', color: ['#a78bfa', '#5b21b6'], size: [1240, 780], minSize: [620, 420], load: () => import('./apps/store.js'), keywords: 'games now.gg android cloud gaming play roblox' },
  { id: 'movies', name: 'Movies', icon: 'video', color: ['#f87171', '#991b1b'], size: [1080, 720], minSize: [520, 400], load: () => import('./apps/movies.js'), keywords: 'films cinema watch video tv free classic public domain stream tubi pluto plex' },
  { id: 'soundboard', name: 'Soundboard', icon: 'volume', color: ['#f472b6', '#9d174d'], size: [860, 640], minSize: [360, 320], load: () => import('./apps/soundboard.js'), keywords: 'sounds sound effects buttons funny applause airhorn drum roll animals music' },
  { id: 'ai', name: 'AI', icon: 'sparkles', color: ['#63e5cf', '#0f766e'], size: [1000, 700], minSize: [520, 400], load: () => import('./apps/ai.js'), keywords: 'ai chat assistant openrouter models gpt llama gemma free questions homework' },
  { id: 'updates', name: 'Updates', icon: 'bell', color: ['#fbbf24', '#b45309'], size: [760, 640], minSize: [420, 360], load: () => import('./apps/updates.js'), keywords: 'update log changelog news whats new changes' },
  { id: 'messenger', name: 'Messenger', icon: 'message', color: ['#34d399', '#047857'], size: [1020, 680], minSize: [560, 400], load: () => import('./apps/messenger.js'), keywords: 'chat messages calls video voice friends groups' },
  { id: 'terminal', name: 'Terminal', icon: 'terminal', color: ['#63e5cf', '#0f766e'], size: [780, 480], minSize: [420, 260], load: () => import('./apps/terminal.js'), keywords: 'shell command line console cli' },
  { id: 'taskmgr', name: 'Task Manager', icon: 'activity', color: ['#60a5fa', '#1e40af'], size: [740, 520], minSize: [460, 320], load: () => import('./apps/taskmgr.js'), keywords: 'processes windows memory performance monitor end task' },
  { id: 'notes', name: 'Notes', icon: 'note', color: ['#facc15', '#a16207'], size: [860, 600], minSize: [460, 320], load: () => import('./apps/notes.js'), keywords: 'text markdown write' },
  { id: 'calculator', name: 'Calculator', icon: 'calculator', color: ['#94a3b8', '#334155'], size: [340, 520], minSize: [300, 440], load: () => import('./apps/calculator.js'), keywords: 'math scientific' },
  { id: 'settings', name: 'Settings', icon: 'settings', color: ['#9ca3af', '#374151'], size: [980, 660], minSize: [560, 400], load: () => import('./apps/settings.js'), keywords: 'preferences appearance wallpaper dock proxy privacy security startup account' },
  { id: 'about', name: 'About', icon: 'info', color: ['#38bdf8', '#075985'], size: [540, 660], minSize: [420, 420], load: () => import('./apps/about.js'), keywords: 'system version device storage' },
];

export const APP_BY_ID = new Map(APPS.map((a) => [a.id, a]));
// Opens files out of Files and off the desktop. Nothing to start by itself, so it is not in APPS and not in Start.
APP_BY_ID.set('viewer', { id: 'viewer', name: 'Viewer', icon: 'image', color: ['#60a5fa', '#1e40af'], img: '/img/apps/picture.webp', size: [900, 640], minSize: [360, 300], load: () => import('./apps/viewer.js') });

// The staff panel only exists for staff. Its name and colour follow the role, and it joins or leaves the live
// registry (so launcher, dock, desktop and Settings all agree) whenever the signed-in account changes.
const STAFF_LOOK = { owner: ['Owner Panel', ['#fbbf24', '#b45309']], coowner: ['Co-owner Panel', ['#c084fc', '#6b21a8']], admin: ['Admin Panel', ['#63e5cf', '#0f766e']] };
const staffRole = () => (STAFF_LOOK[auth.user?.role] ? auth.user.role : '');
const STAFF_APP = {
  id: 'staff',
  icon: 'shield-check',
  size: [1120, 740],
  minSize: [560, 420],
  load: () => import('./apps/staff.js'),
  keywords: 'staff admin owner coowner co-owner moderation users roles reports updates server panel console',
  get name() { return STAFF_LOOK[staffRole()]?.[0] || 'Staff Panel'; },
  get color() { return STAFF_LOOK[staffRole()]?.[1] || ['#63e5cf', '#0f766e']; },
};

const ABUSE_APP = { id: 'abuse', name: 'Admin Abuse', icon: 'zap', color: ['#fb7185', '#9f1239'], size: [1080, 720], minSize: [520, 400], load: () => import('./apps/abuse.js'), keywords: 'admin abuse effects disto chaos events confetti shake staff' };
// The files of the server, a terminal and a restart, for the owner alone, who needs a passcode besides (server/ide.js decides, not this list).
const IDE_APP = { id: 'ide', name: 'IDE', single: true, icon: 'code', color: ['#38bdf8', '#075985'], size: [1180, 760], minSize: [420, 360], load: () => import('./apps/ide.js'), keywords: 'ide code editor files server terminal shell codebase restart owner' };
// Every built-in app has a picture (Fluent 3D, see public/img/apps/LICENSE.txt).
for (const a of [...APPS, STAFF_APP, ABUSE_APP]) a.img = `/img/apps/${a.id}.webp`;

/** Adds or removes the staff apps, and the owner's IDE, to match the signed-in role. Returns true when the app list changed. */
export function syncStaffApp() {
  if (auth.offline) return false; // a server that does not answer says nothing about who is signed in
  const want = [...(staffRole() ? [STAFF_APP, ABUSE_APP] : []), ...(auth.user?.role === 'owner' ? [IDE_APP] : [])];
  const have = APPS.filter((x) => x === STAFF_APP || x === ABUSE_APP || x === IDE_APP);
  if (want.length === have.length) return false;
  for (const x of have) { APPS.splice(APPS.indexOf(x), 1); APP_BY_ID.delete(x.id); }
  APPS.splice(APPS.length - 1, 0, ...want);
  for (const x of want) APP_BY_ID.set(x.id, x);
  window.dispatchEvent(new Event('awx:apps'));
  return true;
}
auth.on('change', syncStaffApp);
syncStaffApp();

/** A site (a shortcut, or a free movie site) as an app of its own: its own window and taskbar button showing only the
 * site (apps/site.js), the way a game opens on its game screen rather than in the Browser. Not in APPS, so not in Start. */
export function siteApp(s) {
  const id = `site:${s.url}`;
  const app = APP_BY_ID.get(id) || { id, url: s.url, icon: 'globe', color: ['#5b8cff', '#2740b3'], size: [1180, 740], minSize: [420, 320], load: () => import('./apps/site.js') };
  app.name = s.name;
  app.img = s.id ? shippedIconUrl(s.icon || s.id) : cachedIcon(s.url) || undefined;
  APP_BY_ID.set(id, app);
  return app;
}
// Known from the start, so a site window restored after a restart, or a site pinned to the taskbar, finds its app.
const syncSites = () => [...MOVIE_SITES, ...shortcuts.all()].forEach(siteApp);
shortcuts.onChange(syncSites);
syncSites();

/** The app's picture, or (for an app without one) a rounded gradient tile with its icon. */
export function appTile(app, size = 48) {
  if (app.img) return h('span', { class: 'app-tile pic', style: { width: `${size}px`, height: `${size}px` } }, h('img', { src: app.img, alt: '', decoding: 'async', draggable: 'false' }));
  const el = h('span', { class: 'app-tile', style: { width: `${size}px`, height: `${size}px`, background: `linear-gradient(145deg, ${app.color[0]}, ${app.color[1]})`, borderRadius: `${Math.round(size * 0.26)}px` } }, icon(app.icon));
  el.firstChild.style.width = el.firstChild.style.height = `${Math.round(size * 0.52)}px`;
  return el;
}
