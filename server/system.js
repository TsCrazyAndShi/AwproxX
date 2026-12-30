'use strict';
/**
 * What the owner may see of the server from the consoles in the browser: settings (secrets only as "set"), packages and
 * the database. All of it only looks. Changing settings or packages needs the server's own terminal: npm run cli.
 */
const express = require('express');
const { actorOf, RANK } = require('./roles');
const { HttpError } = require('./util/validate');
const { createLimiter } = require('./util/rate');
const settings = require('./settings');
const packages = require('./packages');
const { tryOut } = require('./db/check');

function register(ctx) {
  const { app, auth, config, db } = ctx;
  const env = ctx.overrides.env || process.env;
  const limiter = createLimiter({ windowMs: 60_000, max: 20 * config.auth.rateScale });
  ctx.onClose.push(() => limiter.stop());
  const router = express.Router();
  const only = (req, _res, next) => {
    if (actorOf(req).rank < RANK.owner) return next(new HttpError(403, 'forbidden', 'Only the owner can see the server\'s setup.'));
    return next(limiter.hit(req.ip).ok ? undefined : new HttpError(429, 'rate_limited', 'Slow down a little.'));
  };
  const show = (fn) => async (req, res) => {
    const out = await Promise.resolve(fn(req)).catch((err) => { throw err instanceof HttpError ? err : new HttpError(424, 'failed', err.message); });
    res.set('Cache-Control', 'no-store').json(out);
  };
  router.use('/admin/system', auth.requireAdmin, only);

  router.get('/admin/system/settings', show(() => ({ settings: settings.list(env), problems: settings.problems(Object.fromEntries([...settings.KNOWN.keys()].filter((k) => env[k]).map((k) => [k, env[k]]))) })));
  router.get('/admin/system/packages', show(async (req) => ({ node: process.version, packages: await (req.query.newer === '1' ? packages.newer(config.root) : packages.installed(config.root)) })));
  router.get('/admin/system/packages/audit', show(() => packages.audit(config.root)));
  router.post('/admin/system/packages/about', show((req) => packages.about(req.body?.name)));
  router.post('/admin/system/database', show(async () => ({ steps: await tryOut(db) })));
  app.use('/api', router);
}

module.exports = { register };
