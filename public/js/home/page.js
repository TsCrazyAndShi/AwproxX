/* The home page itself: hero, explainer sections, setup, limits, FAQ and a final set of mode buttons. */
import { h } from '../core/dom.js';
import { icon } from '../core/icons.js';
import * as C from './content.js';
import { proxyDiagram, stackDiagram } from './diagrams.js';
import { MODES, modeLink, card, section, buttons, brand, nav } from './parts.js';
import { staffMessageCard } from '../ui/staff-messages.js';

export function page() {
  const modeCards = h('div', { class: 'hm-grid hm-grid-3' }, MODES.map(([label, href, ic, text]) => h('a', { class: 'card hm-mode', ...modeLink(href) }, h('span', { class: 'hm-mode-ic' }, icon(ic)), h('strong', {}, label), h('span', { class: 'muted' }, text), h('span', { class: 'hm-go' }, 'Open ', icon('arrow-right')))));
  const table = h('div', { class: 'hm-table-wrap' }, h('table', { class: 'table hm-table' }, h('thead', {}, h('tr', {}, C.COMPARE.head.map((x) => h('th', {}, x)))), h('tbody', {}, C.COMPARE.rows.map(([a, ...rest]) => h('tr', {}, h('th', { scope: 'row' }, a), rest.map((x) => h('td', {}, x)))))));
  const req = h('div', { class: 'notice hm-req' }, icon('info'), h('div', {}, h('strong', {}, 'Service requirements. '), 'Node.js 22.23.5 or newer; HTTPS or localhost; hosting that supports WebSockets; a reachable Wisp or Bare server. Messenger needs an account on this server. Some now.gg games ask you to sign in to now.gg. Calls across strict networks need a TURN relay.'));
  return h('div', { class: 'hm' }, nav(),
    h('main', { id: 'main' },
      h('section', { class: 'hm-hero' }, h('div', { class: 'hm-wrap' },
        h('p', { class: 'hm-eyebrow' }, 'A web OS with a proxy browser'),
        h('h1', {}, 'Learn how a web proxy works, then use it with your eyes open.'),
        h('p', { class: 'hm-lead' }, 'AWprox X is a self-hosted web OS: a proxy browser, a desktop, game sites and chat. This page explains what a proxy is, what it can and cannot do, and how to get started.'),
        buttons('hm-hero-btns'), h('p', { class: 'hm-note' }, 'A proxy does not guarantee anonymity and cannot bypass every restriction.'), staffMessageCard({ variant: 'inline' }).el)),
      section('what', 'What is a proxy?', 'A middleman for web pages.', proxyDiagram(), h('div', { class: 'hm-grid hm-grid-3' }, C.CARDS_WHAT.map(card))),
      section('how', 'How AWprox works', 'Four moving parts, all visible in the browser diagnostics.', stackDiagram(), h('div', { class: 'hm-grid hm-grid-2' }, C.CARDS_HOW.map(card))),
      section('modes', 'Browser proxying and cloud gaming', 'They are different things, and AWprox keeps them apart.', table, h('h3', { class: 'hm-h3' }, 'Four ways in'), modeCards),
      section('privacy', 'Privacy and safety', 'Who can see what, and sensible habits.', h('div', { class: 'hm-grid hm-grid-2' }, C.WHO_SEES.map(card)), h('h3', { class: 'hm-h3' }, 'Good habits'), h('ul', { class: 'hm-list' }, C.SAFETY.map((t) => h('li', {}, icon('check'), t)))),
      section('setup', 'Setup in six steps', 'From nothing to a working connection.', h('ol', { class: 'hm-steps' }, C.SETUP.map(([t, p]) => h('li', {}, h('strong', {}, t), h('span', { class: 'muted' }, p)))), req),
      section('limits', 'Limitations', 'Honest expectations.', h('ul', { class: 'hm-list warn' }, C.LIMITS.map((t) => h('li', {}, icon('alert'), t)))),
      section('faq', 'Questions', null, h('div', { class: 'hm-faq' }, C.FAQ.map(([q, a]) => h('details', {}, h('summary', {}, q), h('p', { class: 'muted' }, a))))),
      h('section', { class: 'hm-sec hm-final' }, h('div', { class: 'hm-wrap' }, h('h2', {}, 'Ready?'), buttons()))),
    h('footer', { class: 'hm-foot' }, h('div', { class: 'hm-wrap' }, brand(22), h('nav', { 'aria-label': 'Modes' }, h('a', { href: '/awprox' }, 'AWprox'), h('a', { href: '/', 'data-app': 'os' }, 'AWprox OS'), h('a', { href: '/cloud' }, 'Cloud Gaming'), h('a', { href: '/ai' }, 'AI'), h('a', { href: '/updates' }, 'Updates'), h('a', { href: '/home' }, 'Home')))));
}
