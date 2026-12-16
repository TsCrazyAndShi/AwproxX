/* Which proxy engine (Rammerhead, Scramjet, Ultraviolet or AWprox's own) is in use. A game link can ask for a specific engine
 * for this tab only; that choice is kept in sessionStorage and never overwrites the engine saved in Settings. A manual
 * change wins. */
import { prefs } from '../core/prefs.js';
import { profiles } from './profiles.js';

const KEY = 'awx.engineOverride';
export const ENGINES = ['rammerhead', 'scramjet', 'ultraviolet', 'awprox'];
export const ENGINE_NAMES = { rammerhead: 'Rammerhead', scramjet: 'Scramjet', ultraviolet: 'Ultraviolet', awprox: 'AWprox' };
const valid = (v) => ENGINES.includes(v);

/** Rammerhead and AWprox fetch pages from this server itself, whichever server profile is chosen. */
export const onThisServer = (engine) => engine === 'rammerhead' || engine === 'awprox';

/**
 * Scramjet takes the place of the chosen engine where that engine cannot run: a server can turn Rammerhead off
 * (RAMMERHEAD_ENABLED=false; "still starting" is not "off"), and with a Tor `profile` only Scramjet or Ultraviolet go out
 * through Tor. The choice itself is kept, so turning Tor off brings it back.
 */
export const usableEngine = (engine, profile) =>
  (profile?.tor && onThisServer(engine)) || (engine === 'rammerhead' && profiles.info?.rammerhead?.enabled === false) ? 'scramjet' : engine;

export function engineChoice() {
  try { const v = sessionStorage.getItem(KEY); if (valid(v)) return usableEngine(v); } catch { /* storage blocked */ }
  return usableEngine(prefs.get('browser.engine'));
}

export function setEngineOverride(engine) {
  try { if (valid(engine)) sessionStorage.setItem(KEY, engine); else sessionStorage.removeItem(KEY); } catch { /* storage blocked */ }
}

prefs.on('change:browser.engine', () => setEngineOverride(null));
