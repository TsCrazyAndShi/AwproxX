'use strict';
/**
 * The server's settings (.env), described for people: the server console (`npm run cli`) and the owner's consoles in the
 * browser. Kinds, defaults and limits are not written down again: config.js is asked what it reads. Here is only what a
 * person needs on top: what a setting does, and which ones are secret. A secret's value is never shown, only whether it is set.
 */
const { loadConfig } = require('./config');

const GROUPS = {
  server: ['NODE_ENV', 'PORT', 'HOST', 'PUBLIC_URL', 'APP_ORIGINS', 'TRUST_PROXY', 'TLS_CERT_FILE', 'TLS_KEY_FILE', 'LOG_LEVEL', 'ASSET_VERSIONS', 'STATIC_PRECOMPRESS'],
  proxy: ['PROXY_ENABLED', 'PROXY_SUBDOMAIN', 'PQC_MODE', 'PROXY_ALLOW_PRIVATE', 'PROXY_ALLOW_LOOPBACK', 'PROXY_ALLOW_DIRECT_IP', 'PROXY_BLOCKED_PORTS', 'PROXY_BLOCKED_HOSTNAMES', 'PROXY_CONNECTIONS_PER_IP', 'PROXY_DNS_TTL'],
  tor: ['TOR_SOCKS'],
  i2p: ['I2P_SAM', 'I2P_OUTPROXY'],
  database: ['DATABASE_URL', 'DATABASE_WAIT_SECONDS', 'DATA_DIR', 'SQLITE_PATH', 'UPLOADS_DIR'],
  accounts: ['ALLOW_SIGNUPS', 'ALLOW_GUESTS', 'SESSION_SECRET', 'SESSION_DAYS', 'SESSION_IDLE_HOURS', 'GUEST_HOURS', 'MIN_PASSWORD_LENGTH', 'RESET_TTL_MINUTES', 'COOKIE_SAMESITE', 'SCRYPT_N', 'ADMIN_API_KEY', 'SMTP_URL', 'MAIL_FROM'],
  chat: ['CHAT_MAX_UPLOAD_MB', 'CHAT_USER_QUOTA_MB', 'CHAT_MAX_VOICE_SECONDS', 'CHAT_MAX_GROUP_MEMBERS', 'CHAT_MAX_CALL_PARTICIPANTS', 'CHAT_MESSAGES_PER_MINUTE', 'CHAT_BANNED_WORDS', 'STUN_URLS', 'TURN_URLS', 'TURN_SECRET', 'TURN_TTL_SECONDS', 'LIVE_CONNECTIONS_PER_IP'],
  ai: ['OPENROUTER_API_KEY', 'OPENROUTER_BASE_URL', 'AI_MODEL_CACHE_MINUTES', 'AI_REQUESTS_PER_MINUTE', 'AI_MAX_MESSAGES', 'AI_MAX_INPUT_CHARS', 'AI_MAX_OUTPUT_TOKENS', 'AI_FIRST_WORD_SECONDS', 'AI_BUSY_REST_SECONDS'],
  sync: ['SYNC_QUOTA_MB', 'SYNC_MAX_ITEM_KB', 'SYNC_REQUESTS_PER_MINUTE'],
};
const SECRET = new Set(['SESSION_SECRET', 'ADMIN_API_KEY', 'SMTP_URL', 'DATABASE_URL', 'TURN_SECRET', 'OPENROUTER_API_KEY']);
/** Only for tests; not offered. */
const HIDDEN = new Set(['TOR_CHECK_URL', 'RATE_LIMIT_SCALE']);
/** Read by Node.js and by docker compose, not by AWprox. */
const OTHERS = new Set(['UV_THREADPOOL_SIZE', 'POSTGRES_PASSWORD', 'MYSQL_PASSWORD']);
const HELP = {
  NODE_ENV: 'production on a live server, development while you work on it',
  PORT: 'the port AWprox listens on',
  HOST: '0.0.0.0 for every network of this computer, 127.0.0.1 when nginx or a tunnel on it is the only way in',
  PUBLIC_URL: 'the address people use, for reset links and calls: https://example.com',
  APP_ORIGINS: 'other websites that may use the API, separated by commas',
  TRUST_PROXY: 'which proxy may name the visitor: loopback, 0, or how many there are',
  TLS_CERT_FILE: 'certificate file, when AWprox does HTTPS itself',
  TLS_KEY_FILE: 'its key file',
  LOG_LEVEL: 'debug, info, warn or error',
  ASSET_VERSIONS: 'a new address for scripts and styles with every release',
  STATIC_PRECOMPRESS: 'compress the app\'s own files once instead of every time',
  PROXY_ENABLED: 'the proxy browser as a whole',
  PROXY_SUBDOMAIN: 'websites open at an address of their own: web makes it web.example.com',
  PQC_MODE: 'key exchange with websites: hybrid, classical or pq (post-quantum only)',
  PROXY_ALLOW_PRIVATE: 'lets visitors reach addresses in this network. Keep it false',
  PROXY_ALLOW_LOOPBACK: 'lets visitors reach this computer itself. Keep it false',
  PROXY_ALLOW_DIRECT_IP: 'opens addresses that are bare numbers',
  PROXY_BLOCKED_PORTS: 'ports nobody may reach, separated by commas',
  PROXY_BLOCKED_HOSTNAMES: 'names nobody may open, separated by commas',
  PROXY_CONNECTIONS_PER_IP: 'open WebSockets of websites per visitor address',
  PROXY_DNS_TTL: 'seconds a website\'s address is remembered',
  TOR_SOCKS: 'npm runs the Tor that npm installed, host:port uses yours, empty turns Tor off',
  I2P_SAM: 'npm runs i2pd (64-bit Windows), host:port uses your router, empty turns I2P off',
  I2P_OUTPROXY: 'what leads from I2P to ordinary websites, in the order it is tried: I2P names, tor, or none',
  DATABASE_URL: 'postgres://... or mysql://..., empty for SQLite',
  DATABASE_WAIT_SECONDS: 'how long a start waits for the database server',
  DATA_DIR: 'the folder for the database, uploads and caches',
  ALLOW_SIGNUPS: 'new accounts',
  ALLOW_GUESTS: 'guest sessions',
  SESSION_SECRET: 'signs session cookies. A new one signs everybody out',
  ADMIN_API_KEY: 'an owner\'s key for scripts. Named keys in the Owner Panel are better',
  SMTP_URL: 'mail server for password resets',
  MAIL_FROM: 'the sender of those mails',
  STUN_URLS: 'servers that help calls connect',
  TURN_URLS: 'relays for calls in strict networks',
  TURN_SECRET: 'the same value as static-auth-secret in turnserver.conf',
  OPENROUTER_API_KEY: 'turns the AI app on',
};

