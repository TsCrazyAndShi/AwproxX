'use strict';
/**
 * AWprox X server configuration.
 * Everything comes from environment variables (see .env.example).
 * loadConfig(env) is pure so tests can build isolated configs.
 */
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function readers(env) {
  const raw = (name) => {
    const v = env[name];
    return v === undefined || v === null ? '' : String(v).trim();
  };
  return {
    str: (name, def = '') => raw(name) || def,
    int(name, def, { min = -Infinity, max = Infinity } = {}) {
      const v = raw(name);
      if (v === '') return def;
      const n = Number.parseInt(v, 10);
      if (!Number.isFinite(n)) return def;
      return Math.min(max, Math.max(min, n));
    },
    bool(name, def) {
      const v = raw(name);
      if (v === '') return def;
      return /^(1|true|yes|on)$/i.test(v);
    },
    list(name, def = []) {
      const v = raw(name);
      if (v === '') return def;
      return v.split(',').map((x) => x.trim()).filter(Boolean);
    },
  };
}

function normalizeOrigin(value) {
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

function slashPath(value, def) {
  const trimmed = String(value || def).replace(/^\/+|\/+$/g, '');
  return '/' + trimmed + '/';
}

/** TOR_SOCKS as { host, port }; null when empty. A value that is not host:port stops the server with a clear message. */
function torSocks(value) {
  if (!value) return null;
  const m = /^\[?([^\]\s]+?)\]?:(\d{1,5})$/.exec(value);
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 65535) throw new Error(`TOR_SOCKS must be npm or host:port, for example 127.0.0.1:9050 (it is "${value}")`);
  return { host: m[1], port: Number(m[2]) };
}

