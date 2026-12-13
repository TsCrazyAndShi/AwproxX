/* Everything XDS Global remembers lives in this browser's localStorage. Nothing is sent to a server. */
const KEY = 'xds.v1';
const listeners = new Set();

const blank = () => ({ learner: { name: '', band: '' }, progress: {}, a11y: { size: 'md', spacing: false, contrast: false, calm: false, read: false } });
let memory = null;
let state = null;

function load() {
  if (state) return state;
  const base = blank();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw);
      state = { learner: { ...base.learner, ...p.learner }, progress: p.progress && typeof p.progress === 'object' ? p.progress : {}, a11y: { ...base.a11y, ...p.a11y } };
      return state;
    }
  } catch { /* corrupt or blocked storage: start fresh */ }
  state = memory || base;
  return state;
}

function save() {
  memory = state;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage blocked: keep it for this visit only */ }
  listeners.forEach((fn) => { try { fn(state); } catch { /* ignore */ } });
}

export const store = {
  get learner() { return load().learner; },
  get a11y() { return load().a11y; },
  get progress() { return load().progress; },
  onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },

  setLearner(patch) {
    const s = load();
    const name = String(patch.name ?? s.learner.name).replace(/[<>]/g, '').trim().slice(0, 24);
    s.learner = { name, band: patch.band ?? s.learner.band };
    save();
  },
  clearLearner() { load().learner = { name: '', band: '' }; save(); },

  setA11y(patch) { Object.assign(load().a11y, patch); save(); },

  /** Records one finished round. Returns { stars, best, isBest }. */
  record(activityId, correct, total) {
    const s = load();
    const p = s.progress[activityId] || { plays: 0, best: 0, stars: 0, last: 0, at: 0 };
    const score = total ? Math.round((correct / total) * 100) : 0;
    const stars = score >= 95 ? 3 : score >= 80 ? 2 : score >= 60 ? 1 : 0;
    const isBest = score > p.best;
    s.progress[activityId] = { plays: p.plays + 1, best: Math.max(p.best, score), stars: Math.max(p.stars, stars), last: score, at: Date.now() };
    save();
    return { stars, best: s.progress[activityId].best, isBest, score };
  },
  totalStars() { return Object.values(load().progress).reduce((n, p) => n + (p.stars || 0), 0); },
  resetProgress() { load().progress = {}; save(); },
  resetAll() { state = blank(); save(); },
};

/** Applies the accessibility choices to the page. */
export function applyA11y() {
  const a = store.a11y;
  const root = document.documentElement;
  root.classList.toggle('t-lg', a.size === 'lg');
  root.classList.toggle('t-xl', a.size === 'xl');
  root.classList.toggle('spacing', Boolean(a.spacing));
  root.classList.toggle('hc', Boolean(a.contrast));
  root.classList.toggle('calm', Boolean(a.calm));
}
