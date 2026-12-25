'use strict';
/* Helpers for the tests of a browser that has no storage room left. */

/** Returns room(bytes): how much the site may keep in this browser context. The first call belongs before its first page: Chrome
 * remembers for about half a minute how much room there was (see askAgain). */
async function roomIn(context, origin) {
  const cdp = await (await context.newPage()).createCDPSession();
  return (quotaSize) => cdp.send('Storage.overrideQuotaForOrigin', { origin, quotaSize });
}

// ---------------------------------------------------------------- run in the page
/** Asks for 8 MB, more than Chrome can remember there is (no test gives more than 5), so that it looks again how much is left. */
const askAgain = () => new Promise((resolve, reject) => {
  const r = indexedDB.open('test-room', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('s');
  r.onsuccess = () => {
    const t = r.result.transaction('s', 'readwrite');
    t.objectStore('s').put(new ArrayBuffer(8e6), 1);
    t.onabort = () => resolve();
    t.oncomplete = () => reject(new Error('there was room for it'));
  };
});

/** Before the page loads. `window.__left`: how many more files and folders can be saved, as when there is just room for some
 * (sessionStorage 'awx.test.left' gives the number for a start). `window.__diskFull`: no store can be opened, as Chrome has it on a full disk. */
const refuseAfter = () => {
  if (window.top !== window) return;
  window.__left = Number(sessionStorage.getItem('awx.test.left') ?? Infinity);
  const { put } = IDBObjectStore.prototype;
  IDBObjectStore.prototype.put = function (...args) {
    const r = put.apply(this, args);
    if (this.transaction.db.name === 'awx-vfs-nodes' && window.__left-- <= 0) this.transaction.abort();
    return r;
  };
  window.__diskFull = Boolean(sessionStorage.getItem('awx.test.diskFull'));
  const { open } = IDBFactory.prototype;
  IDBFactory.prototype.open = function (...args) {
    if (!window.__diskFull) return open.apply(this, args);
    const r = { error: new DOMException('Encountered full disk while opening backing store for indexedDB.open.', 'QuotaExceededError') };
    setTimeout(() => r.onerror?.(new Event('error')));
    return r;
  };
};

/** Every folder and file AWprox OS shows, by path, files with their text. */
const listing = async () => {
  const { vfs, ROOT } = await import('/js/os/vfs.js');
  await vfs.init();
  const all = (dir) => vfs.list(dir).flatMap((n) => [n, ...(n.type === 'dir' ? all(n.id) : [])]);
  return Promise.all(all(ROOT).map(async (n) => `${vfs.path(n.id).slice(1).map((p) => p.name).join('/')}${n.pinned ? ' (pinned)' : ''}${n.type === 'file' ? `: ${await vfs.readText(n.id).catch((e) => e.message)}` : ''}`));
};

module.exports = { roomIn, askAgain, refuseAfter, listing };
