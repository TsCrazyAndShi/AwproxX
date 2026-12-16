/* AWprox OS sounds: short tones made in the browser with Web Audio (no sound files) for start-up, windows opening and
 * closing, notifications, errors and unlocking. Settings > Sound turns them off and sets the volume. They stay quiet
 * while the panic screen is up, while the tab is hidden, and until the person has clicked or typed on the page (browsers
 * only allow sound after that). */
import { prefs } from '../core/prefs.js';
import { isHidden } from '../core/panic.js';

// Each sound: a wave shape, a level and its notes as [frequency in Hz, start in s, length in s].
const SOUNDS = {
  startup: { wave: 'sine', level: 0.5, notes: [[523.25, 0, 0.4], [659.25, 0.12, 0.4], [783.99, 0.24, 0.5], [1046.5, 0.36, 0.8]] },
  open: { wave: 'sine', level: 0.22, notes: [[880, 0, 0.09], [1174.66, 0.05, 0.13]] },
  close: { wave: 'sine', level: 0.2, notes: [[1046.5, 0, 0.08], [783.99, 0.05, 0.13]] },
  notify: { wave: 'triangle', level: 0.4, notes: [[987.77, 0, 0.2], [1318.51, 0.1, 0.32]] },
  error: { wave: 'square', level: 0.14, notes: [[233.08, 0, 0.14], [196, 0.13, 0.24]] },
  unlock: { wave: 'sine', level: 0.35, notes: [[659.25, 0, 0.13], [987.77, 0.08, 0.28]] },
};

let audio = null;
const last = new Map();

/** Play one OS sound by name; true when it played. */
export function playSound(name) {
  const s = SOUNDS[name];
  if (!s || !prefs.get('sound.effects') || document.hidden || isHidden() || !navigator.userActivation?.hasBeenActive) return false;
  const now = performance.now();
  // A burst (windows restored together) sounds once, and the start-up tune plays alone.
  if (now - (last.get(name) ?? -1e9) < 150 || (name !== 'startup' && now - (last.get('startup') ?? -1e9) < 2000)) return false;
  last.set(name, now);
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
    return true;
  } catch {
    return false; // no Web Audio here
  }
}
