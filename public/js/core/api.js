/* Fetch wrapper for the AWprox X backend. Normalizes errors so the UI can show honest messages. */

export class ApiError extends Error {
  constructor(message, { status = 0, code = 'error', data = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

const FRIENDLY = {
  network: 'Could not reach the server. Check your connection or whether the AWprox X server is running.',
  timeout: 'The server took too long to respond.',
  unauthorized: 'You need to sign in first.',
  forbidden: 'You do not have permission to do that.',
  rate_limited: 'Too many requests. Please wait a moment and try again.',
};

/** Resolve a path against an optional custom API base. */
export function apiUrl(path, base = '') {
  if (!base) return path;
  return base.replace(/\/+$/, '') + path;
}

export async function api(path, { method = 'GET', body, headers = {}, timeout = 15000, base = '', signal, credentials } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new DOMException('timeout', 'TimeoutError')), timeout);
  if (signal) signal.addEventListener('abort', () => ctrl.abort(signal.reason), { once: true });
  const init = {
    method,
    headers: { Accept: 'application/json', ...headers },
    signal: ctrl.signal,
    credentials: credentials || (base ? 'include' : 'same-origin'),
  };
  if (body !== undefined) {
    if (body instanceof Blob || body instanceof ArrayBuffer || typeof body === 'string') {
      init.body = body;
    } else {
      init.body = JSON.stringify(body);
      init.headers['Content-Type'] = 'application/json';
    }
  }
  let res;
  try {
    res = await fetch(apiUrl(path, base), init);
  } catch (err) {
    clearTimeout(timer);
    if (err?.name === 'TimeoutError' || ctrl.signal.reason?.name === 'TimeoutError') throw new ApiError(FRIENDLY.timeout, { code: 'timeout' });
    if (err?.name === 'AbortError') throw new ApiError('Request cancelled', { code: 'aborted' });
    throw new ApiError(FRIENDLY.network, { code: 'network' });
  }
  clearTimeout(timer);
  let data = null;
  const type = res.headers.get('content-type') || '';
  if (res.status !== 204) {
    try {
      data = type.includes('json') ? await res.json() : await res.text();
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const code = (data && typeof data === 'object' && data.error) || (res.status === 401 ? 'unauthorized' : res.status === 403 ? 'forbidden' : res.status === 429 ? 'rate_limited' : 'error');
    const message = (data && typeof data === 'object' && data.message) || FRIENDLY[code] || `Request failed (${res.status})`;
    throw new ApiError(message, { status: res.status, code, data });
  }
  return data;
}

export const get = (path, opts) => api(path, { ...opts, method: 'GET' });
export const post = (path, body, opts) => api(path, { ...opts, method: 'POST', body });
export const put = (path, body, opts) => api(path, { ...opts, method: 'PUT', body });
export const patch = (path, body, opts) => api(path, { ...opts, method: 'PATCH', body });
export const del = (path, opts) => api(path, { ...opts, method: 'DELETE' });
