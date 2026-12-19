'use strict';
/* Staff roles (admin, coowner, owner): no email needed, and the rank rules. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { staffServer, client, PASSWORD } = require('./staff-helpers');

test('roles', async (t) => {
  const { srv, db, people, make, role } = await staffServer(t);
  for (const [n, r] of [['olive', 'owner'], ['cody', 'coowner'], ['adam', 'admin'], ['adele', 'admin'], ['mira', 'user'], ['moe', 'user']]) await make(n, r);

  await t.test('OG covers accounts made in versions 1.0.0 - 1.1.0', () => {
    const { isOgVersion } = require('../server/roles');
    const versions = ['0.9.9', '1.0.0', '1.0.7', '1.1.0', '1.1.0-beta.1', '1.1.1', '1.2.0', '2.0.0'];
    assert.deepEqual(versions.map(isOgVersion), [false, true, true, true, true, false, false, false]);
  });

  await t.test('accounts and staff need no email', async () => {
    assert.equal((await db.get('SELECT email FROM users WHERE id = ?', [people.olive.id])).email, null);
    const login = await client(srv.base).post('/api/auth/login', { identifier: 'olive', password: PASSWORD });
    assert.equal(login.status, 200);
    assert.equal(login.json.user.role, 'owner');
  });

  await t.test('only staff reach the console, and each sees what they may do', async () => {
    assert.equal((await people.mira.c.get('/api/admin/overview')).status, 403);
    assert.equal((await client(srv.base).get('/api/admin/overview')).status, 403);
    const o = (await people.olive.c.get('/api/admin/overview')).json.you;
    assert.deepEqual([o.role, o.canManageRoles, o.grantable], ['owner', true, ['user', 'admin', 'coowner']]);
    const a = (await people.adam.c.get('/api/admin/overview')).json.you;
    assert.deepEqual([a.role, a.canManageRoles], ['admin', false]);
  });

  await t.test('role changes follow the rank rules', async () => {
    const set = (who, target, r) => people[who].c.put(`/api/admin/users/${people[target].id}/role`, { role: r });
    assert.equal((await set('adam', 'mira', 'admin')).status, 403, 'admins cannot change roles');
    assert.equal((await set('cody', 'mira', 'coowner')).status, 403, 'co-owners cannot make co-owners');
    assert.equal((await set('cody', 'mira', 'owner')).status, 403, 'nobody can make owners here');
    assert.equal((await set('olive', 'mira', 'owner')).status, 403);
    assert.equal((await set('cody', 'olive', 'user')).status, 403, 'cannot touch a higher rank');
    assert.equal((await set('cody', 'cody', 'user')).status, 400, 'cannot change yourself');
    assert.equal((await set('olive', 'mira', 'wizard')).status, 403);
    assert.equal((await set('cody', 'mira', 'admin')).status, 200);
    assert.equal(await role('mira'), 'admin');
    assert.equal((await set('olive', 'mira', 'coowner')).status, 200);
    assert.equal((await set('olive', 'mira', 'user')).status, 200);
    const g = await client(srv.base).post('/api/auth/guest', {});
    assert.equal((await people.olive.c.put(`/api/admin/users/${g.json.user.id}/role`, { role: 'admin' })).status, 400, 'guests cannot hold roles');
  });

  await t.test('suspensions respect rank', async () => {
    const ban = (who, target) => people[who].c.post(`/api/admin/users/${people[target].id}/ban`, { hours: 1 });
    assert.equal((await ban('adam', 'adele')).status, 403, 'peers are protected');
    assert.equal((await ban('adam', 'cody')).status, 403);
    assert.equal((await ban('adam', 'adam')).status, 400);
    assert.equal((await ban('adam', 'moe')).status, 200);
    assert.equal((await people.olive.c.del(`/api/admin/users/${people.moe.id}/ban`)).status, 200);
    assert.equal((await ban('olive', 'adele')).status, 200);
  });

  await t.test('user search and the staff filter work', async () => {
    const names = async (q) => (await people.olive.c.get(`/api/admin/users${q}`)).json.users.map((u) => u.username);
    assert.deepEqual(await names('?q=cod'), ['cody']);
    assert.deepEqual(await names('?q=%25'), [], 'a percent sign is not a wildcard');
    assert.deepEqual((await names('?staff=1')).sort(), ['adam', 'adele', 'cody', 'olive']);
  });

  await t.test('an email address never grants a role, at sign-up or sign-in', async () => {
    // The server runs with the old ADMIN_EMAILS setting naming this address (test/staff-helpers.js): it grants nothing.
    const boss = await make('boss', 'user', { email: 'boss@example.com' });
    assert.equal(await role('boss'), 'user', 'nobody becomes staff by signing up with an address');
    assert.equal((await client(srv.base).post('/api/auth/login', { identifier: 'boss', password: PASSWORD })).status, 200);
    assert.equal(await role('boss'), 'user', 'or by signing in with it');
    await db.run("UPDATE users SET role = 'owner' WHERE id = ?", [boss.id]);
    await client(srv.base).post('/api/auth/login', { identifier: 'boss', password: PASSWORD });
    assert.equal(await role('boss'), 'owner', 'a role given the proper way stays');
  });
});
