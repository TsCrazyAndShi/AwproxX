/* awprox://about - an honest explanation of what the proxy is, what it protects and what it does not. */
import { h } from '../core/dom.js';

const sec = (title, ...body) => h('section', { class: 'pb-about-sec' }, h('h2', {}, title), ...body);
const ul = (items) => h('ul', {}, items.map((t) => h('li', {}, t)));

export function aboutPage(pageShell) {
  return pageShell('About AWprox', 'What a web proxy is, how this one works, and what it can and cannot do.',
    sec('What a proxy does', h('p', {}, 'A web proxy loads a website on your behalf. Your browser talks to a proxy server, and that server talks to the website. The site sees the server\'s address instead of yours.')),
    sec('How AWprox works', ul([
      'A service worker in this browser rewrites the pages you open so every request goes through a transport (Epoxy, libcurl or Bare).',
      'The transport reaches a Wisp or Bare server that you choose. Open "Connection and servers" to add or test one.',
      'Scramjet and Ultraviolet rewrite pages in your browser; Rammerhead rewrites them on the AWprox server, so every page it shows goes through this server. You can switch between them in Settings.',
    ])),
    sec('A proxy does not guarantee anonymity', ul([
      'The server operator can see which sites you connect to, and when. Only use a server you trust.',
      'Websites can still recognise you by cookies, logins, your browser fingerprint and what you type.',
      'Your network or school can see that you connect to the proxy server, even if it cannot see the pages.',
      'Proxied sites run in the same browser origin as this app. Do not sign in to sensitive accounts through a proxy unless you accept that risk; hosting the proxy on its own domain reduces it.',
    ])),
    sec('Games through the proxy', ul([
      'Cloud Gaming opens now.gg Android games through this proxy, with the engine you pick in Settings > Games (Scramjet by default).',
      'The games run on now.gg\'s servers. now.gg can be busy, ask you to sign in or wait in a queue; if a game does not start, try again or open it on now.gg directly.',
    ])),
    sec('Limits', ul([
      'Some sites block proxies, use features that cannot be rewritten, or load slowly.',
      'Nothing here bypasses logins, paywalls or the rules of a site.',
      'If you are using a school or work network, follow its rules.',
    ])));
}
