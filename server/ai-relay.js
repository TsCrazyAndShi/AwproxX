'use strict';
/**
 * Gets one reply from OpenRouter's free models. When a model is busy or broken, the next free model is tried.
 * Failed tries still count against OpenRouter's per-minute limit for the whole account, so tries are capped
 * and a model that just failed is rested instead of being asked again.
 */
const { HttpError } = require('./util/validate');

const MAX_TRIES = 3;
const LONG_REST_MS = 5 * 60_000; // also the longest a daily-limit pause lasts, so buying credits takes effect soon
const MINUTE_PAUSE_MS = 60_000;
const MIN_WAIT_MS = 3000;
const BLOCK_PAUSE_MS = 15_000; // short, so a changed privacy setting works almost at once
const ROUTER = 'openrouter/free';

const seconds = (ms) => Math.max(1, Math.ceil(ms / 1000));
const inSeconds = (ms) => `${seconds(ms)} ${seconds(ms) === 1 ? 'second' : 'seconds'}`;
const limited = (message, waitMs) => new HttpError(429, 'ai_upstream', message, { retryAfter: seconds(waitMs) });
const busyError = (waitMs) => limited(`The free models are busy right now. Try again in about ${inSeconds(waitMs)}.`, waitMs);
// 424, not 502: Cloudflare replaces 502 replies with its own page, which hides the message.
const providerError = (detail) => new HttpError(424, 'ai_upstream', `The model provider returned an error${detail ? `: ${detail}` : '.'}`);
const blockedError = (waitMs) => new HttpError(424, 'ai_blocked', "This site's OpenRouter privacy settings are blocking the free models. The site owner can change them at openrouter.ai/settings/privacy.", { retryAfter: seconds(waitMs) });
const isPrivacyBlock = (status, error) => status === 404 && ((error?.metadata?.ineligibility_reasons || []).some((r) => /zdr|data.?policy|guardrail/i.test(String(r?.reason))) || /guardrail restrictions|data policy/i.test(String(error?.message)));
const canTryNext = (f) => f.status === 404 || f.status === 408 || f.status === 429 || f.status >= 500;

function limitError(pause, now) {
  const wait = pause.until - now;
  if (pause.scope === 'blocked') return blockedError(wait);
  if (pause.scope === 'minute') return limited(`The AI reached its free limit for this minute. Try again in about ${inSeconds(wait)}.`, wait);
  const hours = Math.max(1, Math.round((pause.resetAt - now) / 3_600_000));
  const when = pause.resetAt > now ? `They come back in about ${hours} ${hours === 1 ? 'hour' : 'hours'}.` : 'Try again later.';
  return limited(`This site has used all of today's free AI requests. ${when}`, wait);
}

/** Turns an OpenRouter error into what to do next. `scope` is 'model', or 'minute'/'day' when the whole account is limited. */
function readFailure(status, error, headers) {
  const meta = error?.metadata || {};
  const source = String(meta.limit_source || '');
  const scope = status !== 429 ? 'model' : /per_minute/i.test(source) ? 'minute' : /per_day|daily/i.test(source) ? 'day' : 'model';
  return {
    status,
    scope,
    blocked: isPrivacyBlock(status, error),
    detail: String(error?.message || '').slice(0, 200),
    resetAt: Number(headers?.get('x-ratelimit-reset') || meta.headers?.['X-RateLimit-Reset']) || 0,
    retryAfterMs: Number(headers?.get('retry-after')) * 1000 || 0,
  };
}

const parseEvent = (event) => event.split(/\r?\n/)
  .filter((line) => line.startsWith('data:'))
  .map((line) => line.slice(5).trim())
  .filter((data) => data && data !== '[DONE]')
  .flatMap((data) => { try { return [JSON.parse(data)]; } catch { return []; } });

/** Reads a stream until real words arrive, holding the bytes back so a model that fails first can still be swapped. */
async function untilFirstWords(body, onThinking) {
  const reader = body[Symbol.asyncIterator]();
  const decoder = new TextDecoder();
  const held = [];
  let text = '';
  for (;;) {
    const { value, done } = await reader.next();
    if (done) return { failure: readFailure(502, { message: 'The model sent back an empty reply.' }) };
    held.push(value);
    text += decoder.decode(value, { stream: true });
    const events = text.split(/\r?\n\r?\n/);
    text = events.pop();
    for (const json of events.flatMap(parseEvent)) {
      if (json.error) return { failure: readFailure(Number(json.error.code) || 502, json.error) };
      const delta = json.choices?.[0]?.delta;
      if (delta?.content) return { held, reader, answeredBy: String(json.model || '') };
      if (delta?.reasoning) onThinking();
    }
  }
}

async function* replay(held, reader) {
  yield* held;
  for (;;) {
    const { value, done } = await reader.next();
    if (done) return;
    yield value;
  }
}

