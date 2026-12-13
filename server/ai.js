'use strict';
/**
 * AI module: a locked-down relay to OpenRouter's FREE models.
 * The API key stays on the server. Only models whose prompt and completion price are both 0 are accepted,
 * so a request can never spend credits. Replies are streamed back to the browser as server-sent events.
 */
const express = require('express');
const { HttpError } = require('./util/validate');
const { createLimiter } = require('./util/rate');
const { createModelCache, freeModels } = require('./ai-models');
const { createRelay } = require('./ai-relay');

const ROLES = new Set(['user', 'assistant']);
// A picture of the screen, sent with the last message (the AI app's screen sharing). At most about 1.1 MB.
const IMAGE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
const MAX_IMAGE_CHARS = 1_500_000;

function parseChat(body, cfg) {
  const msgs = Array.isArray(body?.messages) ? body.messages : [];
  if (!msgs.length || msgs.length > cfg.maxMessages) throw new HttpError(400, 'bad_messages', `Send between 1 and ${cfg.maxMessages} messages.`);
  let chars = 0;
  const messages = msgs.map((m) => {
    if (!m || !ROLES.has(m.role) || typeof m.content !== 'string' || !m.content.trim()) throw new HttpError(400, 'bad_messages', 'Each message needs a role and text.');
    chars += m.content.length;
    return { role: m.role, content: m.content };
  });
  const system = typeof body.system === 'string' ? body.system.trim().slice(0, 2000) : '';
  chars += system.length;
  if (chars > cfg.maxInputChars) throw new HttpError(413, 'too_long', 'That conversation is too long. Start a new chat or shorten it.');
  if (messages[messages.length - 1].role !== 'user') throw new HttpError(400, 'bad_messages', 'The last message must be from you.');
  const image = msgs[msgs.length - 1].image === undefined ? '' : String(msgs[msgs.length - 1].image);
  if (image && (image.length > MAX_IMAGE_CHARS || !IMAGE.test(image))) throw new HttpError(400, 'bad_image', 'That screen picture could not be used.');
  if (image) messages[messages.length - 1] = { role: 'user', content: [{ type: 'text', text: messages[messages.length - 1].content }, { type: 'image_url', image_url: { url: image } }] };
  const temp = Number(body.temperature);
  return {
    messages: system ? [{ role: 'system', content: system }, ...messages] : messages,
    temperature: body.temperature !== undefined && Number.isFinite(temp) ? Math.min(2, Math.max(0, temp)) : undefined,
    model: typeof body.model === 'string' ? body.model : '',
    image: Boolean(image),
  };
}

/** Waits for the browser to catch up, or to leave: a closed connection never fires 'drain'. */
const drained = (res) => new Promise((resolve) => {
  const done = () => { res.off('drain', done); res.off('close', done); resolve(); };
  res.on('drain', done);
  res.on('close', done);
});

function createAi({ config, log }) {
  const cfg = config.ai;
  const models = createModelCache({ config, log });
  const relay = createRelay({ config, models });
  const perUser = createLimiter({ windowMs: 60_000, max: cfg.requestsPerMinute * config.auth.rateScale });
  const perIp = createLimiter({ windowMs: 60_000, max: cfg.requestsPerMinute * 3 * config.auth.rateScale });
  const active = new Map();

  async function chat(req, res) {
    if (!cfg.apiKey) throw new HttpError(503, 'ai_disabled', 'AI is not set up on this server.');
    const wait = [perUser.hit(`u:${req.user.id}`), perIp.hit(`ip:${req.ip}`)].find((r) => !r.ok);
    if (wait) { res.set('Retry-After', String(Math.ceil(wait.retryMs / 1000))); throw new HttpError(429, 'rate_limited', 'You are sending requests too quickly. Wait a moment.'); }
    const input = parseChat(req.body, cfg);
    const model = (await models()).find((m) => m.id === input.model);
    if (!model) throw new HttpError(400, 'bad_model', 'Pick one of the free models from the list.');
    if (input.image && !model.vision) throw new HttpError(400, 'no_vision', 'That model cannot see pictures. Pick one marked "images".');
    if ((active.get(req.user.id) || 0) >= 2) throw new HttpError(429, 'busy', 'Two replies are already being written. Wait for one to finish.');

    const ctl = new AbortController();
    res.on('close', () => ctl.abort());
    active.set(req.user.id, (active.get(req.user.id) || 0) + 1);
    try {
      const reply = await relay.open(input, ctl.signal);
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' });
      if (reply.switchedTo) res.write(`data: ${JSON.stringify({ awx: { answeredBy: reply.switchedTo } })}\n\n`);
      for await (const chunk of reply.chunks) {
        if (ctl.signal.aborted) return;
        if (!res.write(chunk)) await drained(res);
      }
      res.end();
    } catch (err) {
      if (ctl.signal.aborted) return;
      if (res.headersSent) { res.write(`data: ${JSON.stringify({ error: { message: 'The stream was interrupted.' } })}\n\n`); res.end(); return; }
      if (err.extra?.retryAfter) res.set('Retry-After', String(err.extra.retryAfter));
      throw err;
    } finally {
      const n = (active.get(req.user.id) || 1) - 1;
      if (n > 0) active.set(req.user.id, n); else active.delete(req.user.id);
    }
  }

  return { models, chat, stop() { perUser.stop(); perIp.stop(); } };
}

async function register(ctx) {
  const { app, config, log, auth, site } = ctx;
  const aiOn = () => Boolean(config.ai.apiKey) && site.effective('ai');
  const ai = createAi({ config, log });
  ctx.onClose.push(() => ai.stop());
  const router = express.Router();
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  router.get('/ai/status', (_req, res) => res.set('Cache-Control', 'no-store').json({ enabled: aiOn() }));
  router.get('/ai/models', auth.requireAuth, wrap(async (_req, res) => {
    if (!aiOn()) throw new HttpError(503, 'ai_disabled', 'AI is not available on this server right now.');
    res.set('Cache-Control', 'no-store').json({ models: await ai.models() });
  }));
  router.post('/ai/chat', auth.requireAuth, express.json({ limit: '2mb' }), (_req, _res, next) => next(aiOn() ? undefined : new HttpError(503, 'ai_disabled', 'AI is not available on this server right now.')), wrap(ai.chat));
  app.use('/api', router);
  ctx.ai = ai;
}

module.exports = { register, createAi, freeModels };
