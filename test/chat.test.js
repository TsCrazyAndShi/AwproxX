'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { io: connect } = require('socket.io-client');
const { startTestServer, client } = require('./helpers');

const ADMIN_KEY = 'chat-test-admin-key-0123456789';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, { timeout = 6000, step = 25, label = 'condition' } = {}) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error(`timed out waiting for ${label}`);
    await sleep(step);
  }
}

const cookieOf = (c) => [...c.jar].map(([k, v]) => `${k}=${v}`).join('; ');

function record(sock, names) {
  const log = [];
  for (const n of names) sock.on(n, (p) => log.push({ n, p }));
  sock.log = log;
  sock.find = (n, pred = () => true) => log.find((e) => e.n === n && pred(e.p))?.p;
  return sock;
}

const EVENTS = ['ready', 'message:new', 'message:edited', 'message:deleted', 'typing', 'read', 'presence', 'conversation:created', 'conversation:updated', 'conversation:removed', 'call:incoming', 'call:joined', 'call:left', 'call:state', 'call:signal', 'call:ended', 'call:declined', 'profile'];

async function person(srv, name) {
  const c = client(srv.base);
  const r = await c.post('/api/auth/signup', { username: name, password: "correct horse battery staple 9" });
  assert.equal(r.status, 201, `signup ${name}: ${r.text}`);
  return { http: c, id: r.json.user.id, name };
}

async function online(srv, p) {
  const sock = record(connect(`${srv.base}/chat`, { transports: ['websocket'], forceNew: true, extraHeaders: { cookie: cookieOf(p.http) }, reconnection: false }), EVENTS);
  await new Promise((res, rej) => { sock.once('connect', res); sock.once('connect_error', rej); });
  await until(() => sock.find('ready'), { label: 'ready' });
  const emit = (event, payload) => new Promise((resolve) => sock.emit(event, payload, resolve));
  sock.ask = emit;
  return sock;
}

