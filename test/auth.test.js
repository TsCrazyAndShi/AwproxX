'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, client } = require('./helpers');

test('accounts: signup, session, login, lockout, guests, reset', async (t) => {
  const srv = await startTestServer({ ALLOW_GUESTS: 'true' });
  t.after(() => srv.stop());
  const mails = [];
  srv.app.ctx.auth.mailer.send = async (m) => { mails.push(m); return { delivered: true, channel: 'test' }; };

  await t.test('anonymous /me reports features and no user', async () => {
    const c = client(srv.base);
    const r = await c.get('/api/auth/me');
    assert.equal(r.status, 200);
    assert.equal(r.json.user, null);
    assert.equal(r.json.features.guests, true);
  });

  const alice = client(srv.base);
  await t.test('signup validates and creates an account with an HttpOnly cookie', async () => {
    let r = await alice.post('/api/auth/signup', { username: 'al', password: 'longenoughpassword1' });
    assert.equal(r.status, 400);
    r = await alice.post('/api/auth/signup', { username: 'alice', password: 'short' });
    assert.equal(r.status, 400);
    r = await alice.post('/api/auth/signup', { username: 'alice', password: 'password123' });
    assert.equal(r.status, 400, 'common password rejected');
    r = await alice.post('/api/auth/signup', { username: 'alice', email: 'alice@example.com', password: 'correct horse battery' });
    assert.equal(r.status, 201);
    assert.equal(r.json.user.username, 'alice');
    assert.equal(r.json.user.isGuest, false);
    assert.equal(r.json.user.og, true, 'made while the version is 1.0.0 - 1.1.0');
    assert.equal(r.json.user.password_hash, undefined, 'never expose the hash');
    const setCookie = r.headers.getSetCookie().join(';');
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Lax/i);
    const me = await alice.get('/api/auth/me');
    assert.equal(me.json.user.username, 'alice');
    assert.equal(me.json.user.email, 'alice@example.com');
  });

  await t.test('passwords are stored hashed, never in plain text', async () => {
    const row = await srv.app.ctx.db.get("SELECT password_hash FROM users WHERE username_lc = 'alice'");
    assert.match(row.password_hash, /^scrypt\$/);
    assert.ok(!row.password_hash.includes('correct horse'));
  });

  await t.test('duplicate username and email are rejected', async () => {
    const c = client(srv.base);
    let r = await c.post('/api/auth/signup', { username: 'ALICE', password: 'another long password' });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'username_taken');
    r = await c.post('/api/auth/signup', { username: 'alice2', email: 'ALICE@example.com', password: 'another long password' });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'email_taken');
  });

  await t.test('cross-origin state changes with a session cookie are blocked', async () => {
    const r = await alice.post('/api/auth/logout', {}, { headers: { origin: 'https://evil.example' } });
    assert.equal(r.status, 403);
    assert.equal(r.json.error, 'bad_origin');
  });

  await t.test('logout then login by username or email works; wrong password does not', async () => {
    let r = await alice.post('/api/auth/logout', {});
    assert.equal(r.status, 200);
    assert.equal((await alice.get('/api/auth/me')).json.user, null);
    r = await alice.post('/api/auth/login', { identifier: 'alice', password: 'wrong password here' });
    assert.equal(r.status, 401);
    r = await alice.post('/api/auth/login', { identifier: 'nobody', password: 'wrong password here' });
    assert.equal(r.status, 401);
    assert.equal(r.json.message, 'Wrong username or password.', 'same message for unknown user');
    r = await alice.post('/api/auth/login', { identifier: 'Alice@Example.com', password: 'correct horse battery' });
    assert.equal(r.status, 200);
    assert.equal((await alice.get('/api/auth/me')).json.user.username, 'alice');
  });

  await t.test('repeated failures lock the account temporarily', async () => {
    const bob = client(srv.base);
    await bob.post('/api/auth/signup', { username: 'bobby', password: 'bobs long password!' });
    const c = client(srv.base);
    let last;
    for (let i = 0; i < 9; i++) last = await c.post('/api/auth/login', { identifier: 'bobby', password: `wrong password ${i}` });
    assert.equal(last.status, 429);
    assert.equal(last.json.error, 'account_locked');
    const ok = await c.post('/api/auth/login', { identifier: 'bobby', password: 'bobs long password!' });
    assert.equal(ok.status, 429, 'correct password is refused while locked');
  });

  await t.test('failures from one address do not lock the owner out from another', async () => {
    await client(srv.base).post('/api/auth/signup', { username: 'danny', password: 'dans long password!' });
    const stranger = client(srv.base);
    for (let i = 0; i < 9; i++) await stranger.post('/api/auth/login', { identifier: 'danny', password: `wrong password ${i}` }, { headers: { 'x-forwarded-for': '203.0.113.9' } });
    const owner = await client(srv.base).post('/api/auth/login', { identifier: 'danny', password: 'dans long password!' }, { headers: { 'x-forwarded-for': '198.51.100.7' } });
    assert.equal(owner.status, 200, 'usernames are public, so a stranger must not be able to keep someone out');
  });

  await t.test('guest access, then upgrading the guest keeps the same user id', async () => {
    const g = client(srv.base);
    let r = await g.post('/api/auth/guest', {});
    assert.equal(r.status, 201);
    assert.equal(r.json.user.isGuest, true);
    assert.equal(r.json.user.og, false, 'guests get no tags');
    const guestId = r.json.user.id;
    r = await g.post('/api/auth/signup', { username: 'carol', password: 'a long upgraded passphrase' });
    assert.equal(r.status, 200);
    assert.equal(r.json.upgraded, true);
    assert.equal(r.json.user.id, guestId);
    assert.equal(r.json.user.isGuest, false);
    assert.equal(r.json.user.og, true, 'the upgraded account is OG');
  });

  await t.test('password reset: generic response, single use, old sessions revoked', async () => {
    const c = client(srv.base);
    let r = await c.post('/api/auth/password/forgot', { email: 'nobody@example.com' });
    assert.equal(r.status, 202);
    assert.equal(mails.length, 0);
    r = await c.post('/api/auth/password/forgot', { email: 'alice@example.com' });
    assert.equal(r.status, 202);
    assert.equal(mails.length, 1);
    const tokenValue = /#reset=([\w-]+)/.exec(mails[0].text)[1];
    r = await c.post('/api/auth/password/reset', { token: tokenValue, password: 'a brand new password' });
    assert.equal(r.status, 200);
    r = await c.post('/api/auth/password/reset', { token: tokenValue, password: 'yet another password!' });
    assert.equal(r.status, 400, 'token is single use');
    assert.equal((await alice.get('/api/auth/me')).json.user, null, 'existing session was revoked');
    r = await c.post('/api/auth/login', { identifier: 'alice', password: 'a brand new password' });
    assert.equal(r.status, 200);
  });

  await t.test('profile update and user search (settings sync with the account: sync.test.js)', async () => {
    const c = client(srv.base);
    await c.post('/api/auth/login', { identifier: 'alice', password: 'a brand new password' });
    let r = await c.patch('/api/me/profile', { displayName: 'Alice A.', bio: 'hello' });
    assert.equal(r.json.user.displayName, 'Alice A.');
    r = await c.get('/api/users/search?q=bo');
    assert.equal(r.status, 200);
    assert.ok(r.json.users.some((u) => u.username === 'bobby'));
    assert.ok(!r.json.users.some((u) => u.email), 'search never leaks emails');
  });
});
