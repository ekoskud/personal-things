/*
 * Applies the saved theme preference before first paint. Kept tiny and blocking on purpose.
 * The preference is suite-wide: localStorage "suite-theme" ("system" / "light" / "dark"), shared with every app on
 * this origin. One-time migration: if "suite-theme" is unset, the hub's old "hub-theme" key is copied over.
 * Only "suite-theme" is written afterwards (app.js).
 */
(function () {
  try {
    var t = localStorage.getItem('suite-theme');
    if (t === null) {
      var old = localStorage.getItem('hub-theme');
      if (old !== null) {
        t = old === 'light' || old === 'dark' ? old : 'system';
        localStorage.setItem('suite-theme', t);
      }
    }
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  } catch (e) { /* storage unavailable: follow the system theme */ }
})();
