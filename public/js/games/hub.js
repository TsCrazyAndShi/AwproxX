/* Cloud Gaming hub: now.gg games (Android games that stream from now.gg's servers, and now.gg's web games). Play opens
 * the game on a screen inside the hub, through the AWprox proxy, with a fullscreen button. Routes: #/home #/all
 * #/genre/<g> #/search/<q> #/installed #/favorites #/recent #/mine #/game/<id> (details) and #/play/<id> (the game screen). */
import { h, mount, debounce, timeAgo } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { logoEl } from '../core/brand.js';
import { prefs } from '../core/prefs.js';
import { toast, modal } from '../core/ui.js';
import { accountChip } from '../ui/account.js';
import { runtime } from '../proxy/runtime.js';
import { catalog, MY_GENRE } from './catalog.js';
import { lib } from './library.js';
import { gameArt, gameCover } from './art.js';
import { GameScreen, prepareProxy, openInBrowser, gameEngine } from './player.js';

const PAGE = 60;
const ROW = 24; // cards in a home row; See all shows the rest
const kind = (g) => (g.web ? 'Web game' : 'Android');
const NAV = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'all', label: 'All games', icon: 'grid' },
  { id: 'installed', label: 'Installed', icon: 'download' },
  { id: 'favorites', label: 'Favorites', icon: 'heart' },
  { id: 'recent', label: 'Recently played', icon: 'clock' },
  { id: 'mine', label: 'Add a game', icon: 'plus' },
];
const VIEWS = new Set([...NAV.map((n) => n.id), 'genre', 'search', 'game', 'play']);
const warm = () => { if (prefs.get('performance.preload')) prepareProxy().catch(() => { /* shown when the game starts */ }); };
const idle = (fn) => ('requestIdleCallback' in window ? requestIdleCallback(fn, { timeout: 3000 }) : setTimeout(fn, 1500));
const stars = (g) => (g.rating ? `★ ${g.rating.toFixed(1)}` : '');

export class GameHub {
  constructor(root) {
    this.root = root;
    this.view = 'home';
    this.arg = '';
    this.sort = 'popular';
    this.pages = {};
    this.detail = null;
    this.screen = null;
    this.build();
  }

  async init() {
    lib.on('change', () => { this.renderSide(); if (['installed', 'favorites', 'recent', 'home'].includes(this.view)) this.render(); this.paintDetail(); });
    catalog.on('change', () => { this.renderSide(); if (this.view !== 'play') this.render(); });
    window.addEventListener('hashchange', () => this.route(true));
    for (const id of ['proxy.blockAds', 'proxy.assetCache']) prefs.on(`change:${id}`, () => runtime.syncAssetCache());
    document.addEventListener('keydown', (e) => {
      if (e.key === '/' && !this.screen && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) { e.preventDefault(); this.search.focus(); }
      if (e.key === 'Escape' && this.screen && !this.screen.fullscreen && !document.querySelector('.modal-backdrop')) this.leaveScreen();
    });
    // The proxy engine downloads in the background, so Play starts quickly (Settings > Performance > Preload).
    if (prefs.get('performance.preload')) idle(() => runtime.warm(gameEngine()));
    this.route(false);
  }