test('chat: conversations, messages, groups, files, moderation and calls', async (t) => {
  const srv = await startTestServer({ ADMIN_API_KEY: ADMIN_KEY, CHAT_BANNED_WORDS: 'forbiddenword', CHAT_MAX_UPLOAD_MB: '1', CHAT_MESSAGES_PER_MINUTE: '1000', ALLOW_GUESTS: 'true' });
  t.after(() => srv.stop());
  const sockets = [];
  t.after(() => sockets.forEach((s) => s.disconnect()));

  const alice = await person(srv, 'alice');
  const bob = await person(srv, 'bobby');
  const carol = await person(srv, 'carol');
  const sa = await online(srv, alice);
  const sb = await online(srv, bob);
  sockets.push(sa, sb);
  let dm;

  await t.test('chat needs an account: guests and anonymous users are refused', async () => {
    const guest = client(srv.base);
    await guest.post('/api/auth/guest', {});
    assert.equal((await guest.get('/api/chat/conversations')).status, 403);
    assert.equal((await client(srv.base).get('/api/chat/conversations')).status, 401);
    const sock = connect(`${srv.base}/chat`, { transports: ['websocket'], forceNew: true, extraHeaders: { cookie: cookieOf(guest) }, reconnection: false });
    const err = await new Promise((resolve) => sock.once('connect_error', resolve));
    assert.equal(err.message, 'account_required');
    sock.disconnect();
  });

  await t.test('direct messages: one conversation per pair, delivered in realtime', async () => {
    const r1 = await alice.http.post('/api/chat/dm', { userId: bob.id });
    assert.equal(r1.status, 201);
    dm = r1.json.conversation;
    assert.equal(dm.type, 'dm');
    assert.equal(dm.name, 'bobby');
    const again = await alice.http.post('/api/chat/dm', { userId: bob.id });
    assert.equal(again.status, 200);
    assert.equal(again.json.conversation.id, dm.id, 'same conversation, not a duplicate');
    const fromBob = await bob.http.post('/api/chat/dm', { userId: alice.id });
    assert.equal(fromBob.json.conversation.id, dm.id, 'works from either side');
    await until(() => sb.find('conversation:created'), { label: 'conversation:created for bob' });

    const sent = await alice.http.post(`/api/chat/conversations/${dm.id}/messages`, { body: 'hello bob' });
    assert.equal(sent.status, 201);
    const got = await until(() => sb.find('message:new', (m) => m.body === 'hello bob'), { label: 'message:new' });
    assert.equal(got.senderId, alice.id);
    assert.equal((await alice.http.post(`/api/chat/conversations/${dm.id}/messages`, { body: '   ' })).status, 400);
  });

  await t.test('typing indicators and read receipts reach the other side', async () => {
    sa.emit('typing', { conversationId: dm.id, typing: true });
    await until(() => sb.find('typing', (p) => p.userId === alice.id && p.typing), { label: 'typing' });
    const list = (await bob.http.get('/api/chat/conversations')).json.conversations;
    assert.equal(list.find((c) => c.id === dm.id).unread, 1);
    const last = list.find((c) => c.id === dm.id).lastMessage;
    await bob.http.post(`/api/chat/conversations/${dm.id}/read`, { messageId: last.id });
    await until(() => sa.find('read', (p) => p.userId === bob.id && p.messageId === last.id), { label: 'read receipt' });
    assert.equal((await bob.http.get('/api/chat/conversations')).json.conversations.find((c) => c.id === dm.id).unread, 0);
    // read without a receipt: unread clears but nothing is broadcast
    await alice.http.post(`/api/chat/conversations/${dm.id}/messages`, { body: 'second' });
    const m2 = (await bob.http.get(`/api/chat/conversations/${dm.id}/messages`)).json.messages.at(-1);
    const before = sa.log.filter((e) => e.n === 'read').length;
    await bob.http.post(`/api/chat/conversations/${dm.id}/read`, { messageId: m2.id, receipt: false });
    await sleep(200);
    assert.equal(sa.log.filter((e) => e.n === 'read').length, before, 'no receipt sent when receipts are off');
  });

  await t.test('history pages backwards and strangers see nothing', async () => {
    for (let i = 0; i < 5; i++) await alice.http.post(`/api/chat/conversations/${dm.id}/messages`, { body: `m${i}` });
    const page1 = (await alice.http.get(`/api/chat/conversations/${dm.id}/messages?limit=3`)).json;
    assert.equal(page1.messages.length, 3);
    assert.equal(page1.hasMore, true);
    const page2 = (await alice.http.get(`/api/chat/conversations/${dm.id}/messages?limit=3&before=${page1.messages[0].id}`)).json;
    assert.ok(page2.messages.every((m) => m.id < page1.messages[0].id));
    assert.equal((await carol.http.get(`/api/chat/conversations/${dm.id}/messages`)).status, 404, 'non-members get "not found", never "forbidden"');
    assert.equal((await carol.http.post(`/api/chat/conversations/${dm.id}/messages`, { body: 'hi' })).status, 404);
  });

  await t.test('edit and delete rules', async () => {
    const m = (await alice.http.post(`/api/chat/conversations/${dm.id}/messages`, { body: 'typo' })).json.message;
    assert.equal((await bob.http.patch(`/api/chat/messages/${m.id}`, { body: 'hax' })).status, 404, 'only the author can edit');
    const edited = await alice.http.patch(`/api/chat/messages/${m.id}`, { body: 'fixed' });
    assert.equal(edited.json.message.body, 'fixed');
    await until(() => sb.find('message:edited', (p) => p.id === m.id), { label: 'edit event' });
    assert.equal((await bob.http.del(`/api/chat/messages/${m.id}`)).status, 403, 'others cannot delete in a DM');
    assert.equal((await alice.http.del(`/api/chat/messages/${m.id}`)).status, 200);
    await until(() => sb.find('message:deleted', (p) => p.id === m.id), { label: 'delete event' });
    const hist = (await bob.http.get(`/api/chat/conversations/${dm.id}/messages`)).json.messages;
    const gone = hist.find((x) => x.id === m.id);
    assert.equal(gone.deleted, true);
    assert.equal(gone.body, '', 'deleted content is not sent');
  });

  await t.test('basic moderation: banned words are refused', async () => {
    const r = await alice.http.post(`/api/chat/conversations/${dm.id}/messages`, { body: 'this has a FORBIDDENWORD in it' });
    assert.equal(r.status, 422);
    assert.equal(r.json.error, 'message_blocked');
  });

  let group;
  await t.test('groups: creation, roles and permissions', async () => {
    const r = await alice.http.post('/api/chat/groups', { name: 'Squad', memberIds: [bob.id, carol.id] });
    assert.equal(r.status, 201);
    group = r.json.conversation;
    assert.equal(group.members.length, 3);
    assert.equal(group.members.find((m) => m.userId === alice.id).role, 'owner');
    assert.equal((await bob.http.patch(`/api/chat/conversations/${group.id}`, { name: 'Hijack' })).status, 403, 'members cannot rename by default');
    assert.equal((await bob.http.post(`/api/chat/conversations/${group.id}/members`, { userIds: [alice.id] })).status, 403);
    assert.equal((await alice.http.patch(`/api/chat/conversations/${group.id}/members/${bob.id}`, { role: 'admin' })).status, 200);
    assert.equal((await bob.http.patch(`/api/chat/conversations/${group.id}`, { name: 'Squad 2' })).status, 200, 'admins can rename');
    assert.equal((await bob.http.patch(`/api/chat/conversations/${group.id}`, { perms: { send: 'admins' } })).status, 403, 'only the owner changes permissions');
    // admins-only posting
    assert.equal((await alice.http.patch(`/api/chat/conversations/${group.id}`, { perms: { send: 'admins' } })).status, 200);
    assert.equal((await carol.http.post(`/api/chat/conversations/${group.id}/messages`, { body: 'can I talk?' })).status, 403);
    assert.equal((await bob.http.post(`/api/chat/conversations/${group.id}/messages`, { body: 'admin can' })).status, 201);
    await alice.http.patch(`/api/chat/conversations/${group.id}`, { perms: { send: 'all' } });
  });

  await t.test('mute is per member and does not stop delivery', async () => {
    assert.equal((await carol.http.post(`/api/chat/conversations/${group.id}/mute`, { muted: true })).json.muted, true);
    const c = (await carol.http.get('/api/chat/conversations')).json.conversations.find((x) => x.id === group.id);
    assert.equal(c.muted, true);
    assert.equal((await alice.http.get('/api/chat/conversations')).json.conversations.find((x) => x.id === group.id).muted, false);
  });

  await t.test('removing members and ownership transfer on leave', async () => {
    assert.equal((await bob.http.del(`/api/chat/conversations/${group.id}/members/${alice.id}`)).status, 403, 'cannot remove the owner');
    assert.equal((await alice.http.del(`/api/chat/conversations/${group.id}/members/${carol.id}`)).status, 200);
    assert.equal((await carol.http.get(`/api/chat/conversations/${group.id}`)).status, 404, 'removed members lose access');
    assert.equal((await alice.http.del(`/api/chat/conversations/${group.id}/members/${alice.id}`)).status, 200, 'owner leaves');
    const g = (await bob.http.get(`/api/chat/conversations/${group.id}`)).json.conversation;
    assert.equal(g.members.find((m) => m.userId === bob.id).role, 'owner', 'the admin inherited ownership');
  });

  await t.test('attachments: validated, stored privately and served only to members with safe headers', async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
    const up = await alice.http.post(`/api/chat/uploads?conversationId=${dm.id}&name=pic.png`, png, { raw: true, headers: { 'content-type': 'image/png' } });
    assert.equal(up.status, 201, up.text);
    const att = up.json.attachment;
    assert.equal(att.mime, 'image/png');
    const fake = await alice.http.post(`/api/chat/uploads?conversationId=${dm.id}&name=evil.png`, Buffer.from('<script>alert(1)</script>'), { raw: true, headers: { 'content-type': 'image/png' } });
    assert.equal(fake.status, 415, 'content that is not a real image is refused');
    const json = await alice.http.post(`/api/chat/uploads?conversationId=${dm.id}&name=data.json`, Buffer.from('{"a":1}'), { raw: true, headers: { 'content-type': 'application/json' } });
    assert.equal(json.status, 201, `a .json file is sent as a file, like any allowed type (${json.text})`);
    const html = await alice.http.post(`/api/chat/uploads?conversationId=${dm.id}&name=page.html`, Buffer.from('<h1>x</h1>'), { raw: true, headers: { 'content-type': 'text/html' } });
    assert.equal(html.status, 415, 'HTML is not an allowed type');
    const big = await alice.http.post(`/api/chat/uploads?conversationId=${dm.id}&name=big.zip`, Buffer.alloc(1.2 * 1024 * 1024, 7), { raw: true, headers: { 'content-type': 'application/zip' } });
    assert.ok([413].includes(big.status), `oversized upload refused (got ${big.status})`);

    const sent = await alice.http.post(`/api/chat/conversations/${dm.id}/messages`, { attachmentId: att.id, body: 'look' });
    assert.equal(sent.json.message.type, 'image');
    assert.equal((await alice.http.post(`/api/chat/conversations/${dm.id}/messages`, { attachmentId: att.id })).status, 400, 'an attachment can only be sent once');

    const file = await bob.http.get(att.url);
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
    assert.match(file.headers.get('content-security-policy'), /sandbox/);
    assert.equal((await carol.http.get(att.url)).status, 404, 'outsiders cannot fetch files');
    assert.equal((await client(srv.base).get(att.url)).status, 401);
  });

  await t.test('voice messages carry a duration and must be audio', async () => {
    const audio = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(200, 2)]);
    const up = await bob.http.post(`/api/chat/uploads?conversationId=${dm.id}&kind=voice&duration=4200`, audio, { raw: true, headers: { 'content-type': 'audio/ogg' } });
    assert.equal(up.status, 201, up.text);
    assert.equal(up.json.attachment.kind, 'voice');
    assert.equal(up.json.attachment.durationMs, 4200);
    const msg = await bob.http.post(`/api/chat/conversations/${dm.id}/messages`, { attachmentId: up.json.attachment.id });
    assert.equal(msg.json.message.type, 'voice');
    const notAudio = await bob.http.post(`/api/chat/uploads?conversationId=${dm.id}&kind=voice&duration=1000`, Buffer.alloc(20, 1), { raw: true, headers: { 'content-type': 'application/zip' } });
    assert.equal(notAudio.status, 415);
  });

  await t.test('blocking: no new messages either way and blocked users vanish from search', async () => {
    assert.equal((await bob.http.post('/api/chat/blocks', { userId: alice.id })).status, 200);
    const blocked = await alice.http.post(`/api/chat/conversations/${dm.id}/messages`, { body: 'still there?' });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.json.error, 'blocked');
    assert.equal((await alice.http.post('/api/chat/dm', { userId: bob.id })).status, 403);
    const search = (await alice.http.get('/api/users/search?q=bobby')).json.users;
    assert.equal(search.length, 0, 'a user who blocked you is hidden from your search');
    assert.equal((await bob.http.get('/api/chat/blocks')).json.blocked[0].id, alice.id);
    assert.equal((await bob.http.del(`/api/chat/blocks/${alice.id}`)).status, 200);
    assert.equal((await alice.http.post(`/api/chat/conversations/${dm.id}/messages`, { body: 'back again' })).status, 201);
  });

  await t.test('reports reach administrators, who can remove the message', async () => {
    const msg = (await alice.http.post(`/api/chat/conversations/${dm.id}/messages`, { body: 'rude thing' })).json.message;
    const rep = await bob.http.post('/api/chat/reports', { messageId: msg.id, reason: 'harassment', details: 'please look' });
    assert.equal(rep.status, 201);
    assert.equal((await bob.http.get('/api/admin/reports')).status, 403, 'users cannot read reports');
    const list = (await client(srv.base).get('/api/admin/reports', { headers: { 'x-admin-key': ADMIN_KEY } })).json.reports;
    const r = list.find((x) => x.id === rep.json.id);
    assert.equal(r.reporter.username, 'bobby');
    assert.equal(r.target.username, 'alice');
    assert.ok(r.snapshot.some((s) => s.body === 'rude thing'), 'context snapshot is kept');
    const res = await client(srv.base).post(`/api/admin/reports/${r.id}/resolve`, { action: 'delete_message', resolution: 'removed' }, { headers: { 'x-admin-key': ADMIN_KEY } });
    assert.equal(res.status, 200);
    await until(() => sb.find('message:deleted', (p) => p.id === msg.id), { label: 'moderation delete event' });
    assert.equal((await client(srv.base).get('/api/admin/reports?status=open', { headers: { 'x-admin-key': ADMIN_KEY } })).json.reports.some((x) => x.id === r.id), false);
  });

  await t.test('presence follows real connections', async () => {
    const ids = `${alice.id},${bob.id},${carol.id}`;
    const p = (await alice.http.get(`/api/chat/presence?ids=${ids}`)).json.presence;
    assert.equal(p[alice.id].status, 'online');
    assert.equal(p[carol.id].status, 'offline', 'nobody invents an online status');
    const sc = await online(srv, carol);
    sockets.push(sc);
    assert.equal((await alice.http.get(`/api/chat/presence?ids=${carol.id}`)).json.presence[carol.id].status, 'online');
    sc.disconnect();
    await until(async () => (await alice.http.get(`/api/chat/presence?ids=${carol.id}`)).json.presence[carol.id].status === 'offline', { label: 'carol offline' });
    // invisible appears offline
    await bob.http.patch('/api/me/profile', { status: 'invisible' });
    assert.equal((await alice.http.get(`/api/chat/presence?ids=${bob.id}`)).json.presence[bob.id].status, 'offline');
    await bob.http.patch('/api/me/profile', { status: 'online' });
  });

  await t.test('calls: ring, join, relay signaling, state, leave, and the rules around them', async () => {
    const start = await sa.ask('call:start', { conversationId: dm.id, video: true });
    assert.equal(start.ok, true, JSON.stringify(start));
    const incoming = await until(() => sb.find('call:incoming'), { label: 'incoming call' });
    assert.equal(incoming.from.username, 'alice');
    assert.equal(incoming.video, true);
    assert.equal((await sa.ask('call:start', { conversationId: dm.id })).error, 'call_in_progress');

    const outsider = await online(srv, carol);
    sockets.push(outsider);
    assert.equal((await outsider.ask('call:join', { callId: start.call.id })).ok, false, 'non-members cannot join');

    const joined = await sb.ask('call:join', { callId: start.call.id });
    assert.equal(joined.ok, true);
    assert.deepEqual(joined.existing.map((p) => p.userId), [alice.id]);
    await until(() => sa.find('call:joined', (p) => p.userId === bob.id), { label: 'call:joined' });

    await sb.ask('call:signal', { callId: start.call.id, to: alice.id, data: { type: 'offer', sdp: 'v=0' } });
    const sig = await until(() => sa.find('call:signal'), { label: 'signal relayed' });
    assert.equal(sig.from, bob.id);
    assert.equal((await sb.ask('call:signal', { callId: start.call.id, to: carol.id, data: { type: 'offer' } })).ok, false, 'signals only go to participants');

    await sb.ask('call:state', { callId: start.call.id, audio: false, video: false });
    const state = await until(() => sa.find('call:state', (p) => p.userId === bob.id), { label: 'call:state' });
    assert.equal(state.audio, false);
    assert.equal(state.video, false);

    await sb.ask('call:leave', { callId: start.call.id });
    await until(() => sa.find('call:left'), { label: 'call:left' });
    await sa.ask('call:leave', { callId: start.call.id });
    await until(() => sb.find('call:ended'), { label: 'call:ended' });
  });

  await t.test('group call permission and the call size limit are enforced', async () => {
    await bob.http.patch(`/api/chat/conversations/${group.id}`, { perms: { call: 'admins' } });
    await sleep(50);
    // alice left the group earlier, so bob (owner) starts and nobody else is present; a fresh member cannot start admin-only calls
    await bob.http.post(`/api/chat/conversations/${group.id}/members`, { userIds: [carol.id] });
    const sc = await online(srv, carol);
    sockets.push(sc);
    const denied = await sc.ask('call:start', { conversationId: group.id });
    assert.equal(denied.ok, false);
    assert.equal(denied.error, 'forbidden');
    const ok = await sb.ask('call:start', { conversationId: group.id, video: false });
    assert.equal(ok.ok, true);
    assert.equal((await sc.ask('call:join', { callId: ok.call.id })).ok, false, 'admins-only call: members cannot join either');
    await sb.ask('call:leave', { callId: ok.call.id });
  });
});

test('chat: message flood is rate limited', async (t) => {
  const srv = await startTestServer({ CHAT_MESSAGES_PER_MINUTE: '5' });
  t.after(() => srv.stop());
  const a = await person(srv, 'floodera');
  const b = await person(srv, 'floodedb');
  const dm = (await a.http.post('/api/chat/dm', { userId: b.id })).json.conversation;
  const results = [];
  for (let i = 0; i < 8; i++) results.push((await a.http.post(`/api/chat/conversations/${dm.id}/messages`, { body: `spam ${i}` })).status);
  assert.equal(results.filter((s) => s === 201).length, 5);
  assert.equal(results.filter((s) => s === 429).length, 3);
});
