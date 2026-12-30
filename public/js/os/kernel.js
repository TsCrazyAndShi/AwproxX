/* AWprox OS kernel: boot, startup console, first-run wizard, lock screen, recovery mode and the running desktop. */
import { motionOn, sleep } from '../core/dom.js';
import { prefs } from '../core/prefs.js';
import { auth } from '../core/auth.js';
import { post } from '../core/api.js';
import { local, storageStatus } from '../core/storage.js';
import { toast, closeMenu } from '../core/ui.js';
import { CATEGORIES, searchSettings } from '../core/settings-schema.js';
import { handleResetLink } from '../ui/account.js';
import { BootScreen } from './boot.js';
import { showLockScreen } from './lock.js';
import { showRecovery, eraseEverything } from './recovery.js';
import { runWizard } from './wizard.js';
import { Desktop } from './desktop.js';
import { vfs } from './vfs.js';
import { profile } from './profile.js';
import { wallpaperCss } from './wallpapers.js';
import { viewUrl, setViewUrl, go } from '../core/views.js';
import { playSound } from './sounds.js';
import { tr } from '../core/i18n.js';

let shiftHeld = false;
document.addEventListener('keydown', (e) => { if (e.key === 'Shift') shiftHeld = true; }, { once: true });

export async function startOS() {
  const params = viewUrl().searchParams; // the OS may be open in place at the XDS address (core/views.js)
  const safe = params.has('safe');
  if (params.has('recovery') || params.has('console')) setViewUrl(safe ? '/os?safe=1' : '/os'); // asked for once: a later restart starts normally
  const layer = document.getElementById('os-layer');
  const desktopRoot = document.getElementById('os-desktop');
  if (safe) document.documentElement.dataset.safe = '1';

  // A previous start that never finished counts as a failure; two in a row offers recovery.
  const pending = local.get('os.boot.pending');
  let fails = Number(local.get('os.boot.fails', 0)) || 0;
  if (pending) { fails++; local.set('os.boot.fails', fails); }
  local.set('os.boot.pending', { at: Date.now() });

  let desktop = null;
  let results = [];
  /** Fades away what covers the desktop: boot screen, setup, lock screen or console. */
  const clearLayer = () => {
    const gone = [...layer.children];
    layer.classList.add('leaving');
    setTimeout(() => {
      gone.forEach((el) => el.remove());
      layer.classList.remove('leaving');
      layer.hidden = !layer.childElementCount; // the screen may have been locked meanwhile
    }, motionOn() ? 340 : 0);
  };
  const categoryName = new Map(CATEGORIES.map((c) => [c.id, c.label]));
  const os = {
    profile, vfs, auth, prefs,
    get desktop() { return desktop; },
    notify: (o) => desktop?.notify(o),
    async openFile(node) { const m = await import('./apps/files.js'); return m.openFile(os, node); },
    restart: () => location.reload(),
    recovery: () => openRecovery([]),
    restartSetup() {
      profile.patch({ setupDone: false, setupStep: 0, setupDraft: {} });
      location.reload();
    },
    async wipe() {
      await eraseEverything();
      go('/os'); // comes back up, fresh, in the XDS Global page
    },
    /** The settings that match, for Start. */
    settingsIndex: (q) => searchSettings(q, tr).map((i) => ({ id: i.id, label: i.label, cat: categoryName.get(i.cat) })),
    async lock(reason = '') {
      if (!desktop) return;
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); // a full-screen window would show over the lock screen
      if (layer.querySelector('.lock')) return;
      desktop.closeAll();
      closeMenu();
      const under = [...layer.children, ...document.querySelectorAll('.modal-backdrop')]; // the console, open dialogs: not to be seen or reached until then
      for (const el of [desktop.root, ...under]) el.inert = true;
      layer.hidden = false;
      await showLockScreen(layer, { reason });
      playSound('unlock');
      for (const el of under) el.inert = false;
      desktop.resetIdle();
      if (layer.querySelector('.con')) { layer.querySelector('.lock').remove(); layer.querySelector('.term-input')?.focus(); return; } // the console is still open under it
      desktop.root.inert = false;
      clearLayer();
    },
    /** The startup console, over the desktop (js/os/console.js). */
    async console() {
      if (!desktop || layer.querySelector('.con')) return;
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      desktop.closeAll();
      desktop.root.inert = true;
      layer.hidden = false;
      const { openConsole } = await import('./console.js');
      if (layer.querySelector('.lock')) return; // locked meanwhile: unlocking leads to the desktop
      const choice = await openConsole(layer, os, { results });
      if (layer.querySelector('.lock')) { layer.querySelector('.con').remove(); return; }
      if (leave(choice)) return;
      desktop.root.inert = false;
      clearLayer();
    },
  };
  window.__os = os;

  /** What was asked for in the console: false to go on to the desktop, true when something else takes over. */
  const leave = (choice) => {
    if (choice === 'recovery') openRecovery(results);
    else if (choice === 'safe') go('/os?safe=1');
    else if (choice === 'restart') location.reload();
    else return false;
    return true;
  };

  // ---------------------------------------------------------------- boot
  layer.hidden = false;
  const consoleMode = safe ? 'key' : prefs.get('startup.console');
  const screen = new BootScreen(layer, { animate: prefs.get('startup.boot') && !safe, hint: consoleMode !== 'off' });
  const t0 = performance.now();
  const steps = [
    { label: 'Checking browser storage', run: async () => {
      const st = await storageStatus();
      if (!st.localStorage && !st.indexedDB) return { warn: true, detail: 'blocked: nothing will be saved' };
      if (!st.localStorage) return { warn: true, detail: 'settings will not be saved' };
      if (!st.indexedDB) return { warn: true, detail: 'files will not be saved' };
      return 'ok';
    } },
    { label: 'Loading settings', run: async () => `${Object.keys(prefs.values).length} settings` },
    { label: 'Starting the file system', run: async () => { await vfs.init(); const s = vfs.stats(); return vfs.persistent ? `${s.files} file${s.files === 1 ? '' : 's'}` : { warn: true, detail: 'running in memory only' }; } },
    { label: 'Contacting the AWprox X server', optional: true, run: async () => { await auth.refresh(); if (auth.offline) return { warn: true, detail: 'not reachable: local features only' }; return auth.user ? `signed in as ${auth.user.username}` : 'online'; } },
    { label: 'Checking proxy support', optional: true, run: async () => (window.isSecureContext && 'serviceWorker' in navigator ? 'ready' : { warn: true, detail: window.isSecureContext ? 'service workers unavailable' : 'needs https or localhost' }) },
    { label: 'Preparing your desktop', run: async () => { await wallpaperCss(prefs.get('wallpaper.id'), prefs.get('appearance.theme')); return 'ready'; } },
  ];
  const booted = await screen.run(steps);
  results = booted.results;
  while (screen.animate && motionOn() && !screen.wantsConsole && performance.now() - t0 < 1700) await sleep(50); // the logo finishes drawing itself

  // ---------------------------------------------------------------- recovery decisions
  const wantsRecovery = params.has('recovery') || shiftHeld || booted.failed || fails >= 2;
  if (wantsRecovery) {
    const why = params.has('recovery') ? 'Recovery mode was requested.' : shiftHeld ? 'Shift was held during start.' : booted.failed ? 'A startup step failed.' : 'The last start did not finish.';
    const choice = await screen.choose(`${why} Open recovery mode, or continue normally?`, [{ id: 'recovery', label: 'Open recovery mode', primary: true }, { id: 'continue', label: 'Continue to the desktop' }]);
    if (choice === 'recovery') {
      await screen.fadeOut();
      // Erasing takes the PIN away but not the account's cookie. So it signs out first, or anybody could erase the PIN and then read the chats.
      const onErase = async () => { await post('/api/auth/logout', {}); await os.wipe(); };
      if (profile.hasPin) await showLockScreen(layer, { reason: 'Recovery mode opens with the PIN.', onErase });
      await openRecovery(results);
      return;
    }
    local.set('os.boot.fails', 0);
  }

  // ---------------------------------------------------------------- recovery screen
  async function openRecovery(res) {
    layer.hidden = false;
    desktop?.destroy();
    if (desktopRoot) desktopRoot.hidden = true;
    await showRecovery(layer, { results: res, onExit: (what) => { local.set('os.boot.fails', 0); local.remove('os.boot.pending'); go(what === 'safe' ? '/os?safe=1' : '/os'); } });
  }

  // ---------------------------------------------------------------- setup, lock, desktop
  const wantsConsole = screen.wantsConsole || params.has('console') || consoleMode === 'always';
  if (wantsConsole || !profile.data.setupDone || profile.hasPin) await screen.fadeOut(); else screen.stopListening();
  if (profile.hasPin) await showLockScreen(layer); // before the console and setup too: both can change this desktop
  if (wantsConsole) {
    local.set('os.boot.fails', 0);
    local.remove('os.boot.pending'); // reached: a restart from here is no failed start
    const { openConsole } = await import('./console.js');
    layer.replaceChildren();
    if (leave(await openConsole(layer, os, { results, starting: true }))) return;
  }
  if (!profile.data.setupDone) await runWizard(layer);

  desktopRoot.hidden = false;
  desktop = new Desktop(desktopRoot, os);
  desktop.mount();
  playSound('startup');
  document.addEventListener('awx:error', () => playSound('error')); // an error message (core/ui.js toast)
  clearLayer();

  if (!safe) {
    await desktop.restoreSession();
    await desktop.runStartupApps(); // skips apps that a restored window already opened
  }
  local.remove('os.boot.pending');
  local.set('os.boot.fails', 0);

  handleResetLink();
  if (safe) toast('Safe mode', { body: 'Startup apps and saved windows were skipped for this session.', type: 'warn', timeout: 6000 });
  const first = !local.get('os.welcomed');
  if (first) {
    local.set('os.welcomed', true);
    desktop.notify({ title: `Welcome, ${auth.user?.displayName || profile.data.displayName || 'there'}`, body: 'Press Alt+Space for the Start menu. Right-click the taskbar for options.', appId: 'settings' });
  }
  window.addEventListener('beforeunload', () => desktop.saveSession());
  return os;
}
