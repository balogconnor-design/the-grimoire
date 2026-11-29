// Applies the saved theme before the app loads, so the page never flashes the wrong colors.
// Written by applyTheme() in src/lib/themes.ts. A file, not an inline script, because the
// Content-Security-Policy (public/_headers) only allows scripts from this site.
(function () {
  try {
    var root = document.documentElement;
    var t = JSON.parse(localStorage.getItem('grimoire.theme') || 'null');
    if (t && (t.base === 'dark' || t.base === 'light')) {
      root.dataset.theme = t.base;
      for (var k in t.vars || {}) root.style.setProperty(k, t.vars[k]);
      var meta = document.querySelector('meta[name="theme-color"]');
      if (meta && t.bg) meta.setAttribute('content', t.bg);
    } else {
      root.dataset.theme = localStorage.getItem('deckforge.theme') === 'light' ? 'light' : 'dark';
    }
  } catch (e) {
    /* storage blocked: the app applies the theme once settings load */
  }
})();
