'use strict';
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };

/** Tiny leveled logger. JSON lines in production, readable text in development. */
function createLogger(level = 'info', { json = false } = {}) {
  const min = LEVELS[level] ?? LEVELS.info;
  const emit = (name, args) => {
    if (LEVELS[name] < min) return;
    const stream = name === 'error' || name === 'warn' ? console.error : console.log;
    if (json) {
      const msg = args.map((a) => (a instanceof Error ? a.stack || a.message : typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
      stream(JSON.stringify({ t: new Date().toISOString(), level: name, msg }));
    } else {
      stream(`[${name}]`, ...args);
    }
  };
  return {
    debug: (...a) => emit('debug', a),
    info: (...a) => emit('info', a),
    warn: (...a) => emit('warn', a),
    error: (...a) => emit('error', a),
  };
}

module.exports = { createLogger };
