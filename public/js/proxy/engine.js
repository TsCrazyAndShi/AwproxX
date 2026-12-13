/* Which proxy engine (Scramjet, Ultraviolet or Rammerhead) is in use. A game link can ask for a specific engine for this tab only;
 * that choice is kept in sessionStorage and never overwrites the engine saved in Settings. A manual change wins. */
import { prefs } from '../core/prefs.js';

const KEY = 'awx.engineOverride';
export const ENGINES = ['scramjet', 'ultraviolet', 'rammerhead'];
export const ENGINE_NAMES = { scramjet: 'Scramjet', ultraviolet: 'Ultraviolet', rammerhead: 'Rammerhead' };
const valid = (v) => ENGINES.includes(v);

export function engineChoice() {
  try { const v = sessionStorage.getItem(KEY); if (valid(v)) return v; } catch { /* storage blocked */ }
  return prefs.get('browser.engine');
}

export function setEngineOverride(engine) {
  try { if (valid(engine)) sessionStorage.setItem(KEY, engine); else sessionStorage.removeItem(KEY); } catch { /* storage blocked */ }
}

prefs.on('change:browser.engine', () => setEngineOverride(null));