function createRelay({ config, models }) {
  const cfg = config.ai;
  const resting = new Map(); // model id -> when it may be asked again
  let pause = null; // OpenRouter's limit for the whole account: { scope, until, resetAt }
  let lastGood = '';

  function chooseTries(wanted, list, now) {
    const rank = (m) => (m.id === wanted ? 0 : m.id === lastGood ? 1 : m.id === ROUTER ? 2 : 3);
    return list.filter((m) => !(resting.get(m.id) > now)).sort((a, b) => rank(a) - rank(b) || b.context - a.context).slice(0, MAX_TRIES);
  }

  function pauseAll(scope, resetAt) {
    const now = Date.now();
    const longest = scope === 'minute' ? MINUTE_PAUSE_MS : scope === 'blocked' ? Math.min(cfg.busyRestMs, BLOCK_PAUSE_MS) : LONG_REST_MS;
    pause = { scope, resetAt, until: now + Math.min(resetAt > now ? resetAt - now : longest, longest) };
    return limitError(pause, now);
  }

  async function freeRequestsLeft() {
    try {
      const r = await fetch(`${cfg.baseUrl}/key`, { headers: { authorization: `Bearer ${cfg.apiKey}` }, signal: AbortSignal.timeout(5000) });
      const left = r.ok ? (await r.json())?.data?.free_model_daily_requests?.remaining : null;
      return typeof left === 'number' ? left : null;
    } catch { return null; }
  }

  async function tryModel(id, input, signal) {
    const attempt = new AbortController();
    const cancel = () => attempt.abort();
    signal.addEventListener('abort', cancel, { once: true });
    let timer = setTimeout(cancel, cfg.firstWordMs);
    const stillThinking = () => { clearTimeout(timer); timer = setTimeout(cancel, cfg.firstWordMs); };
    try {
      const upstream = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        signal: attempt.signal,
        headers: { authorization: `Bearer ${cfg.apiKey}`, 'content-type': 'application/json', 'http-referer': config.publicUrl, 'x-title': 'AWprox X' },
        body: JSON.stringify({ model: id, messages: input.messages, temperature: input.temperature, max_tokens: cfg.maxOutputTokens, stream: true }),
      });
      if (!upstream.ok) {
        const error = await upstream.json().then((j) => j?.error, () => null);
        return { failure: readFailure(upstream.status, error, upstream.headers) };
      }
      const first = await untilFirstWords(upstream.body, stillThinking);
      if (first.failure) attempt.abort();
      return first;
    } catch (err) {
      if (signal.aborted) throw err;
      return { failure: readFailure(attempt.signal.aborted ? 408 : 502, { message: attempt.signal.aborted ? 'The model took too long to start.' : 'The model could not be reached.' }) };
    } finally {
      clearTimeout(timer);
    }
  }

  /** Returns the reply stream and, if a different model answered, its name. Throws a readable HttpError otherwise. */
  async function open(input, signal) {
    const now = Date.now();
    if (pause?.until > now) throw limitError(pause, now);
    pause = null;
    const list = (await models()).filter((m) => !input.image || m.vision); // a picture only goes to models that can see
    const soonest = (at) => Math.max(MIN_WAIT_MS, Math.min(...list.map((m) => (resting.get(m.id) || at) - at)));
    const tries = chooseTries(input.model, list, now);
    if (!tries.length) throw busyError(soonest(now));
    const failures = [];
    const blocked = [];
    const restBlocked = () => blocked.forEach((id) => resting.set(id, Date.now() + LONG_REST_MS));
    for (const m of tries) {
      signal.throwIfAborted();
      const out = await tryModel(m.id, input, signal);
      if (!out.failure) {
        restBlocked();
        resting.delete(m.id);
        lastGood = m.id;
        const answered = out.answeredBy || m.id;
        const switchedTo = m.id === input.model ? '' : list.find((x) => x.id === answered || x.id === `${answered}:free`)?.name || m.name;
        return { switchedTo, chunks: replay(out.held, out.reader) };
      }
      const f = out.failure;
      if (f.scope !== 'model') throw pauseAll(f.scope, f.resetAt);
      if (!canTryNext(f)) throw providerError(f.detail);
      failures.push(f);
      if (f.blocked) { blocked.push(m.id); models.refresh(); continue; }
      resting.set(m.id, Date.now() + Math.min(f.retryAfterMs || (f.status === 404 ? LONG_REST_MS : cfg.busyRestMs), LONG_REST_MS));
    }
    if (failures.every((f) => f.blocked)) throw pauseAll('blocked', 0);
    restBlocked();
    if (!failures.some((f) => f.status === 429)) throw providerError(failures.at(-1).detail);
    if ((await freeRequestsLeft()) === 0) throw pauseAll('day', 0);
    throw busyError(soonest(Date.now()));
  }

  return { open };
}

module.exports = { createRelay };