  // ================================================================= shell
  build() {
    this.nav = h('nav', { class: 'hub-nav', 'aria-label': 'Game sections' });
    this.genres = h('div', { class: 'hub-genres' });
    this.side = h('aside', { class: 'hub-side' },
      h('a', { class: 'hub-brand', href: '#/home', 'aria-label': 'Cloud Gaming home' }, logoEl(30), h('span', {}, 'AWprox ', h('b', {}, 'X'))),
      this.nav, h('div', { class: 'hub-side-label' }, 'Genres'), this.genres,
      h('div', { class: 'hub-links' }, h('a', { href: '/home' }, icon('home'), 'AWprox home'), h('a', { href: '/awprox' }, icon('globe'), 'AWprox browser'), h('a', { href: '/ai' }, icon('sparkles'), 'AI'), h('a', { href: '/', 'data-app': 'os' }, icon('monitor'), 'AWprox OS')));
    this.search = h('input', { class: 'hub-search-input', type: 'search', placeholder: 'Search games and genres   ( / )', 'aria-label': 'Search games', autocomplete: 'off' });
    this.search.addEventListener('input', debounce(() => this.onSearch(), 140));
    this.sortSelect = h('select', { class: 'select hub-sort', 'aria-label': 'Sort', onchange: (e) => { this.sort = e.target.value; this.render(); } }, [['popular', 'Popular'], ['name', 'Name'], ['rating', 'Rating']].map(([v, l]) => h('option', { value: v }, l)));
    this.top = h('header', { class: 'hub-top' },
      h('button', { class: 'btn btn-icon btn-ghost hub-menu', type: 'button', 'aria-label': 'Menu', onclick: () => this.root.classList.toggle('side-open') }, icon('menu')),
      h('div', { class: 'hub-search' }, icon('search'), this.search), this.sortSelect,
      h('button', { class: 'btn btn-icon btn-ghost', type: 'button', 'data-tip': 'Settings', 'aria-label': 'Settings', onclick: () => this.openSettings() }, icon('settings')),
      accountChip());
    this.content = h('main', { class: 'hub-content', id: 'hub-content', tabindex: -1 });
    this.root.append(this.side, h('div', { class: 'hub-main' }, this.top, this.content));
    this.root.addEventListener('click', (e) => { if (this.root.classList.contains('side-open') && !this.side.contains(e.target) && !e.target.closest('.hub-menu')) this.root.classList.remove('side-open'); });
  }

  renderSide() {
    const counts = { installed: lib.apps.length, favorites: lib.favorites.size, mine: catalog.custom.length };
    mount(this.nav, NAV.map((n) => h('a', { class: `hub-nav-item ${this.view === n.id ? 'active' : ''}`, href: `#/${n.id}`, 'aria-current': this.view === n.id ? 'page' : null }, icon(n.icon), h('span', {}, n.label), counts[n.id] ? h('span', { class: 'hub-badge' }, String(counts[n.id])) : null)));
    mount(this.genres, catalog.genreList().map((g) => h('a', { class: `hub-genre ${this.view === 'genre' && this.arg === g.name ? 'active' : ''}`, href: `#/genre/${encodeURIComponent(g.name)}` }, g.name, h('span', { class: 'dim' }, String(g.count)))));
  }

