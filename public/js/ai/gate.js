/* Full-panel notices for the AI page: not set up, needs a session, or loading problems. */
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { auth } from '../core/auth.js';
import { toast } from '../core/ui.js';
import { openAuthDialog } from '../ui/account.js';

const card = (title, ...kids) => h('div', { class: 'ai-gate' }, h('div', { class: 'ai-gate-card' }, icon('sparkles'), h('h2', {}, title), ...kids));

export const loadingGate = () => card('Loading AI', h('p', { class: 'muted' }, 'Checking the server.'));

export const disabledGate = () => card('AI is not set up on this server',
  h('p', { class: 'muted' }, 'The server owner adds an OpenRouter key as OPENROUTER_API_KEY in the .env file and restarts. The key stays on the server and is never sent to your browser.'));

export const errorGate = (message, retry) => card('AI could not start', h('p', { class: 'muted' }, message), h('button', { class: 'btn btn-primary', type: 'button', onclick: retry }, 'Try again'));

/** Asks for a session (account or guest) so nobody can use the shared key anonymously. */
export function signInGate(onDone) {
  const guest = async ({ currentTarget: button }) => {
    button.disabled = true;
    try { await auth.guest(); onDone(); } catch (err) { toast('Could not start a guest session', { body: err.message, type: 'err' }); button.disabled = false; }
  };
  return card('Start a session to use AI',
    h('p', { class: 'muted' }, 'AI uses a shared server key, so a short session is required. Guest sessions need no email.'),
    h('div', { class: 'row', style: { gap: '0.5rem', justifyContent: 'center' } },
      h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => { if (await openAuthDialog({ reason: 'Sign in to use AI.' })) onDone(); } }, 'Sign in or create account'),
      auth.features.guests ? h('button', { class: 'btn', type: 'button', onclick: guest }, 'Continue as guest') : null));
}
