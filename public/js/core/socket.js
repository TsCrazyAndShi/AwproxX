/* Lazily loads the Socket.IO client bundle that this server serves, and opens a namespace on this server.
 * WebSockets come first; networks that block them (many schools and offices do) fall back to plain HTTP requests. */
let ioPromise = null;

export function loadSocketIo() {
  if (!ioPromise) ioPromise = import('/vendor/socket.io/socket.io.esm.min.js').then((m) => m.io || m.default);
  return ioPromise;
}

export async function connectNamespace(ns, options = {}) {
  const io = await loadSocketIo();
  return io(`${location.origin}${ns}`, { forceNew: true, transports: ['websocket', 'polling'], tryAllTransports: true, withCredentials: true, reconnection: true, reconnectionDelay: 800, reconnectionDelayMax: 6000, ...options });
}