  // ================================================================= routing
  route(fromHub) {
    const [v, a = ''] = location.hash.replace(/^#\/?/, '').split('/').map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
    const view = VIEWS.has(v) ? v : 'home';
    if (view === 'play') {
      const g = catalog.get(a);
      if (g) { this.closeDetail(false); this.openScreen(g, fromHub); return; }
    }
    this.closeScreen();
    if (view === 'game') {
      const g = catalog.get(a);
      if (!this.rendered) { this.view = 'home'; this.render(); }
      if (g) { this.openDetail(g); return; }
    }
    this.closeDetail(false);
    this.view = view === 'play' || view === 'game' ? 'home' : view;
    this.arg = a;
    if (this.view === 'search') this.search.value = this.arg;
    this.root.classList.remove('side-open');
    this.render();
    this.content.scrollTo?.({ top: 0 });
  }

  onSearch() {
    const q = this.search.value.trim();
    if (q) { if (this.view !== 'search') this.prevHash = location.hash; history.replaceState(null, '', `#/search/${encodeURIComponent(q)}`); this.view = 'search'; this.arg = q; this.render(); }
    else { location.hash = this.prevHash && !this.prevHash.includes('search') ? this.prevHash : '#/home'; }
  }

  // ================================================================= views
  render() {
    this.rendered = true;
    this.renderSide();
    this.sortSelect.value = this.sort;
    this.sortSelect.hidden = !['all', 'genre', 'search'].includes(this.view);
    let body;
    switch (this.view) {
      case 'all': body = this.gridView('All games', catalog.query({ sort: this.sort }), 'all'); break;
      case 'genre': body = this.gridView(this.arg, catalog.query({ genre: this.arg, sort: this.sort }), `genre:${this.arg}`); break;
      case 'search': body = this.gridView(`Results for "${this.arg}"`, catalog.query({ search: this.arg }), `search:${this.arg}`, 'Nothing matches that search. You can add any now.gg game by its link under Add a game.'); break;
      case 'installed': body = this.installedView(); break;
      case 'favorites': body = this.favoritesView(); break;
      case 'recent': body = this.recentView(); break;
      case 'mine': body = this.mineView(); break;
      default: body = this.homeView();
    }
    mount(this.content, body, this.footer());
  }

  footer() {
    return h('footer', { class: 'hub-footer' },
      h('p', {}, 'These games come from now.gg and open here through the AWprox proxy. Android games run on now.gg’s servers and stream to you; web games are now.gg’s browser games. Whether a game starts depends on now.gg (sign-in, queues, busy servers, regions) and on the proxy, so it cannot be promised. Game names, icons and covers belong to their publishers. AWprox X is not affiliated with now.gg or any publisher.'),
      h('p', { class: 'dim' }, `${catalog.base.length} games from now.gg’s public game lists, ${new Date(catalog.builtAt).toLocaleDateString()}.`));
  }

  homeView() {
    const featured = [...catalog.tagged('featured'), ...catalog.tagged('trending')];
    const recent = lib.recent.map((r) => catalog.get(r.id)).filter(Boolean);
    const favs = [...lib.favorites].map((id) => catalog.get(id)).filter(Boolean);
    const rows = [
      recent.length ? this.row('Continue playing', recent.slice(0, 20), '', '#/recent') : null,
      this.row('Trending on now.gg', catalog.tagged('trending')),
      this.row('Featured', catalog.tagged('featured')),
      favs.length ? this.row('Your favorites', favs, '', '#/favorites') : null,
      ...catalog.genreList().filter((g) => g.count >= 3 && g.name !== MY_GENRE).slice(0, 10).map((g) => this.row(g.name, catalog.query({ genre: g.name }), `${g.count} games`, `#/genre/${encodeURIComponent(g.name)}`)),
    ];
    return h('div', { class: 'stack-lg' }, featured.length ? this.hero(featured) : null, rows);
  }

  hero(list) {
    let i = 0;
    const el = h('section', { class: 'hero', 'aria-label': 'Featured games' });
    const paint = () => {
      const g = list[i];
      el.style.setProperty('--art', g.cover || g.icon ? `url("${g.cover || g.icon}")` : 'none');
      el.style.setProperty('--h', g.hue);
      mount(el, h('div', { class: `hero-art ${g.cover ? 'tall' : ''}` }, g.cover ? gameCover(g, { eager: true }) : gameArt(g, { size: 176, eager: true })),
        h('div', { class: 'hero-body' },
          h('div', { class: 'row', style: { gap: '0.4rem', flexWrap: 'wrap' } }, h('span', { class: 'chip accent' }, g.tag === 'trending' ? 'Trending on now.gg' : 'Featured on now.gg'), h('span', { class: 'chip' }, icon('gamepad'), kind(g)), g.rating ? h('span', { class: 'chip' }, stars(g)) : null),
          h('h1', {}, g.name), h('p', { class: 'muted' }, [g.dev, g.genre].filter(Boolean).join(' · ')),
          h('div', { class: 'row' }, h('a', { class: 'btn btn-primary btn-lg', href: `#/play/${g.id}`, onpointerenter: warm, onfocus: warm }, icon('play'), 'Play'), h('a', { class: 'btn btn-lg', href: `#/game/${g.id}` }, 'Details'))),
        h('div', { class: 'hero-dots' }, list.map((x, k) => h('button', { type: 'button', class: k === i ? 'on' : '', 'aria-label': `Show ${x.name}`, onclick: () => { i = k; paint(); } }))));
    };
    paint();
    const timer = setInterval(() => { if (!el.isConnected) { clearInterval(timer); return; } if (!document.hidden && !this.screen && !el.matches(':hover, :focus-within')) { i = (i + 1) % list.length; paint(); } }, 8000);
    return el;
  }

  row(title, games, subtitle = '', more = '') {
    if (!games.length) return null;
    const track = h('div', { class: 'row-track' }, games.slice(0, ROW).map((g) => this.card(g)));
    const scroll = (dir) => track.scrollBy({ left: dir * track.clientWidth * 0.85, behavior: 'smooth' });
    return h('section', { class: 'game-row' },
      h('div', { class: 'row-head' }, h('div', {}, h('h2', {}, title), subtitle ? h('div', { class: 'dim' }, subtitle) : null),
        h('div', { class: 'row' }, more ? h('a', { class: 'btn btn-ghost btn-sm', href: more }, 'See all') : null, h('button', { class: 'btn btn-icon btn-sm', type: 'button', 'aria-label': 'Scroll left', onclick: () => scroll(-1) }, icon('chevron-left')), h('button', { class: 'btn btn-icon btn-sm', type: 'button', 'aria-label': 'Scroll right', onclick: () => scroll(1) }, icon('chevron-right')))),
      track);
  }

  card(g, eager = false) {
    const fav = lib.isFavorite(g.id);
    return h('a', { class: 'gcard', href: `#/game/${g.id}`, 'aria-label': g.name },
      h('div', { class: 'gcard-art' }, gameCover(g, { eager }), g.web ? h('span', { class: 'gcard-kind' }, 'Web') : null,
        h('span', { class: 'gcard-play', role: 'button', tabindex: -1, 'aria-label': `Play ${g.name}`, onpointerenter: warm, onclick: (e) => { e.preventDefault(); e.stopPropagation(); location.hash = `#/play/${g.id}`; } }, icon('play'))),
      h('button', { class: `gcard-fav ${fav ? 'on' : ''}`, type: 'button', 'aria-label': fav ? 'Remove from favorites' : 'Add to favorites', 'aria-pressed': String(fav), onclick: (e) => { e.preventDefault(); e.stopPropagation(); lib.toggleFavorite(g.id); } }, icon('heart', { filled: fav })),
      h('div', { class: 'gcard-meta' }, h('div', { class: 'gcard-title truncate' }, g.name), h('div', { class: 'gcard-sub truncate' }, [g.genre, stars(g)].filter(Boolean).join(' · '))));
  }

  gridView(title, games, key, emptyText = 'No games here yet.') {
    const shown = this.pages[key] || PAGE;
    return h('section', { class: 'stack' },
      h('div', { class: 'row-head' }, h('div', {}, h('h1', { class: 'view-title' }, title), h('div', { class: 'dim' }, `${games.length} game${games.length === 1 ? '' : 's'}`))),
      games.length ? h('div', { class: 'grid-cards' }, games.slice(0, shown).map((g, k) => this.card(g, k < 12))) : h('div', { class: 'pb-empty' }, icon('search'), h('p', {}, emptyText)),
      games.length > shown ? h('div', { class: 'row', style: { justifyContent: 'center' } }, h('button', { class: 'btn', type: 'button', onclick: () => { this.pages[key] = shown + PAGE; this.render(); } }, `Show ${Math.min(PAGE, games.length - shown)} more`)) : null);
  }

  installedView() {
    const games = lib.apps.map((a) => catalog.get(a.id)).filter(Boolean);
    if (!games.length) return this.empty('download', 'No games installed', 'Install a game from its page to put it in Start and on the AWprox OS desktop.', h('a', { class: 'btn btn-primary', href: '#/all' }, 'Browse games'));
    return this.gridView('Installed', games, 'installed');
  }

  favoritesView() {
    const games = [...lib.favorites].map((id) => catalog.get(id)).filter(Boolean);
    if (!games.length) return this.empty('heart', 'No favorites yet', 'Press the heart on any game to keep it here.', h('a', { class: 'btn btn-primary', href: '#/all' }, 'Browse games'));
    return this.gridView('Favorites', games, 'favorites');
  }

  recentView() {
    const items = lib.recent.map((r) => ({ ...r, game: catalog.get(r.id) })).filter((r) => r.game);
    if (!items.length) return this.empty('clock', 'Nothing played yet', 'Games you start here show up in this list.', h('a', { class: 'btn btn-primary', href: '#/home' }, 'Find a game'));
    return h('section', { class: 'stack' }, h('div', { class: 'row-head' }, h('h1', { class: 'view-title' }, 'Recently played'), h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => lib.clearRecent() }, 'Clear')),
      h('div', { class: 'grid-cards' }, items.map((r) => h('div', { class: 'recent-item' }, this.card(r.game), h('div', { class: 'dim recent-when' }, `Played ${timeAgo(r.at)}`)))));
  }

  mineView() {
    const link = h('input', { class: 'input', type: 'text', placeholder: 'https://now.gg/apps/.../1234/game-name.html', 'aria-label': 'now.gg game link', inputmode: 'url', autocapitalize: 'off', spellcheck: false });
    const name = h('input', { class: 'input', placeholder: 'Name (optional)', 'aria-label': 'Game name', maxlength: 60 });
    const add = (e) => {
      e.preventDefault();
      try { const g = catalog.addCustom(link.value, name.value); toast(`${g.name} added`, { type: 'ok', timeout: 1800 }); } catch (err) { toast('Could not add that game', { body: err.message, type: 'err' }); }
    };
    const mine = catalog.custom;
    return h('section', { class: 'stack-lg' },
      h('div', {}, h('h1', { class: 'view-title' }, 'Add a game'), h('p', { class: 'muted' }, 'now.gg has many more Android games than this list. Open a game on now.gg, copy its address and paste it here. It plays on the same screen and follows your account.')),
      h('form', { class: 'card stack-sm mine-form', onsubmit: add }, h('div', { class: 'row-wrap' }, link, name, h('button', { class: 'btn btn-primary', type: 'submit' }, icon('plus'), 'Add game'))),
      mine.length ? h('div', { class: 'grid-cards' }, mine.map((g) => h('div', { class: 'recent-item' }, this.card(g), h('button', { class: 'btn btn-sm btn-ghost', type: 'button', 'aria-label': `Remove ${g.name}`, onclick: () => catalog.removeCustom(g.id) }, icon('trash'), 'Remove')))) : h('p', { class: 'dim' }, 'Games you add appear here and under the genre "Added by you".'));
  }

  empty(ic, title, text, action) {
    return h('div', { class: 'pb-empty hub-empty' }, icon(ic), h('h2', {}, title), h('p', { class: 'muted' }, text), action);
  }

  // ================================================================= game details
  openDetail(g) {
    this.closeDetail(false);
    const body = h('div', { class: 'gd' });
    const el = h('div', { class: 'gd-backdrop', role: 'dialog', 'aria-modal': 'true', 'aria-label': g.name, onclick: (e) => { if (e.target === el) this.closeDetail(true); } },
      h('div', { class: 'gd-panel' }, h('button', { class: 'btn btn-icon btn-ghost gd-close', type: 'button', 'aria-label': 'Close', onclick: () => this.closeDetail(true) }, icon('x')), body));
    this.detail = { el, game: g, body };
    document.body.append(el);
    this.onDetailKey = (e) => { if (e.key === 'Escape' && !document.querySelector('.modal-backdrop')) this.closeDetail(true); };
    document.addEventListener('keydown', this.onDetailKey);
    this.paintDetail();
    warm(); // someone looking at a game is likely to press Play: connect the proxy now
  }

  paintDetail() {
    if (!this.detail) return;
    const { game: g, body } = this.detail;
    const fav = lib.isFavorite(g.id);
    const app = lib.hasApp(g.id);
    body.style.setProperty('--h', g.hue);
    if (g.icon) body.style.setProperty('--art', `url("${g.icon}")`);
    mount(body,
      h('div', { class: 'gd-top' }, h('div', { class: 'gd-cover' }, gameCover(g, { eager: true })),
        h('div', { class: 'gd-info' }, h('h1', {}, g.name),
          h('div', { class: 'row', style: { gap: '0.4rem', flexWrap: 'wrap' } }, h('span', { class: 'chip' }, icon('gamepad'), kind(g)), h('a', { class: 'chip', href: `#/genre/${encodeURIComponent(g.genre)}` }, g.genre), g.rating ? h('span', { class: 'chip' }, `${stars(g)} on now.gg`) : null),
          g.dev ? h('div', { class: 'muted' }, `By ${g.dev}`) : null)),
      h('div', { class: 'gd-actions' },
        h('a', { class: 'btn btn-primary btn-lg', href: `#/play/${g.id}` }, icon('play'), 'Play'),
        h('button', { class: `btn btn-lg ${fav ? 'faved' : ''}`, type: 'button', 'aria-pressed': String(fav), onclick: () => lib.toggleFavorite(g.id) }, icon('heart', { filled: fav }), fav ? 'Favorited' : 'Favorite'),
        h('button', { class: 'btn btn-lg', type: 'button', title: app ? 'Takes the game out of Start and off the desktop' : 'Puts the game in Start and on the AWprox OS desktop, where it opens straight into play', onclick: () => { const on = lib.toggleApp(g); toast(`${g.name} ${on ? 'installed' : 'uninstalled'}`, { type: 'ok', timeout: 2200, body: on ? 'Find it in Start and on the desktop.' : '' }); } }, icon(app ? 'trash' : 'download'), app ? 'Uninstall' : 'Install'),
        h('button', { class: 'btn btn-lg', type: 'button', onclick: () => openInBrowser(g) }, icon('external'), 'Open in a browser tab'),
        g.custom ? h('button', { class: 'btn btn-lg btn-ghost', type: 'button', onclick: () => { catalog.removeCustom(g.id); this.closeDetail(true); } }, icon('trash'), 'Remove') : null),
      h('p', { class: 'gd-help dim' }, 'Play opens the game on a screen here, through the AWprox proxy, with a fullscreen button. The game itself runs on now.gg’s servers. ', h('a', { href: g.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open on now.gg directly'), ' skips the proxy.'));
  }

  closeDetail(updateHash) {
    if (!this.detail) return;
    this.detail.el.remove();
    this.detail = null;
    document.removeEventListener('keydown', this.onDetailKey);
    if (updateHash) history.pushState(null, '', `#/${this.view === 'genre' || this.view === 'search' ? `${this.view}/${encodeURIComponent(this.arg)}` : this.view}`);
  }

  // ================================================================= game screen
  openScreen(g, fromHub) {
    if (this.screen?.game.id === g.id) return;
    this.closeScreen();
    this.cameFromHub = fromHub;
    this.screen = new GameScreen({ game: g, onClose: () => this.leaveScreen() });
    this.root.append(this.screen.el);
    this.root.classList.add('playing');
    this.screen.start();
    lib.played(g.id, 'nowgg');
  }

  /** The screen's Back or Close button: return to where the visitor was. */
  leaveScreen() {
    if (this.cameFromHub && history.length > 1) history.back();
    else location.hash = '#/home';
  }

  closeScreen() {
    if (!this.screen) return;
    this.screen.destroy();
    this.screen = null;
    this.root.classList.remove('playing');
  }

  async openSettings() {
    const { createSettingsPanel } = await import('../ui/settings-panel.js');
    const panel = createSettingsPanel({ categories: ['games', 'proxy', 'account', 'appearance', 'performance'], initial: 'games' });
    modal(h('div', { class: 'hub-settings' }, panel.el), { title: 'Settings', width: 'min(60rem, 100%)', actions: [{ label: 'Done', primary: true }], onClose: () => panel.destroy() });
  }
}
