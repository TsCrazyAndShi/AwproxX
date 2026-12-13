'use strict';
/** Picks the free text models out of OpenRouter's catalog and keeps them cached. */
const { HttpError } = require('./util/validate');

function freeModels(list) {
  const out = [];
  for (const m of Array.isArray(list) ? list : []) {
    const p = m?.pricing || {};
    const free = ['prompt', 'completion'].every((k) => p[k] !== undefined && p[k] !== null && Number(p[k]) === 0);
    const outputs = m?.architecture?.output_modalities || ['text'];
    if (!m?.id || !free || !outputs.includes('text') || outputs.some((o) => o !== 'text')) continue; // chat models only: no music or image generators
    out.push({
      id: String(m.id),
      name: String(m.name || m.id).replace(/\s*\(free\)\s*$/i, ''),
      context: Number(m.context_length) || 0,
      vision: (m.architecture?.input_modalities || []).includes('image'),
      description: String(m.description || '').replace(/\s+/g, ' ').slice(0, 220),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

async function fetchFree(url, headers = {}) {
  const res = await fetch(url, { headers: { accept: 'application/json', ...headers }, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return freeModels((await res.json()).data);
}

function createModelCache({ config, log }) {
  const cfg = config.ai;
  let cache = { at: 0, models: [] };
  const models = async () => {
    if (cache.models.length && Date.now() - cache.at < cfg.modelCacheMinutes * 60_000) return cache.models;
    try {
      // The account list leaves out models this key cannot use, such as those its OpenRouter privacy settings block.
      const usable = await fetchFree(`${cfg.baseUrl}/models/user`, { authorization: `Bearer ${cfg.apiKey}` }).catch(() => []);
      const list = usable.length ? usable : await fetchFree(`${cfg.baseUrl}/models`);
      if (list.length) cache = { at: Date.now(), models: list };
    } catch (err) {
      log.warn?.({ err: err.message }, 'could not refresh the OpenRouter model list');
    }
    if (!cache.models.length) throw new HttpError(424, 'ai_unavailable', 'The AI model list could not be loaded. Try again shortly.');
    return cache.models;
  };
  models.refresh = () => { cache.at = 0; };
  return models;
}

module.exports = { freeModels, createModelCache };
