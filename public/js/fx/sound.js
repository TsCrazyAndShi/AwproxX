/* Optional sound for a few events. Off unless the viewer turns it on in Settings, always quiet, and it goes through a
 * limiter so it can never reach a harmful level. Browsers also keep it silent until the page has been clicked once. */
const VOLUME = 0.045;

export function startSound(kind) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return () => {};
  let ac;
  try { ac = new Ctx(); } catch { return () => {}; }
  if (ac.state === 'suspended') ac.resume().catch(() => {});
  const gain = ac.createGain();
  gain.gain.value = 0;
  gain.gain.linearRampToValueAtTime(VOLUME, ac.currentTime + 0.4);
  const limiter = ac.createDynamicsCompressor();
  limiter.threshold.value = -24; limiter.ratio.value = 20; limiter.attack.value = 0.003; limiter.release.value = 0.12;
  gain.connect(limiter).connect(ac.destination);
  const osc = ac.createOscillator();
  const lfo = ac.createOscillator();
  const depth = ac.createGain();
  if (kind === 'quake') { osc.type = 'triangle'; osc.frequency.value = 38; lfo.frequency.value = 7; depth.gain.value = 7; osc.connect(gain); } else {
    osc.type = 'sawtooth'; osc.frequency.value = 62; lfo.frequency.value = 3.3; depth.gain.value = 26;
    const shaper = ac.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = (i / 512) - 1; curve[i] = Math.max(-0.7, Math.min(0.7, x * 5)); }
    shaper.curve = curve;
    const low = ac.createBiquadFilter();
    low.type = 'lowpass'; low.frequency.value = 1100;
    osc.connect(shaper).connect(low).connect(gain);
  }
  lfo.connect(depth).connect(osc.frequency);
  osc.start();
  lfo.start();
  return () => {
    try { gain.gain.cancelScheduledValues(ac.currentTime); gain.gain.setTargetAtTime(0, ac.currentTime, 0.05); } catch { /* closing */ }
    setTimeout(() => { try { osc.stop(); lfo.stop(); } catch { /* already stopped */ } ac.close().catch(() => {}); }, 220);
  };
}

export const HAS_SOUND = new Set(['disto', 'quake']);
