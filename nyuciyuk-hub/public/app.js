/* nyuciyuk hub: theme toggle, greeting, app health dots, offline note, service worker registration. */
(function () {
  'use strict';

  var THEME_KEY = 'hub-theme';
  var THEMES = ['system', 'light', 'dark'];
  var THEME_NAMES = { system: 'Sistem', light: 'Terang', dark: 'Gelap' };
  var THEME_COLORS = { light: '#F3F2EE', dark: '#0A0B0A' };
  var root = document.documentElement;

  function readTheme() {
    try { var t = localStorage.getItem(THEME_KEY); return THEMES.indexOf(t) >= 0 ? t : 'system'; } catch (e) { return 'system'; }
  }
  function saveTheme(t) {
    try { if (t === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, t); } catch (e) { /* ignore */ }
  }

  function applyTheme(t) {
    if (t === 'light' || t === 'dark') root.setAttribute('data-theme', t);
    else root.removeAttribute('data-theme');
    // Keep the browser/status bar colour in sync with a forced theme.
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) {
      var m = metas[i], media = m.getAttribute('media') || '';
      var natural = media.indexOf('dark') >= 0 ? THEME_COLORS.dark : THEME_COLORS.light;
      m.setAttribute('content', t === 'system' ? natural : THEME_COLORS[t]);
    }
    var btn = document.getElementById('theme-btn');
    if (btn) {
      var next = THEMES[(THEMES.indexOf(t) + 1) % THEMES.length];
      var label = 'Tema: ' + THEME_NAMES[t] + '. Ganti ke ' + THEME_NAMES[next];
      btn.setAttribute('data-pref', t);
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', 'Tema: ' + THEME_NAMES[t]);
    }
  }

  function initTheme() {
    var current = readTheme();
    applyTheme(current);
    var btn = document.getElementById('theme-btn');
    if (!btn) return;
    btn.addEventListener('click', function () {
      current = THEMES[(THEMES.indexOf(current) + 1) % THEMES.length];
      saveTheme(current);
      applyTheme(current);
    });
    // Another tab changed the theme.
    window.addEventListener('storage', function (e) {
      if (e.key === THEME_KEY) { current = readTheme(); applyTheme(current); }
    });
  }

  function greeting(hour) {
    if (hour >= 4 && hour < 11) return 'Selamat pagi';
    if (hour >= 11 && hour < 15) return 'Selamat siang';
    if (hour >= 15 && hour < 18) return 'Selamat sore';
    return 'Selamat malam';
  }

  function initGreeting() {
    var now = new Date();
    var h = document.getElementById('greeting');
    if (h) h.textContent = greeting(now.getHours()) + '.';
    var d = document.getElementById('today');
    if (d) {
      try {
        d.textContent = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);
      } catch (e) { /* keep the static label */ }
    }
  }

  // Health dots: purely informational, every failure path stays quiet.
  function checkHealth(el) {
    var url = el.getAttribute('data-health');
    if (!url || typeof fetch !== 'function') return;
    var label = el.querySelector('.status-l');
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 5000);
    function set(state, text) {
      clearTimeout(timer);
      el.setAttribute('data-state', state);
      if (label) label.textContent = text;
      el.hidden = false;
    }
    fetch(url, { cache: 'no-store', credentials: 'same-origin', signal: ctrl ? ctrl.signal : undefined, headers: { Accept: 'application/json' } })
      .then(function (r) { set(r.ok ? 'up' : 'down', r.ok ? 'Online' : 'Gangguan'); })
      .catch(function () { set('down', navigator.onLine === false ? 'Offline' : 'Tak terjangkau'); });
  }

  function initHealth() {
    var els = document.querySelectorAll('.status[data-health]');
    for (var i = 0; i < els.length; i++) checkHealth(els[i]);
  }

  function initOffline() {
    var note = document.getElementById('offline-note');
    if (!note) return;
    function sync() { note.hidden = navigator.onLine !== false; }
    window.addEventListener('online', function () { sync(); initHealth(); });
    window.addEventListener('offline', sync);
    sync();
  }

  function initServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(function () { /* PWA features are optional */ });
    });
  }

  initTheme();
  initGreeting();
  initOffline();
  initHealth();
  initServiceWorker();

  // Refresh the greeting and health when the installed app comes back to the foreground.
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') { initGreeting(); initHealth(); }
  });
})();
