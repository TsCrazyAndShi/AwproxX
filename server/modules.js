'use strict';
/**
 * Feature module registry. Order matters: the database first, then accounts, then everything that needs a user.
 * Each step may push cleanup callbacks into ctx.onClose and startup tasks into ctx.ready.
 */
const { openDatabase } = require('./db');
const { createAuth } = require('./auth');
const { createSite } = require('./site');

module.exports = {
  async register(ctx) {
    ctx.db = await openDatabase(ctx.config, ctx.log);
    ctx.onClose.push(() => ctx.db.close());

    ctx.site = await createSite(ctx); // live switches: accounts, AI and events all read these

    ctx.auth = await createAuth(ctx);
    ctx.onClose.push(() => ctx.auth.close());

    const optional = ['./audit', './api-keys', './live', './chat', './admin', './staff-users', './user-tags', './updates', './home-messages', './ai', './sync', './connection', './system', './ide'];
    for (const name of optional) {
      let mod;
      try {
        mod = require(name);
      } catch (err) {
        if (err.code === 'MODULE_NOT_FOUND' && err.message.includes(`'${name}'`)) continue;
        throw err;
      }
      await mod.register(ctx);
    }
  },
};
