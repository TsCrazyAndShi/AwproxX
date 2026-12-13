'use strict';
/* Test helper: a server plus quick ways to create accounts (no email) with any role. */
const { startTestServer, client } = require('./helpers');

const PASSWORD = 'Sturdy-Pass-Phrase-42';
const ADMIN_KEY = 'roles-test-admin-key-0123456789';

/** `overrides` go to the app (for example a fixed clock as `now`); `env` adds settings. */
async function staffServer(t, overrides = {}, env = {}) {
  // ADMIN_EMAILS is a removed setting that must grant nothing any more (test/roles.test.js checks it).
  const srv = await startTestServer({ ADMIN_API_KEY: ADMIN_KEY, ADMIN_EMAILS: 'boss@example.com', ...env }, overrides);
  t.after(() => srv.stop());
  const { db } = srv.app.ctx;
  const people = {};
  const make = async (name, role = 'user', extra = {}) => {
    const c = client(srv.base);
    const r = await c.post('/api/auth/signup', { username: name, password: PASSWORD, ...extra });
    if (r.status !== 201) throw new Error(`${name} could not sign up: ${r.status} ${r.text}`);
    if (role !== 'user') await db.run('UPDATE users SET role = ? WHERE id = ?', [role, r.json.user.id]);
    people[name] = { c, id: r.json.user.id };
    return people[name];
  };
  const role = async (name) => (await db.get('SELECT role FROM users WHERE id = ?', [people[name].id])).role;
  return { srv, db, people, make, role };
}

module.exports = { staffServer, client, PASSWORD, ADMIN_KEY };
