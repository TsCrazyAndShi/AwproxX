/* XDS Global: hash router and page shell. The entry phrase opens AWprox OS in this same page (core/views.js). */
import { h } from '../core/dom.js';
import { initCloak } from '../core/cloak.js';
import { initPanic } from '../core/panic.js';
import { pendingView, showView, forgetView } from '../core/views.js';
import { store, applyA11y } from './store.js';
import { renderHeader, renderFooter } from './layout.js';
import { homePage } from './pages-home.js';
import { gradesPage, gradePage, subjectsPage, subjectPage, notFoundPage } from './pages-browse.js';
import { playPage } from './pages-play.js';
import { teachersPage, aboutPage, privacyPage, accessibilityPage } from './pages-info.js';

initPanic();
initCloak(); // keeps a tab cloak (if the visitor set one) applied as the page title changes

const ROUTES = [
  [/^\/$|^reset=/, () => ({ title: 'Learning for Pre-K through Grade 12', el: homePage() })], // a password reset link waits on the home page
  [/^\/grades$/, () => gradesPage()],
  [/^\/grade\/([a-z0-9]+)$/, (m) => gradePage(m[1])],
  [/^\/subjects$/, () => subjectsPage()],
  [/^\/subject\/([a-z]+)$/, (m) => subjectPage(m[1])],
  [/^\/play\/([a-z0-9-]+)$/, (m, params) => playPage(m[1], params)],
  [/^\/teachers$/, () => teachersPage()],
  [/^\/about$/, () => aboutPage()],
  [/^\/privacy$/, () => privacyPage()],
  [/^\/accessibility$/, () => accessibilityPage()],
];

const header = h('header', { class: 'site-header' });
const main = h('main', { id: 'main', class: 'site-main', tabindex: '-1' });
const footer = h('footer', { class: 'site-footer' });

let current = null;
let routePath = '/';
let left = false; // AWprox has taken over this page

function parse() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs = ''] = raw.split('?');
  return { path: path.replace(/\/+$/, '') || '/', params: new URLSearchParams(qs) };
}

function render() {
  if (left) return;
  const { path, params } = parse();
  routePath = path;
  try { current?.destroy?.(); } catch { /* ignore */ }
  let page = null;
  for (const [re, make] of ROUTES) { const m = path.match(re); if (m) { page = make(m, params); break; } }
  page = page || notFoundPage();
  current = page;
  main.replaceChildren(page.el);
  document.title = `${page.title} | XDS Global`;
  renderHeader(header, path);
  renderFooter(footer);
  window.scrollTo(0, 0);
  if (!main.contains(document.activeElement)) main.focus({ preventScroll: true });
}

// Coming back through the browser's back/forward cache must never leave a typed name in a field.
const clearNames = (e) => { if (e.persisted) document.querySelectorAll('input[name="first-name"]').forEach((i) => { i.value = ''; }); };

function start() {
  applyA11y();
  document.getElementById('xds-app').replaceChildren(header, main, footer);
  window.addEventListener('hashchange', render);
  window.addEventListener('pageshow', clearNames);
  let seenStars = store.totalStars();
  let seenName = store.learner.name;
  store.onChange(() => {
    if (left || (seenStars === store.totalStars() && seenName === store.learner.name)) return;
    seenStars = store.totalStars();
    seenName = store.learner.name;
    renderHeader(header, routePath);
    renderFooter(footer);
  });
  render();
}

// AWprox OS (or another app) is opening in this page: XDS Global stops drawing and listening.
window.addEventListener('awx:view-leave', () => {
  left = true;
  window.removeEventListener('hashchange', render);
  window.removeEventListener('pageshow', clearNames);
  try { current?.destroy?.(); } catch { /* ignore */ }
  current = null;
}, { once: true });

// A reload after the entry phrase comes back to the app (preboot.js kept the landing page hidden meanwhile).
const resume = pendingView();
if (!resume) {
  forgetView(); // a plain visit (the address typed again): this tab's earlier app is not brought back
  start();
} else {
  showView(resume, { resume: true }).catch(() => {
    forgetView();
    if (left) { location.reload(); return; } // it failed half way: a clean load of the landing page
    document.documentElement.style.visibility = '';
    start();
  });
}