/** name -> { kind: 'text' | 'number' | 'switch' | 'list', def, min, max, group, secret, help } */
const KNOWN = new Map();
{
  const seen = new Map();
  loadConfig({}, (name, about) => seen.set(name, about));
  for (const [group, names] of Object.entries(GROUPS)) {
    for (const name of names) if (seen.has(name)) KNOWN.set(name, { ...seen.get(name), group, secret: SECRET.has(name), help: HELP[name] || '' });
  }
}

const ON = /^(?:1|true|yes|on)$/i;
const OFF = /^(?:0|false|no|off)$/i;

/** The value as it belongs into .env. Throws what is wrong with it. Empty means: the default. */
function clean(name, value) {
  const about = KNOWN.get(name);
  if (!about) throw new Error(`${name} is not a setting of AWprox.`);
  const v = String(value ?? '').trim();
  if (/[\r\n\0]/.test(v)) throw new Error(`${name} must be one line.`);
  if (!v) return '';
  if (about.kind === 'switch') { if (!ON.test(v) && !OFF.test(v)) throw new Error(`${name} is on or off, not "${v}".`); return String(ON.test(v)); }
  if (about.kind === 'number') {
    const { min = -Infinity, max = Infinity } = about;
    if (!/^-?\d+$/.test(v) || Number(v) < min || Number(v) > max) throw new Error(`${name} must be a whole number${min > -Infinity ? ` from ${min}` : ''}${max < Infinity ? ` to ${max}` : ''}.`);
    if (name === 'SCRYPT_N' && !Number.isInteger(Math.log2(Number(v)))) throw new Error('SCRYPT_N must be a power of two, such as 32768 or 65536: with another number nobody could sign in.');
    return v;
  }
  if (name === 'PUBLIC_URL' || name === 'APP_ORIGINS') {
    for (const part of v.split(',')) if (!/^https?:\/\/[^\s/?#]+\/?$/i.test(part.trim())) throw new Error(`${name} needs addresses such as https://example.com, without anything after the name.`);
  }
  if (name === 'NODE_ENV' && !/^(?:production|development)$/.test(v)) throw new Error('NODE_ENV is production or development.');
  if (name === 'LOG_LEVEL' && !/^(?:debug|info|warn|error|silent)$/.test(v)) throw new Error('LOG_LEVEL is debug, info, warn, error or silent.');
  if (name === 'TRUST_PROXY') require('./client-ip').compileTrust(/^\d+$/.test(v) ? Number(v) : v === 'false' ? 0 : v);
  loadConfig({ [name]: v }); // the settings with a form of their own (TOR_SOCKS, DATABASE_URL, ...) stop here with a clear message
  return v;
}

/** Everything that is wrong with a set of settings: [{ name, problem }]. Unknown names are pointed out too: they are usually typos. */
function problems(env) {
  const out = [];
  for (const [name, value] of Object.entries(env)) {
    if (HIDDEN.has(name) || OTHERS.has(name)) continue;
    try { clean(name, value); } catch (err) { out.push({ name, problem: err.message }); }
  }
  if (Boolean(env.TLS_CERT_FILE) !== Boolean(env.TLS_KEY_FILE)) out.push({ name: env.TLS_CERT_FILE ? 'TLS_KEY_FILE' : 'TLS_CERT_FILE', problem: 'HTTPS needs both files, the certificate and its key.' });
  if (env.TURN_URLS && !env.TURN_SECRET) out.push({ name: 'TURN_SECRET', problem: 'TURN_URLS has no effect without it.' });
  if (env.NODE_ENV === 'production') {
    if (!env.SESSION_SECRET) out.push({ name: 'SESSION_SECRET', problem: 'should be set on a live server.' });
    if (!env.PUBLIC_URL) out.push({ name: 'PUBLIC_URL', problem: 'should be set on a live server: reset links lead to localhost without it.' });
  }
  return out;
}

/** The settings as they are, for a list. Secrets only say whether they are set. */
function list(env, group = '') {
  return [...KNOWN].filter(([, a]) => !group || a.group === group).map(([name, a]) => {
    const own = String(env[name] ?? '').trim();
    return { name, group: a.group, value: a.secret ? '' : own || String(a.def ?? ''), set: Boolean(own), secret: a.secret, help: a.help };
  });
}

module.exports = { KNOWN, GROUPS, HIDDEN, OTHERS, clean, problems, list };
