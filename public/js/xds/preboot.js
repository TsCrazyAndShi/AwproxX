/* Applies saved text-size and contrast choices before first paint. */
(function () {
  try {
    // Reloading a tab where the entry phrase opened an app: it comes back (js/core/views.js decides, by the same rules),
    // so do not flash this page meanwhile. Only while the page itself loads: pages dressed as XDS Global (such as the
    // maintenance notice) also run this file when they are opened in place, and must stay visible.
    var v = sessionStorage.getItem('awx.view') || '';
    var top = window.top === window;
    try { top = top || (window.parent === window.top && /^(?:about:blank$|blob:)/.test(window.parent.location.href)); } catch (e) { /* a foreign parent */ }
    var nav = (performance.getEntriesByType && performance.getEntriesByType('navigation')[0] || {}).type || '';
    var again = nav === 'reload' || nav === 'back_forward' || sessionStorage.getItem('awx.view.go') === '1' || /[?&]resume(?:[=&]|$)/.test(location.search);
    if (document.readyState === 'loading' && top && again && location.pathname === '/' && /^\/(?:os|awprox|cloud|games|home|ai|updates|admin)\/?(?:[?#]|$)/.test(v)) document.documentElement.style.visibility = 'hidden';
  } catch (e) { /* storage blocked */ }
  try {
    var a = (JSON.parse(localStorage.getItem('xds.v1') || '{}') || {}).a11y || {};
    var r = document.documentElement;
    if (a.size === 'lg') r.classList.add('t-lg');
    if (a.size === 'xl') r.classList.add('t-xl');
    if (a.spacing) r.classList.add('spacing');
    if (a.contrast) r.classList.add('hc');
    if (a.calm) r.classList.add('calm');
  } catch (e) { /* ignore */ }
})();
