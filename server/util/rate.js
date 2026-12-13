'use strict';

/**
 * Fixed-window rate limiter held in memory. Good for per-socket and per-user event limits.
 * (HTTP routes use express-rate-limit.)
 */
function createLimiter({ windowMs = 60_000, max = 30 } = {}) {
  const hits = new Map();
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
  }, Math.max(5_000, windowMs));
  sweep.unref?.();

  return {
    /** Returns { ok, remaining, retryMs } and counts the hit. */
    hit(key, cost = 1) {
      const now = Date.now();
      let entry = hits.get(key);
      if (!entry || entry.resetAt <= now) {
        entry = { count: 0, resetAt: now + windowMs };
        hits.set(key, entry);
      }
      entry.count += cost;
      return { ok: entry.count <= max, remaining: Math.max(0, max - entry.count), retryMs: Math.max(0, entry.resetAt - now) };
    },
    reset(key) {
      hits.delete(key);
    },
    stop() {
      clearInterval(sweep);
    },
  };
}

module.exports = { createLimiter };
