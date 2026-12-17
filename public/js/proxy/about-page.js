/* awprox://about - an honest explanation of what the proxy is, what it protects and what it does not. */
import { h } from '../core/dom.js';

const sec = (title, ...body) => h('section', { class: 'pb-about-sec' }, h('h2', {}, title), ...body);
const ul = (items) => h('ul', {}, items.map((t) => h('li', {}, t)));

export function aboutPage(pageShell) {
  return pageShell('About AWprox', 'What a web proxy is, how this one works, and what it can and cannot do.',
    sec('What a proxy does', h('p', {}, 'A web proxy loads a website on your behalf. Your browser talks to a proxy server, and that server talks to the website. The site sees the server\'s address instead of yours.')),
    sec('How AWprox works', ul([
      'AWprox uses its own engine. A service worker in this browser sends every request a page makes to the AWprox server, which fetches it from the website.',
      'The engine does not rewrite page scripts, so pages start quickly, but sites that read their own address (many single-page apps) can show the wrong page.',
      'Signed-in accounts can also browse through Tor on this server. It is slower, and .onion sites open. Pick it in "Connection".',
    ])),
    sec('A proxy does not guarantee anonymity', ul([
      'The server operator can see which sites you connect to, and when. Only use a server you trust.',
      'Websites can still recognise you by cookies, logins, your browser fingerprint and what you type.',
      'Your network or school can see that you connect to the proxy server, even if it cannot see the pages.',
      'Proxied sites run in the same browser origin as this app. Do not sign in to sensitive accounts through a proxy unless you accept that risk; hosting the proxy on its own domain reduces it.',
    ])),
    sec('Games through the proxy', ul([
      'Cloud Gaming opens now.gg games through this proxy. Its web games play through it; its Android games do not stream through the AWprox engine yet, so open those on now.gg directly.',
      'The games run on now.gg\'s servers. now.gg can be busy, ask you to sign in or wait in a queue; if a game does not start, try again or open it on now.gg directly.',
    ])),
    sec('Limits', ul([
      'Some sites block proxies, use features that cannot be rewritten, or load slowly.',
      'Nothing here bypasses logins, paywalls or the rules of a site.',
      'If you are using a school or work network, follow its rules.',
    ])));
}
