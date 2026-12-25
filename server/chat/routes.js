'use strict';
const express = require('express');
const { HttpError, id: validId, cleanText, oneOf } = require('../util/validate');
const { buildIceServers } = require('../util/ice');
const { actorOf } = require('../roles');

/** Chat REST API. Realtime delivery happens in sockets.js through the `notify` hooks. */
function createChatRouter({ config, auth, audit, service, uploads, notify }) {
  const router = express.Router();
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  router.use('/chat', auth.requireAccount);

  router.get('/chat/conversations', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store').json({ conversations: await service.listConversations(req.user.id) });
  }));

  router.post('/chat/dm', wrap(async (req, res) => {
    const { conversation, created } = await service.openDm(req.user.id, validId(req.body?.userId, 'userId'));
    if (created) await notify.conversationCreated(conversation);
    res.status(created ? 201 : 200).json({ conversation });
  }));

  router.post('/chat/groups', wrap(async (req, res) => {
    const { conversation, memberIds } = await service.createGroup(req.user.id, { name: req.body?.name, memberIds: Array.isArray(req.body?.memberIds) ? req.body.memberIds : [] });
    await notify.conversationCreated(conversation, memberIds);
    res.status(201).json({ conversation });
  }));

  router.get('/chat/conversations/:id', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store').json({ conversation: await service.getConversation(req.params.id, req.user.id) });
  }));

  router.patch('/chat/conversations/:id', wrap(async (req, res) => {
    const id = await service.updateConversation(req.user.id, req.params.id, { name: req.body?.name, perms: req.body?.perms });
    await notify.conversationChanged(id);
    res.json({ conversation: await service.getConversation(id, req.user.id) });
  }));

  router.post('/chat/conversations/:id/members', wrap(async (req, res) => {
    const out = await service.addMembers(req.user.id, req.params.id, Array.isArray(req.body?.userIds) ? req.body.userIds : []);
    await notify.membersChanged(out.conversationId, { added: out.added });
    res.json({ added: out.added, conversation: await service.getConversation(out.conversationId, req.user.id) });
  }));

  router.delete('/chat/conversations/:id/members/:userId', wrap(async (req, res) => {
    const out = await service.removeMember(req.user.id, req.params.id, String(req.params.userId));
    await notify.memberRemoved(out);
    res.json({ ok: true, deleted: out.deleted });
  }));

  router.patch('/chat/conversations/:id/members/:userId', wrap(async (req, res) => {
    const id = await service.setRole(req.user.id, req.params.id, String(req.params.userId), req.body?.role);
    await notify.conversationChanged(id);
    res.json({ ok: true });
  }));

  router.post('/chat/conversations/:id/mute', wrap(async (req, res) => {
    await service.setMuted(req.user.id, req.params.id, req.body?.muted !== false);
    res.json({ ok: true, muted: req.body?.muted !== false });
  }));

  router.get('/chat/conversations/:id/messages', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await service.history(req.user.id, req.params.id, { before: req.query.before, limit: req.query.limit }));
  }));

  router.post('/chat/conversations/:id/messages', wrap(async (req, res) => {
    const { message, muted } = await service.sendMessage(req.user.id, req.params.id, { body: req.body?.body, attachmentId: req.body?.attachmentId, replyTo: req.body?.replyTo });
    await notify.messageCreated(message, { muted });
    res.status(201).json({ message });
  }));

  router.patch('/chat/messages/:id', wrap(async (req, res) => {
    const message = await service.editMessage(req.user.id, req.params.id, req.body?.body);
    await notify.messageEdited(message);
    res.json({ message });
  }));

  router.delete('/chat/messages/:id', wrap(async (req, res) => {
    const out = await service.deleteMessage(req.user.id, req.params.id);
    await notify.messageDeleted(out);
    res.json({ ok: true });
  }));

  router.post('/chat/conversations/:id/read', wrap(async (req, res) => {
    const out = await service.markRead(req.user.id, req.params.id, req.body?.messageId);
    if (out && req.body?.receipt !== false) await notify.read(out, req.user.id);
    res.json({ ok: true });
  }));

  // Raw upload: POST /api/chat/uploads?conversationId=...&name=...&kind=file|voice&duration=ms with the file as the body.
  router.post('/chat/uploads', express.raw({ type: () => true, limit: config.chat.maxUploadBytes }), wrap(async (req, res) => {
    const attachment = await uploads.upload(req.user, {
      conversationId: String(req.query.conversationId || ''),
      name: req.query.name,
      kind: req.query.kind,
      durationMs: req.query.duration,
      mime: req.get('content-type'),
      body: req.body,
    });
    res.status(201).json({ attachment });
  }));

  router.get('/chat/files/:id', wrap(async (req, res) => uploads.serve(req.user, req.params.id, res)));

  router.get('/chat/blocks', wrap(async (req, res) => res.json({ blocked: await service.listBlocks(req.user.id) })));
  router.post('/chat/blocks', wrap(async (req, res) => res.json(await service.block(req.user.id, validId(req.body?.userId, 'userId')))));
  router.delete('/chat/blocks/:userId', wrap(async (req, res) => res.json(await service.unblock(req.user.id, String(req.params.userId).slice(0, 64)))));

  router.post('/chat/reports', wrap(async (req, res) => {
    res.status(201).json(await service.report(req.user.id, { conversationId: req.body?.conversationId, messageId: req.body?.messageId, userId: req.body?.userId, reason: req.body?.reason, details: req.body?.details }));
  }));

  router.get('/chat/presence', wrap(async (req, res) => {
    const ids = String(req.query.ids || '').split(',').filter(Boolean).slice(0, 100);
    res.set('Cache-Control', 'no-store').json({ presence: await notify.presenceOf(ids) });
  }));

  router.get('/chat/ice', (req, res) => {
    res.set('Cache-Control', 'no-store').json({ iceServers: buildIceServers(config, `c${req.user.id}`), maxParticipants: config.chat.maxCallParticipants });
  });

  // ---- moderation (administrators)
  router.get('/admin/reports', auth.requireAdmin, wrap(async (req, res) => {
    res.json({ reports: await service.listReports(['open', 'resolved'].includes(req.query.status) ? req.query.status : 'open') });
  }));

  router.post('/admin/reports/:id/resolve', auth.requireAdmin, wrap(async (req, res) => {
    const action = oneOf(req.body?.action ?? 'none', ['none', 'delete_message', 'ban_24h'], 'action');
    const actor = actorOf(req);
    const resolution = cleanText(req.body?.resolution ?? '', { max: 300 });
    const out = await service.resolveReport(actor, req.params.id, { resolution, action });
    if (out.messageId) await notify.messageDeleted({ id: out.messageId, conversationId: out.conversationId });
    await audit.record(actor, 'report.resolve', out.about, [action === 'none' ? '' : action, resolution].filter(Boolean).join(': '));
    res.json({ ok: true });
  }));

  router.use('/chat', (_req, _res, next) => next(new HttpError(404, 'not_found', 'Unknown chat endpoint.')));
  return router;
}

module.exports = { createChatRouter };
