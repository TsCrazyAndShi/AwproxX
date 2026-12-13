'use strict';
/**
 * Live site switches the owner can flip without a restart (Owner Panel > Site controls).
 * A switch can only narrow what .env allows: if .env turns sign-ups off, the switch cannot turn them back on.
 */
const { EventEmitter } = require('node:events');
const { HttpError, cleanText } = require('./util/validate');

const SWITCHES = ['signups', 'guests', 'ai', 'messages', 'effects', 'maintenance'];

async function createSite({ db, config, log }) {
  const events = new EventEmitter();
  const values = { signups: true, guests: true, ai: true, messages: true, effects: true, maintenance: false, maintenanceText: '' };
  try {
    for (const row of await db.all('SELECT key, value FROM site_settings')) {
      if (row.key in values) { try { values[row.key] = JSON.parse(row.value); } catch { /* keep the default */ } }
    }
  } catch (err) { log.warn?.('[site] could not read switches', err.message); }

  const locked = () => ({ signups: !config.auth.allowSignups, guests: !config.auth.allowGuests, ai: !config.ai.apiKey });
  /** What is really in effect, after applying .env. */
  const effective = (key) => (locked()[key] ? false : values[key]);

  return {
    events,
    effective,
    locked,
    all: () => ({ ...Object.fromEntries(SWITCHES.map((k) => [k, effective(k)])), maintenanceText: values.maintenanceText }),
    /** Applies a partial update and returns the keys that changed. */
    async update(patch, by) {
      const next = {};
      for (const key of Object.keys(patch || {})) {
        if (key === 'maintenanceText') next[key] = cleanText(patch[key], { max: 200, field: 'maintenance message' });
        else if (SWITCHES.includes(key)) {
          if (typeof patch[key] !== 'boolean') throw new HttpError(400, 'invalid_input', `${key} must be on or off.`);
          if (locked()[key] && patch[key]) throw new HttpError(409, 'locked', `${key} is turned off in the server's .env file.`);
          next[key] = patch[key];
        } else throw new HttpError(400, 'invalid_input', `Unknown switch: ${key}`);
      }
      const changed = [];
      const now = Date.now();
      for (const [key, value] of Object.entries(next)) {
        if (values[key] === value) continue;
        await db.run('DELETE FROM site_settings WHERE key = ?', [key]);
        await db.run('INSERT INTO site_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)', [key, JSON.stringify(value), now, String(by || '').slice(0, 60)]);
        values[key] = value;
        changed.push(key);
      }
      if (changed.length) events.emit('change', changed);
      return changed;
    },
  };
}

module.exports = { createSite, SWITCHES };
