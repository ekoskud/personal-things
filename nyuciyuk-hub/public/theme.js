/* Applies the saved theme preference before first paint. Kept tiny and blocking on purpose. */
(function () {
  try {
    var t = localStorage.getItem('hub-theme');
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  } catch (e) { /* storage unavailable: follow the system theme */ }
})();
