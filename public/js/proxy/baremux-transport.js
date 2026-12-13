/* A Scramjet transport that sends everything through the shared BareMux worker.
 * The worker holds one connection to the server for every tab, window and engine, so a second tab does not
 * start its own connection and Ultraviolet and Scramjet can share it. Headers are passed as plain objects so
 * the browser's Request/Headers rules never drop cookies or origin headers. */
import { pairsToObject, objectToPairs } from './bare-adapter.js';

export class BareMuxTransport {
  constructor(client) {
    this.client = client;
    this.ready = true; // the worker initialises its own transport on first use
  }

  async init() { this.ready = true; }

  async request(remote, method, body, headers, signal) {
    const init = { method, headers: pairsToObject(headers), redirect: 'manual', signal };
    if (body) { init.body = body; if (typeof ReadableStream !== 'undefined' && body instanceof ReadableStream) init.duplex = 'half'; }
    const res = await this.client.fetch(remote.toString(), init);
    const raw = res.rawResponse;
    return { body: raw?.body ?? res.body, headers: objectToPairs(raw?.headers || res.rawHeaders), status: raw?.status ?? res.status, statusText: raw?.statusText ?? res.statusText };
  }

  connect(url, protocols, requestHeaders, onopen, onmessage, onclose, onerror) {
    const ws = this.client.createWebSocket(url.toString(), protocols, null, pairsToObject(requestHeaders));
    ws.binaryType = 'arraybuffer';
    ws.addEventListener('open', () => onopen(ws.protocol || '', ws.extensions || ''));
    ws.addEventListener('message', (e) => onmessage(e.data));
    ws.addEventListener('close', (e) => onclose(e.code, e.reason));
    ws.addEventListener('error', () => onerror('WebSocket error'));
    return [(data) => ws.send(data), (code, reason) => ws.close(code, reason)];
  }
}
