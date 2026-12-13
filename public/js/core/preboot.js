/* Runs before first paint: applies the saved theme so there is no flash of the wrong colours. */
(function () {
  try {
    var p = JSON.parse(localStorage.getItem('awx.prefs.v1') || '{}');
    var r = document.documentElement;
    if (p['appearance.theme']) r.setAttribute('data-theme', p['appearance.theme']);
    if (p['appearance.accent']) r.setAttribute('data-accent', p['appearance.accent']);
    var c = p['cloak.config']; // tab cloak: apply the title and icon before the page shows, so the real ones never flash
    if (c && c.on) {
      if (c.title) document.title = String(c.title).slice(0, 80);
      var l = document.querySelector('link[rel~="icon"]');
      if (c.href && l && new RegExp('^(data:image|https?:|[/][^/])', 'i').test(c.href)) { l.removeAttribute('type'); l.setAttribute('href', c.href); }
    }
    if (p['appearance.fontScale']) r.style.setProperty('--font-scale', String(p['appearance.fontScale'] / 100));
  } catch (e) { /* ignore corrupt storage */ }
})();
