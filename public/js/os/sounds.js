/* AWprox's own sounds: short tones made in the browser with Web Audio, for AWprox OS (start-up, windows, notifications,
 * errors, unlocking) and for the proxy browser (tabs, pages, downloads, connecting). Settings > Sound turns them off, sets the
 * volume and gives any of them another sound (sound/picks.js). They stay quiet while the panic screen is up, while the tab is
 * hidden, and until the person has clicked or typed on the page (browsers only allow sound after that). */
import { windowsAround } from '../core/dom.js';
import { prefs } from '../core/prefs.js';
import { isHidden } from '../core/panic.js';

// Each sound: when it plays, its switch in Settings, and its tone: a wave shape, a level and notes as [frequency in Hz, start in s, length in s].
export const SOUNDS = {
  startup: { label: 'AWprox OS starts', on: 'sound.effects', wave: 'sine', level: 0.5, notes: [[523.25, 0, 0.4], [659.25, 0.12, 0.4], [783.99, 0.24, 0.5], [1046.5, 0.36, 0.8]] },
  open: { label: 'A window opens', on: 'sound.effects', wave: 'sine', level: 0.22, notes: [[880, 0, 0.09], [1174.66, 0.05, 0.13]] },
  close: { label: 'A window closes', on: 'sound.effects', wave: 'sine', level: 0.2, notes: [[1046.5, 0, 0.08], [783.99, 0.05, 0.13]] },
  notify: { label: 'A notification', on: 'sound.effects', wave: 'triangle', level: 0.4, notes: [[987.77, 0, 0.2], [1318.51, 0.1, 0.32]] },
  error: { label: 'An error message', on: 'sound.effects', wave: 'square', level: 0.14, notes: [[233.08, 0, 0.14], [196, 0.13, 0.24]] },
  unlock: { label: 'The screen unlocks', on: 'sound.effects', wave: 'sine', level: 0.35, notes: [[659.25, 0, 0.13], [987.77, 0.08, 0.28]] },
  tabopen: { label: 'A new tab', on: 'sound.proxy', wave: 'sine', level: 0.15, notes: [[783.99, 0, 0.07], [1046.5, 0.045, 0.1]] },
  tabclose: { label: 'A closed tab', on: 'sound.proxy', wave: 'sine', level: 0.15, notes: [[880, 0, 0.07], [587.33, 0.045, 0.1]] },
  pageopen: { label: 'A page opened', on: 'sound.proxy', wave: 'sine', level: 0.16, notes: [[659.25, 0, 0.09], [880, 0.06, 0.16]] },
  pagefail: { label: 'A page could not open', on: 'sound.proxy', wave: 'triangle', level: 0.22, notes: [[329.63, 0, 0.14], [246.94, 0.12, 0.24]] },
  download: { label: 'A download', on: 'sound.proxy', wave: 'triangle', level: 0.2, notes: [[1046.5, 0, 0.08], [783.99, 0.07, 0.08], [587.33, 0.14, 0.2]] },
  connected: { label: 'The proxy connected', on: 'sound.proxy', wave: 'sine', level: 0.2, notes: [[587.33, 0, 0.12], [880, 0.09, 0.12], [1174.66, 0.18, 0.28]] },
};

let audio = null;
let file = null; // the <audio> of the last picked sound: a new one ends it
let turn = 0; // the last of the sounds: one that is still on its way when another starts comes too late
// When each was heard last, for all of AWprox in this tab: the OS's Browser window is a page of its own.
const last = ([...windowsAround()].at(-1).__awproxSounds ||= new Map());
for (const id of ['picks', 'effects', 'proxy']) prefs.on(`change:sound.${id}`, () => { turn += 1; file?.remove(); }); // it may be a whole song

/** Play one of the sounds above by name; true when its moment allowed it. */
export function playSound(name) {
  const s = SOUNDS[name];
  // An app in a window counts as clicked once the page around it was.
  if (!s || !prefs.get(s.on) || document.hidden || isHidden() || ![...windowsAround()].some((w) => w.navigator.userActivation?.hasBeenActive)) return false;
  const now = performance.timeOrigin + performance.now(); // the same clock in all of them
  // A burst (windows restored together) sounds once, and the start-up tune plays alone.
  if (now - (last.get(name) ?? -1e9) < 150 || (name !== 'startup' && now - (last.get('startup') ?? -1e9) < 2000)) return false;
  last.set(name, now);
  trySound(name);
  return true;
}

/** What Settings has for this sound: the person's pick, nothing, or the tone (also when the pick is gone). */
export async function trySound(name) {
  const pick = prefs.get('sound.picks')?.[name];
  if (pick === 'off') return;
  const mine = ++turn;
  const next = typeof pick === 'string' ? await import('../sound/player.js').then((m) => m.play(pick, 0.5)).catch(() => null) : null;
  if (mine !== turn) { next?.remove(); return; }
  file?.remove();
  file = next;
  if (!next && !isHidden()) tone(SOUNDS[name]);
}

function tone(s) {
  try {
    audio ||= new AudioContext();
    if (audio.state === 'suspended') audio.resume();
    const volume = (Number(prefs.get('sound.volume')) / 100) * 0.25;
    const t0 = audio.currentTime + 0.01;
    for (const [freq, at, len] of s.notes) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = s.wave;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0 + at);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, s.level * volume), t0 + at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
      osc.connect(gain).connect(audio.destination);
      osc.start(t0 + at);
      osc.stop(t0 + at + len + 0.02);
    }
  } catch { /* no Web Audio here */ }
}
