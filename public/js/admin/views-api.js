/* API keys (Owner Panel): the owner's keys for bots and scripts (server/api-keys.js), and every staff command with an example to
 * copy and a button that runs it. */
import { h, timeAgo, copyText } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { toast } from '../core/ui.js';
import { PANELS } from './menu.js';
import { COMMANDS, LANGUAGES, example } from './api-commands.js';
import { preparePhoto } from './views-messages.js';

const VERB = { GET: 'info', POST: 'ok', PUT: 'warn', PATCH: 'warn', DELETE: 'err' };
const section = (title, ...body) => h('section', { class: 'adm-section stack-sm' }, h('h2', {}, title), ...body);
const field = (label, input) => h('label', { class: 'field' }, h('span', { class: 'label' }, label), input);
const show = (data) => (typeof data === 'string' ? data : JSON.stringify(data, null, 2));
const copyButton = (label, text) => h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => { await copyText(text()); toast('Copied', { type: 'ok', timeout: 1200 }); } }, icon('copy'), label);

export async function keysView(call) {
  const list = h('div', { class: 'card stack-sm' });
  const fresh = h('div', { role: 'status' }); // the key just made: it is never shown again
  // Hidden with CSS and not a password field: the browser would put the owner's saved password in one.
  const runKey = h('input', { class: 'input api-secret', autocomplete: 'off', spellcheck: 'false', placeholder: 'Leave empty to run as yourself' });

  async function paintKeys() {
    const { keys, max } = await call('/keys');
    list.replaceChildren(...(keys.length ? keys.map(row) : [h('p', { class: 'dim' }, `No keys yet. You can have up to ${max}.`)]));
  }
  const failed = (e) => toast('Could not change that', { body: e.message, type: 'err' });
  const row = (k) => {
    const off = h('button', { class: 'btn btn-sm btn-danger', type: 'button', 'aria-label': `Switch off ${k.name}`, onclick: async () => {
      off.disabled = true;
      try {
        await call(`/keys/${k.id}`, { method: 'DELETE' });
        off.replaceWith(h('span', { class: 'chip err' }, 'Switched off')); // the row stays: the next key must not move under a second click
        if (fresh.dataset.id === k.id) fresh.replaceChildren();
        toast(`${k.name} is switched off`, { type: 'ok', timeout: 1800 });
      } catch (e) { off.disabled = false; failed(e); }
    } }, 'Switch off');
    return h('div', { class: 'api-key' }, icon('key'),
      h('div', { class: 'grow' }, h('strong', { translate: 'no' }, k.name), ' ', h('span', { class: 'chip' }, PANELS[k.role].tag),
        h('div', { class: 'dim' }, `Made by ${k.by || 'the server key'}, ${timeAgo(k.createdAt)}. ${k.lastUsedAt ? `Last used ${timeAgo(k.lastUsedAt)}` : 'It was never used'}.`),
        k.works ? null : h('div', {}, `It does not work now: ${k.by || 'who made it'} is not an owner any more.`)), off);
  };

  const name = h('input', { class: 'input', maxlength: 40, required: true, placeholder: 'Discord bot', 'aria-label': 'Name of the new key' });
  const role = h('select', { class: 'input', 'aria-label': 'Rank of the new key' }, ['admin', 'coowner'].map((r) => h('option', { value: r }, PANELS[r].tag)));
  const make = async (e) => {
    e.preventDefault();
    try {
      const k = await call('/keys', { method: 'POST', body: { name: name.value, role: role.value } });
      name.value = '';
      const box = h('input', { class: 'input um-link', readonly: true, value: k.key, 'aria-label': 'The new key', onfocus: () => box.select() });
      fresh.dataset.id = k.id;
      fresh.replaceChildren(h('div', { class: 'notice ok' }, icon('key'), h('div', { class: 'grow stack-sm' },
        h('strong', {}, `The key for ${k.name}`), h('div', {}, 'Copy it now and keep it like a password: it is shown only this once.'), box,
        h('div', { class: 'row' }, copyButton('Copy key', () => k.key), h('button', { class: 'btn btn-sm api-try', type: 'button', onclick: () => { runKey.value = k.key; runKey.focus(); } }, icon('play'), 'Try it below')))));
      await paintKeys();
    } catch (err) { failed(err); }
  };

  const examples = []; // repaints the example of each opened command
  const language = h('select', { class: 'input', 'aria-label': 'Examples in', onchange: () => examples.forEach((paint) => paint()) }, Object.entries(LANGUAGES).map(([v, l]) => h('option', { value: v }, l)));

  /** The inside of a command: its address and what it sends, both to edit, the example they make, and Run. */
  function runner([method, path, , , sample]) {
    const paint = () => { try { code.textContent = example(language.value, { base: location.origin, method, path: at.value, body: file ? sample : json() }); } catch { code.textContent = 'What it sends is not valid JSON yet.'; } };
    const at = h('input', { class: 'input mono', value: path, spellcheck: 'false', autocomplete: 'off', oninput: paint });
    const file = typeof sample === 'string' ? h('input', { class: 'input', type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif' }) : null;
    const body = sample && !file ? h('textarea', { class: 'textarea mono', rows: show(sample).split('\n').length, spellcheck: 'false', oninput: paint, value: show(sample) }) : null;
    const json = () => (body?.value.trim() ? JSON.parse(body.value) : undefined);
    const code = h('pre', { class: 'api-code api-example' });
    const answer = h('pre', { class: 'api-code api-answer', role: 'status' });
    const button = h('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, icon('play'), 'Run');
    const run = async (e) => {
      e.preventDefault();
      const key = runKey.value.trim();
      button.disabled = true;
      try {
        if (at.value.includes(':id')) throw new Error('Put a real id in place of :id first. The command that lists these things shows their ids.');
        const photo = file?.files[0];
        answer.textContent = `OK\n${show(await call(at.value, { method, body: file ? photo && await preparePhoto(photo) : json(), timeout: 45000, ...(key && { headers: { 'x-admin-key': key }, credentials: 'omit' }) }))}`;
        if (path.startsWith('/keys')) await paintKeys().catch(() => {}); // the answer may hold a new key, shown only here
      } catch (err) {
        answer.textContent = err instanceof SyntaxError ? `That is not valid JSON. ${err.message}` : err.status ? `${err.status}\n${show(err.data ?? err.message)}` : err.message;
      }
      button.disabled = false;
    };
    examples.push(paint);
    paint();
    return h('form', { class: 'stack-sm', onsubmit: run }, field('Address', at), body && field('Sends', body), file && field('Photo', file), h('div', { class: 'row' }, button, copyButton('Copy example', () => code.textContent)), answer, code);
  }
  const command = (c) => {
    const [method, path, rank, about] = c;
    const at = path.split('?')[0];
    const box = h('details', { class: 'api-cmd', 'data-command': `${method} ${at}`, ontoggle: () => { if (box.childElementCount === 1) box.append(runner(c)); } },
      h('summary', {}, icon('chevron-right'), h('span', { class: `chip ${VERB[method]}` }, method), h('code', {}, at), h('span', { class: 'grow dim' }, about), h('span', { class: 'chip' }, PANELS[rank].tag)));
    return box;
  };

  await paintKeys();
  return h('div', {},
    section('Keys', h('p', { class: 'dim' }, 'With a key, a bot or script can run staff commands without signing in. It can do what its rank can do, and the audit log shows its name. Switching a key off stops it at once and for good.'), list),
    section('New key', h('form', { class: 'adm-tag api-new', onsubmit: make }, name, role, h('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, 'Make key')), fresh),
    section('Commands',
      h('p', { class: 'dim' }, 'Send the key as the header ', h('code', {}, 'x-admin-key'), ' to ', h('code', {}, `${location.origin}/api/admin/...`), '. Answers are JSON, and ', h('code', {}, 'message'), ' says why something was refused. Keys cannot run the commands marked Owner: those take your own sign-in or the ', h('code', {}, 'ADMIN_API_KEY'), " from the server's .env file."),
      h('div', { class: 'notice warn' }, icon('alert'), h('div', {}, 'Run does it for real, on this server and for everyone on it.')),
      h('div', { class: 'api-tools' }, field('Run with this key', runKey), field('Examples in', language)),
      COMMANDS.map(([title, commands]) => [h('h3', {}, title), commands.map(command)])));
}
