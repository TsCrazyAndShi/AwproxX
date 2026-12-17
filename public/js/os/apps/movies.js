/* Movies: free, legal full-length films (public domain classics and open movies from the Internet Archive, each played
 * through AWprox's engine by scripts/build-movies.js before it was listed), and free movie sites, each opening in a
 * window of its own. A film streams through this AWprox server, like any page in the Browser. */
import { h, mount } from '../../core/dom.js';
import { icon } from '../../core/icons.js';
import { awxEncode } from '../../proxy/awx.js';
import { MOVIE_SITES, shippedIconUrl } from '../../proxy/shortcut-sites.js';
import { siteApp } from '../apps.js';
import { FILMS } from './films.js';

export function mount_(body, ctx) {
  const root = h('div', { class: 'movies' });
  body.append(root);
  const browse = (url) => ctx.os.desktop.launch('browser', { url });
  const still = (f) => `/img/movies/${f.id}.webp`;
  let video = null;
  const stop = () => { if (!video) return; video.pause(); video.removeAttribute('src'); video.load(); video = null; }; // ends the download too

  const card = (f) => h('button', { class: 'movie-card', type: 'button', onclick: () => watch(f) },
    h('img', { src: still(f), alt: '', loading: 'lazy', decoding: 'async' }),
    h('span', { class: 'movie-title' }, f.title),
    h('span', { class: 'movie-sub' }, `${f.year} · ${f.minutes} min · ${f.genre}`));
  const shelf = (title, list) => (list.length ? h('section', {}, h('h3', {}, title), h('div', { class: 'movie-grid' }, list.map(card))) : null);

  function home() {
    stop();
    mount(root,
      h('header', { class: 'movies-head' }, h('h2', {}, 'Movies'), h('p', { class: 'muted' }, 'Free, legal films from the Internet Archive. They stream through your AWprox server.')),
      shelf('Classic films', FILMS.filter((f) => f.kind === 'classic')),
      shelf('Open movies', FILMS.filter((f) => f.kind === 'open')),
      h('section', {},
        h('h3', {}, 'Free movie sites'),
        h('p', { class: 'hint' }, 'Free with ads, each in a window of its own. Whether a site works through the proxy is not guaranteed.'),
        h('div', { class: 'movie-sites' }, MOVIE_SITES.map((s) => h('button', { class: 'movie-site', type: 'button', onclick: () => ctx.os.desktop.launch(siteApp(s).id) },
          h('img', { src: shippedIconUrl(s.icon || s.id), alt: '' }),
          h('span', {}, h('b', {}, s.name), h('span', { class: 'muted' }, s.about)))))));
    root.scrollTop = 0;
  }

  function watch(f) {
    stop();
    const status = h('p', { class: 'movie-status', role: 'status' }, 'Loading the film...');
    video = h('video', { class: 'movie-video', controls: true, autoplay: true, preload: 'metadata', poster: still(f), src: awxEncode(f.url) });
    video.addEventListener('playing', () => { status.hidden = true; });
    video.addEventListener('error', () => { status.hidden = false; status.textContent = 'This film could not be loaded through the proxy. The Internet Archive may be busy: try again in a minute.'; });
    const link = (text, url) => h('button', { class: 'movie-link', type: 'button', onclick: () => browse(url) }, text);
    mount(root,
      h('div', { class: 'movie-bar' }, h('button', { class: 'btn', type: 'button', onclick: home }, icon('arrow-left'), 'All movies'), h('h2', {}, f.title)),
      video,
      status,
      h('p', {}, `${f.year} · ${f.minutes} min · ${f.genre}. ${f.about}`),
      h('p', { class: 'muted' }, f.credit === 'Public domain' ? 'Public domain in the US. ' : `By ${f.credit}. `, link('License', f.license), ' · ', link('On the Internet Archive', f.page)));
    root.scrollTop = 0;
  }

  home();
  return { destroy: stop };
}

export { mount_ as mount };
