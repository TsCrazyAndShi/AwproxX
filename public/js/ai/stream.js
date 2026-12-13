/* Talks to /api/ai/*: the model list and a streamed chat reply (server-sent events relayed by the AWprox server). */
import { get } from '../core/api.js';

export const fetchStatus = () => get('/api/ai/status');
export const fetchModels = () => get('/api/ai/models').then((r) => r.models);

/** Streams one reply. Calls onText(fullTextSoFar), and onSwitch(modelName) if another model had to answer. Resolves with the final text; rejects with a readable Error. */
export async function streamChat({ model, messages, system, temperature, signal, onText, onSwitch }) {
  let res;
  try {
    res = await fetch('/api/ai/chat', { method: 'POST', credentials: 'same-origin', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, messages, system, temperature }) });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new Error('Could not reach the AWprox server.');
  }
  if (!res.ok) {
    let msg = res.status >= 502 && res.status <= 504 ? `The site could not reach the AWprox app (${res.status}). Try again in a moment.` : `The request failed (${res.status}).`;
    try { msg = (await res.json()).message || msg; } catch { /* not json */ }
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let text = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let cut;
    while ((cut = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, cut);
      buf = buf.slice(cut + 2);
      for (const line of block.split('\n')) {
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        let json;
        try { json = JSON.parse(data); } catch { continue; }
        if (json.error) throw new Error(json.error.message || 'The model stopped with an error.');
        if (json.awx?.answeredBy) { onSwitch?.(json.awx.answeredBy); continue; }
        const piece = json.choices?.[0]?.delta?.content;
        if (typeof piece === 'string' && piece) { text += piece; onText?.(text); }
      }
    }
  }
  return text;
}