function loadConfig(env = process.env) {
  const r = readers(env);
  const nodeEnv = r.str('NODE_ENV', 'development');
  const isProd = nodeEnv === 'production';
  const port = r.int('PORT', 8080, { min: 0, max: 65535 });
  const host = r.str('HOST', '0.0.0.0');
  const tlsCert = r.str('TLS_CERT_FILE');
  const tlsKey = r.str('TLS_KEY_FILE');
  const tls = tlsCert && tlsKey ? { cert: tlsCert, key: tlsKey } : null;
  const scheme = tls ? 'https' : 'http';
  const publicUrl = r.str('PUBLIC_URL', `${scheme}://localhost:${port}`).replace(/\/+$/, '');

  const origins = new Set(
    r
      .list('APP_ORIGINS', [`${scheme}://localhost:${port}`, `${scheme}://127.0.0.1:${port}`])
      .map(normalizeOrigin)
      .filter(Boolean),
  );
  const publicOrigin = normalizeOrigin(publicUrl);
  if (publicOrigin) origins.add(publicOrigin);

  // HOST_API_KEY may hold several comma separated keys so one can be rotated without downtime. Each must be 24+ characters.
  const adminApiKey = r.str('ADMIN_API_KEY');
  const dataDir = path.resolve(ROOT, r.str('DATA_DIR', './data'));

  // Which proxies may report the visitor's address (server/client-ip.js). The default believes proxies on this machine,
  // such as a Cloudflare Tunnel, nginx or Caddy, and nobody else.
  const trustProxyRaw = r.str('TRUST_PROXY', 'loopback');
  const trustProxy = /^\d+$/.test(trustProxyRaw) ? Number(trustProxyRaw) : trustProxyRaw === 'false' ? 0 : trustProxyRaw;

  return Object.freeze({
    root: ROOT,
    publicDir: path.join(ROOT, 'public'),
    // Scripts and styles get release-specific addresses, so browsers and Cloudflare never mix two releases.
    assetVersions: r.bool('ASSET_VERSIONS', true),
    // The app's own scripts, styles and icons are Brotli-compressed once (kept in DATA_DIR/cache/static), not per request.
    staticPrecompress: r.bool('STATIC_PRECOMPRESS', true),
    dataDir,
    nodeEnv,
    isProd,
    port,
    host,
    tls,
    publicUrl,
    allowedOrigins: origins,
    trustProxy,
    logLevel: r.str('LOG_LEVEL', isProd ? 'info' : 'debug'),

    proxy: {
      enabled: r.bool('PROXY_ENABLED', true),
      wispPath: slashPath(r.str('WISP_PATH'), '/wisp/'),
      barePath: slashPath(r.str('BARE_PATH'), '/bare/'),
      allowPrivate: r.bool('PROXY_ALLOW_PRIVATE', false),
      allowLoopback: r.bool('PROXY_ALLOW_LOOPBACK', false),
      allowDirectIp: r.bool('PROXY_ALLOW_DIRECT_IP', true),
      // Mail relay ports are blocked by default to avoid spam abuse.
      blockedPorts: r.list('PROXY_BLOCKED_PORTS', ['25', '465', '587', '2525']).map(Number).filter(Number.isFinite),
      blockedHostnames: r.list('PROXY_BLOCKED_HOSTNAMES', []),
      streamsPerHost: r.int('PROXY_STREAMS_PER_HOST', -1, { min: -1 }),
      streamsTotal: r.int('PROXY_STREAMS_TOTAL', -1, { min: -1 }),
      connectionsPerIp: r.int('PROXY_CONNECTIONS_PER_IP', 16, { min: 1 }),
      dnsServers: r.list('PROXY_DNS_SERVERS', []),
      // IPv4 first avoids long waits on servers that have no working IPv6 route (the usual "some sites are slow" cause).
      dnsOrder: ['ipv4first', 'ipv6first', 'verbatim'].includes(r.str('PROXY_DNS_ORDER', 'ipv4first')) ? r.str('PROXY_DNS_ORDER', 'ipv4first') : 'ipv4first',
      dnsTtlSeconds: r.int('PROXY_DNS_TTL', 300, { min: 5, max: 86400 }),
      precompress: r.bool('PROXY_PRECOMPRESS', true),
      // Exact-text speed fixes for engine files (server/proxy.js ENGINE_FIXES). false serves them exactly as packaged.
      engineFixes: r.bool('PROXY_ENGINE_FIXES', true),
    },

    // Tor (server/tor.js): TOR_SOCKS=npm runs the Tor that npm installed (server/tor-process.js); host:port (e.g.
    // 127.0.0.1:9050) uses a tor service you run yourself. Empty turns Tor off. TOR_CHECK_URL is only changed by tests.
    tor: {
      npm: r.str('TOR_SOCKS') === 'npm',
      socks: r.str('TOR_SOCKS') === 'npm' ? null : torSocks(r.str('TOR_SOCKS')),
      path: '/tor/',
      checkUrl: r.str('TOR_CHECK_URL', 'https://check.torproject.org/api/ip'),
    },

    // Rammerhead, the third engine (server/rammerhead.js). It runs in its own process and keeps sessions in DATA_DIR.
    rammerhead: {
      enabled: r.bool('RAMMERHEAD_ENABLED', true),
      jsCacheMb: r.int('RAMMERHEAD_JS_CACHE_MB', 256, { min: 16, max: 8192 }),
      restrictToIp: r.bool('RAMMERHEAD_SESSION_IP_LOCK', true),
      // Threads that rewrite scripts in parallel (server/rammerhead-scripts.mjs). 0 rewrites on the main thread only.
      threads: r.int('RAMMERHEAD_THREADS', Math.max(0, Math.min(4, os.availableParallelism() - 1)), { min: 0, max: 16 }),
    },

    data: {
      databaseUrl: r.str('DATABASE_URL'),
      sqlitePath: path.resolve(ROOT, r.str('SQLITE_PATH', path.join(dataDir, 'awprox.db'))),
      uploadsDir: path.resolve(ROOT, r.str('UPLOADS_DIR', path.join(dataDir, 'uploads'))),
    },

    auth: {
      allowSignups: r.bool('ALLOW_SIGNUPS', true),
      allowGuests: r.bool('ALLOW_GUESTS', true),
      sessionSecret: r.str('SESSION_SECRET'),
      sessionDays: r.int('SESSION_DAYS', 30, { min: 1, max: 365 }),
      sessionIdleHours: r.int('SESSION_IDLE_HOURS', 24 * 14, { min: 1 }),
      guestHours: r.int('GUEST_HOURS', 24 * 3, { min: 1 }),
      // Use 'none' only when the web app is served from a different site than this API (needs https).
      sameSite: r.str('COOKIE_SAMESITE', 'lax').toLowerCase() === 'none' ? 'none' : 'lax',
      // scrypt cost parameter. N must be a power of two.
      scryptN: r.int('SCRYPT_N', 32768, { min: 1024 }),
      resetTtlMinutes: r.int('RESET_TTL_MINUTES', 30, { min: 5, max: 1440 }),
      adminApiKey,
      // Multiplies the per-IP rate limits (tests use a large value; keep 1 in production).
      rateScale: r.int('RATE_LIMIT_SCALE', 1, { min: 1, max: 10000 }),
      minPasswordLength: r.int('MIN_PASSWORD_LENGTH', 10, { min: 8, max: 128 }),
    },

    mail: {
      smtpUrl: r.str('SMTP_URL'),
      from: r.str('MAIL_FROM', 'AWprox X <no-reply@localhost>'),
    },

    chat: {
      maxUploadBytes: r.int('CHAT_MAX_UPLOAD_MB', 10, { min: 1, max: 100 }) * 1024 * 1024,
      userQuotaBytes: r.int('CHAT_USER_QUOTA_MB', 200, { min: 1, max: 100000 }) * 1024 * 1024,
      maxVoiceSeconds: r.int('CHAT_MAX_VOICE_SECONDS', 180, { min: 5, max: 900 }),
      maxGroupMembers: r.int('CHAT_MAX_GROUP_MEMBERS', 50, { min: 2, max: 500 }),
      maxCallParticipants: r.int('CHAT_MAX_CALL_PARTICIPANTS', 6, { min: 2, max: 12 }),
      messagesPerMinute: r.int('CHAT_MESSAGES_PER_MINUTE', 40, { min: 1 }),
      bannedWords: r.list('CHAT_BANNED_WORDS', []),
    },

    ai: {
      // Server side only: the key is never sent to browsers. Leave empty to disable the AI feature.
      apiKey: r.str('OPENROUTER_API_KEY'),
      baseUrl: r.str('OPENROUTER_BASE_URL', 'https://openrouter.ai/api/v1').replace(new RegExp('\\/+$'), ''),
      modelCacheMinutes: r.int('AI_MODEL_CACHE_MINUTES', 15, { min: 1, max: 1440 }),
      requestsPerMinute: r.int('AI_REQUESTS_PER_MINUTE', 12, { min: 1, max: 600 }),
      maxMessages: r.int('AI_MAX_MESSAGES', 40, { min: 1, max: 200 }),
      maxInputChars: r.int('AI_MAX_INPUT_CHARS', 24000, { min: 500, max: 400000 }),
      maxOutputTokens: r.int('AI_MAX_OUTPUT_TOKENS', 2048, { min: 64, max: 32000 }),
      firstWordMs: r.int('AI_FIRST_WORD_SECONDS', 25, { min: 1, max: 300 }) * 1000, // a silent model is swapped after this long
      busyRestMs: r.int('AI_BUSY_REST_SECONDS', 30, { min: 1, max: 600 }) * 1000, // a busy model is left alone for this long
    },

    live: {
      // Open pages per address on the live events channel. Generous because a whole school or office can share one address.
      connectionsPerIp: r.int('LIVE_CONNECTIONS_PER_IP', 300, { min: 1, max: 100000 }),
    },

    sync: {
      // Account data that follows a signed-in account from device to device (see server/sync.js).
      quotaBytes: r.int('SYNC_QUOTA_MB', 8, { min: 1, max: 1024 }) * 1024 * 1024,
      maxItemBytes: r.int('SYNC_MAX_ITEM_KB', 600, { min: 16, max: 8192 }) * 1024,
      requestsPerMinute: r.int('SYNC_REQUESTS_PER_MINUTE', 120, { min: 10, max: 6000 }),
    },

    ice: {
      stunUrls: r.list('STUN_URLS', []),
      turnUrls: r.list('TURN_URLS', []),
      turnSecret: r.str('TURN_SECRET'),
      turnTtlSeconds: r.int('TURN_TTL_SECONDS', 3600, { min: 60 }),
    },

  });
}

module.exports = { loadConfig, ROOT };
