/* Epoxy first, libcurl where Epoxy fails. Epoxy's HTTP/2 client cannot talk to some sites (YouTube's servers reset every
 * request, with any options or headers, in epoxy-transport 3.0.2 and 2.1.29), while libcurl loads them. Epoxy stays the
 * first choice because it is faster on pages with many requests (README, "Transports"): a request that fails there with
 * an HTTP/2 error is sent again with libcurl, and that site then uses libcurl for the rest of this page's life.
 * Used by Scramjet in the page and, by its address, inside the BareMux worker (Ultraviolet), so it imports nothing. */
const HTTP2_FAILURE = /Http2|PROTOCOL_ERROR/;

export default class FallbackTransport {
  /** @param {{ primary: string, secondary: string, wisp: string, buffer_size?: number }} opts transport module addresses */
  constructor({ primary, secondary, wisp, buffer_size: bufferSize }) {
    this.modules = { primary, secondary };
    this.wisp = wisp;
    this.bufferSize = bufferSize;
    this.ready = false;
    this.primary = null;
    this.backup = null; // libcurl, once a site has needed it
    this.backupStart = null;
    this.onBackup = new Set(); // hosts Epoxy cannot talk to
  }

  async init() {
    const { default: Primary } = await import(this.modules.primary);
    this.primary = new Primary({ wisp: this.wisp, ...(this.bufferSize ? { buffer_size: this.bufferSize } : {}) });
    await this.primary.init();
    this.ready = true;
  }

  async meta() {}

  /** libcurl, loaded (about 2 MB) and started only when a site first needs it. */
  startBackup() {
    this.backupStart ||= (async () => {
      const { default: Secondary } = await import(this.modules.secondary);
      const t = new Secondary({ wisp: this.wisp });
      for (let tries = 0; ; tries++) {
        try { await t.init(); break; } catch (err) {
          // shortcut: libcurl-transport 1.5 (Ultraviolet's) starts its session before its wasm has loaded, so this waits up
          // to 5 s for it; drop when bare-mux takes libcurl-transport 2.x, which waits by itself.
          if (tries >= 100 || !/not loaded/i.test(String(err?.message || err))) throw err;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
      this.backup = t;
      return t;
    })().catch((err) => { this.backupStart = null; throw err; });
    return this.backupStart;
  }

  async request(remote, method, body, headers, signal) {
    if (!this.onBackup.has(remote.host)) {
      try {
        return await this.primary.request(remote, method, body, headers, signal);
      } catch (err) {
        // Only Epoxy's HTTP/2 failure, and only a request that can be sent twice (a stream body was already read).
        if (!HTTP2_FAILURE.test(String(err?.message || err)) || body instanceof ReadableStream) throw err;
        this.onBackup.add(remote.host);
      }
    }
    return (await this.startBackup()).request(remote, method, body, headers, signal);
  }

  connect(...args) { return this.primary.connect(...args); }

  /** What ProxyRuntime.disposeTransport releases: both transports. */
  get client() { return { free: () => { for (const t of [this.primary, this.backup]) { try { t?.client?.free?.(); } catch { /* already freed */ } } } }; }

  get session() { return this.backup?.session; }
}
