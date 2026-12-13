/**
 * Adapts a legacy Bare transport (bare-mux v2 style: headers are plain objects) to the
 * ProxyTransport interface used by Scramjet's controller (headers are [name, value] pairs).
 * This lets Scramjet talk to a classic Bare server (HTTP) in addition to Wisp servers.
 */
export function pairsToObject(pairs) {
  const out = {};
  for (const [name, value] of pairs) {
    out[name] = name in out ? `${out[name]}, ${value}` : value;
  }
  return out;
}

export function objectToPairs(obj) {
  const out = [];
  for (const [name, value] of Object.entries(obj || {})) {
    if (Array.isArray(value)) for (const v of value) out.push([name, String(v)]);
    else out.push([name, String(value)]);
  }
  return out;
}

export class BareTransportAdapter {
  constructor(inner) {
    this.inner = inner;
  }

  get ready() {
    return Boolean(this.inner.ready);
  }

  async init() {
    await this.inner.init();
  }

  async request(remote, method, body, headers, signal) {
    const res = await this.inner.request(remote, method, body, pairsToObject(headers), signal);
    return {
      body: res.body,
      headers: objectToPairs(res.headers),
      status: res.status,
      statusText: res.statusText,
    };
  }

  connect(url, protocols, requestHeaders, onopen, onmessage, onclose, onerror) {
    return this.inner.connect(
      url,
      protocols,
      pairsToObject(requestHeaders),
      (protocol) => onopen(protocol, ''),
      onmessage,
      onclose,
      onerror,
    );
  }
}
