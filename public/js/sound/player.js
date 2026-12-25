/* Plays sound files at the volume of Settings > Sound, and keeps the person's own sounds. Those stay in this browser. */
import { h, clamp, uid } from '../core/dom.js';
import { isHidden } from '../core/panic.js';
import { prefs } from '../core/prefs.js';
import { createIdbStore } from '../core/storage.js';

const store = createIdbStore('sounds'); // own_... -> { name, sound, picture, at }
const MAX_MB = 10;
const PICTURE = 128; // px
export const keeps = () => store.persistent; // false: this browser blocks saving, so they last until the page closes
export const OURS = /^(lib\/[\w-]+\/)?[\w-]+\.(mp3|wav)$/; // an address under /sounds/

const temporary = new Map(); // what an own sound or picture is reached by, made once
const addressOf = (key, blob) => { if (!temporary.has(key)) temporary.set(key, URL.createObjectURL(blob)); return temporary.get(key); };

/** Plays a sound at `level` of the volume and gives its <audio>; take that away (remove()) to stop it. null: it cannot play.
 * It sits in the page, in `host`, so the panic key finds and pauses it (core/panic.js) and it ends with a window that closes. */
export async function play(id, level = 1, host = document.body) {
  const own = String(id).startsWith('own_') ? await store.get(id).catch(() => null) : null;
  const src = own ? addressOf(id, own.sound) : OURS.test(id) ? `/sounds/${id}` : '';
  if (!src || !host.isConnected || isHidden()) return null;
  const audio = h('audio', { src });
  const volume = clamp((Number(prefs.get('sound.volume')) / 100) * level, 0, 1);
  audio.volume = volume; // shortcut: an iPhone or iPad plays files at its own volume, only 0 works there; Web Audio with a gain (as os/sounds.js) once there is one to try it on
  audio.muted = !volume;
  for (const over of ['ended', 'error']) audio.addEventListener(over, () => audio.remove());
  host.append(audio);
  try { await audio.play(); } catch (err) { if (err.name !== 'AbortError') { audio.remove(); return null; } } // AbortError: stopped before it began
  return audio;
}

/** The person's own sounds, the newest first, as library.js has them. */
export async function ownSounds() {
  return (await store.entries()).sort((a, b) => b[1].at - a[1].at)
    .map(([id, own]) => ({ id, name: own.name, group: 'own', picture: own.picture ? addressOf(`${id} picture`, own.picture) : '/img/sounds/1f3b5.webp', words: '' }));
}

const playable = (file) => new Promise((resolve) => {
  const src = URL.createObjectURL(file);
  const done = (ok) => { URL.revokeObjectURL(src); resolve(ok); };
  h('audio', { preload: 'auto', src, onloadedmetadata: () => done(true), onerror: () => done(false) });
  setTimeout(done, 3000, true); // a browser that says nothing about a file may play it all the same
});

async function shrink(file) {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('This picture could not be read. Try a PNG, JPEG or WebP file.'); });
  const scale = Math.min(1, PICTURE / Math.max(bitmap.width, bitmap.height));
  const canvas = h('canvas', { width: Math.max(1, Math.round(bitmap.width * scale)), height: Math.max(1, Math.round(bitmap.height * scale)) });
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9));
}

/** Keeps a sound file as one of the person's own, unless `signal` ends it first; its message says why when it cannot. */
export async function addOwn({ file, name = '', picture, signal }) {
  if (!file) throw new Error('Choose a sound file first.');
  if (file.size > MAX_MB * 1024 * 1024) throw new Error(`This file is too big. The most is ${MAX_MB} MB.`);
  if (!(await playable(file))) throw new Error('This browser cannot play that file. MP3, WAV and OGG files work.');
  const own = { name: (name.trim() || file.name.replace(/\.[^.]*$/, '')).slice(0, 60) || 'My sound', sound: new Blob([file], { type: file.type }), picture: picture ? await shrink(picture) : null, at: Date.now() };
  if (signal?.aborted) return;
  const id = uid('own_');
  await store.set(id, own);
  if (!(await store.get(id))) throw new Error('This browser has no room left for it.'); // a full one takes it first and drops it afterwards
}

export async function removeOwn(id) {
  await store.delete(id);
  for (const key of [id, `${id} picture`]) { URL.revokeObjectURL(temporary.get(key)); temporary.delete(key); }
}
