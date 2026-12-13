'use strict';
/* A stand-in for OpenRouter used by the AI tests: a model catalog, account limits and streamed chat replies. */
const http = require('node:http');

const CATALOG = [
  { id: 'vendor/alpha:free', name: 'Alpha (free)', context_length: 8000, pricing: { prompt: '0', completion: '0' }, architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] } },
  { id: 'vendor/beta:free', name: 'Beta (free)', context_length: 4000, pricing: { prompt: '0', completion: '0' }, architecture: { output_modalities: ['text'] } },
  { id: 'vendor/paid', name: 'Paid', context_length: 4000, pricing: { prompt: '0.000001', completion: '0.000002' }, architecture: { output_modalities: ['text'] } },
  { id: 'openrouter/auto', name: 'Auto', pricing: { prompt: '-1', completion: '-1' }, architecture: { output_modalities: ['text'] } },
  { id: 'vendor/pics:free', name: 'Pics', pricing: { prompt: '0', completion: '0' }, architecture: { output_modalities: ['image'] } },
  { id: 'vendor/music:free', name: 'Music', pricing: { prompt: '0', completion: '0' }, architecture: { output_modalities: ['text', 'audio'] } },
];
const HOUR = 3_600_000;
const limitHeaders = (limit, resetIn) => ({ 'x-ratelimit-limit': String(limit), 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Date.now() + resetIn) });

function fail(res, status, message, metadata = {}, headers = {}) {
  res.writeHead(status, headers);
  res.end(JSON.stringify({ error: { message, code: status, metadata } }));
}

function reply(res, how, model) {
  const event = (delta) => `data: ${JSON.stringify({ model, choices: [{ delta }] })}\n\n`;
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.write(': OPENROUTER PROCESSING\n\n');
  if (how === 'hang') return;
  if (how === 'empty') return res.end('data: [DONE]\n\n');
  if (how === 'stream-error') return res.end(`data: ${JSON.stringify({ model, error: { code: 429, message: 'Provider returned error', metadata: {} }, choices: [{ index: 0, delta: { content: '' }, finish_reason: 'error' }] })}\n\n`);
  if (how === 'flood') {
    const big = event({ content: 'x'.repeat(60_000) });
    const pump = () => { while (!res.destroyed && res.write(big)); if (!res.destroyed) res.once('drain', pump); };
    return pump();
  }
  const words = () => { res.write(event({ content: 'Hel' })); res.write(event({ content: 'lo' })); res.end('data: [DONE]\n\n'); };
  if (how !== 'thinking') return words();
  let beats = 0;
  const beat = setInterval(() => {
    res.write(event({ content: '', reasoning: 'hmm' }));
    if (++beats === 4) { clearInterval(beat); words(); }
  }, 400);
}

function fakeOpenRouter() {
  const seen = [];
  const byModel = new Map();
  let mode = 'ok';
  let blocked = [];
  let extra = [];
  let accountListDown = false;
  let dailyLeft = 50;
  let accountListCalls = 0;
  const catalog = () => [...CATALOG, ...extra];
  const server = http.createServer((req, res) => {
    if (req.url === '/api/v1/models') return res.end(JSON.stringify({ data: catalog() }));
    if (req.url === '/api/v1/models/user') {
      accountListCalls += 1;
      if (accountListDown) { res.statusCode = 500; return res.end('{}'); }
      return res.end(JSON.stringify({ data: catalog().filter((m) => !blocked.includes(m.id)) }));
    }
    if (req.url === '/api/v1/key') return res.end(JSON.stringify({ data: { free_model_daily_requests: { used: 50 - dailyLeft, limit: 50, remaining: dailyLeft } } }));
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      seen.push({ auth: req.headers.authorization, body });
      const how = byModel.get(body.model) || mode;
      if (how === '429') return fail(res, 429, 'Provider returned error', { limit_source: 'upstream_provider_shared_pool' });
      if (how === 'minute') return fail(res, 429, 'Rate limit exceeded', { limit_source: 'openrouter_free_tier_per_minute' }, limitHeaders(20, 20_000));
      if (how === 'day') return fail(res, 429, 'Rate limit exceeded', { limit_source: 'openrouter_free_tier_per_day' }, limitHeaders(50, 3 * HOUR));
      if (how === 'privacy') return fail(res, 404, '0 endpoints out of 1 requested are available matching your guardrail restrictions and data policy.', { ineligibility_reasons: [{ reason: 'zdr-violation-by-account', endpoint_count: 1 }] });
      if (/^\d+$/.test(how) && how !== '200') return fail(res, Number(how), `upstream said ${how}`);
      return reply(res, how, body.model);
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    seen,
    setMode: (m) => { mode = m; },
    setModel: (id, how) => { if (how) byModel.set(id, how); else byModel.delete(id); },
    block: (ids) => { blocked = ids; },
    addFree: (ids) => { extra = ids.map((id) => ({ id, name: id, context_length: 4000, pricing: { prompt: '0', completion: '0' }, architecture: { output_modalities: ['text'] } })); },
    setAccountListDown: (down) => { accountListDown = down; },
    setDailyLeft: (n) => { dailyLeft = n; },
    accountListCalls: () => accountListCalls,
    base: `http://127.0.0.1:${server.address().port}/api/v1`,
    close: () => { server.closeAllConnections?.(); server.close(); },
  })));
}

module.exports = { CATALOG, fakeOpenRouter };
