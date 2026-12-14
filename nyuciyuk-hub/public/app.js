/* NyuciYuk hub: theme and language toggles, greeting, app health dots, offline note, service worker registration. */
(function () {
  'use strict';

  // Suite-wide theme preference, shared with the apps on this origin (theme.js migrates the old "hub-theme" key).
  var THEME_KEY = 'suite-theme';
  var THEMES = ['system', 'light', 'dark'];
  var THEME_COLORS = { light: '#F3F2EE', dark: '#0A0B0A' };
  var root = document.documentElement;
  // i18n.js is loaded blocking in <head>; the fallback keeps the hub usable if it is missing.
  var i18n = window.HubI18n || {
    t: function (k) { return k; }, lang: function () { return 'en'; }, langs: ['en'], locale: function () { return 'en-US'; },
    set: function () {}, translate: function () {}, onChange: function () {},
  };
  var t = i18n.t;

  function readTheme() {
    try { var t = localStorage.getItem(THEME_KEY); return THEMES.indexOf(t) >= 0 ? t : 'system'; } catch (e) { return 'system'; }
  }
  function saveTheme(t) {
    try { localStorage.setItem(THEME_KEY, t); } catch (e) { /* ignore */ }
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
      var name = i18n.t('theme.' + t);
      btn.setAttribute('data-pref', t);
      btn.setAttribute('aria-label', i18n.t('theme.switch', { name: name, nextLower: i18n.t('theme.' + next).toLowerCase() }));
      btn.setAttribute('title', i18n.t('theme.label', { name: name }));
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
    // Another tab, or another suite app on this origin, changed the theme (key null = storage cleared).
    window.addEventListener('storage', function (e) {
      if (e.key !== THEME_KEY && e.key !== null) return;
      var next = readTheme();
      if (next !== current) { current = next; applyTheme(current); }
    });
    i18n.onChange(function () { applyTheme(current); });
  }

  function initLang() {
    var btn = document.getElementById('lang-btn');
    if (!btn) return;
    var code = btn.querySelector('.lang-code');
    function sync() { if (code) code.textContent = i18n.lang().toUpperCase(); }
    btn.addEventListener('click', function () {
      var langs = i18n.langs;
      i18n.set(langs[(langs.indexOf(i18n.lang()) + 1) % langs.length]);
    });
    i18n.onChange(sync);
    sync();
  }

  function greeting(hour) {
    if (hour >= 4 && hour < 11) return t('hello.morning');
    if (hour >= 11 && hour < 15) return t('hello.afternoon');
    if (hour >= 15 && hour < 18) return t('hello.evening');
    return t('hello.night');
  }

  function initGreeting() {
    var now = new Date();
    var h = document.getElementById('greeting');
    if (h) h.textContent = greeting(now.getHours()) + '.';
    var d = document.getElementById('today');
    if (d) {
      try {
        d.textContent = new Intl.DateTimeFormat(i18n.locale(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);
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
    function set(state, key) {
      clearTimeout(timer);
      el.setAttribute('data-state', state);
      // The label is a translation key so a language switch can relabel it (data-i18n).
      if (label) { label.setAttribute('data-i18n', key); label.textContent = t(key); }
      el.hidden = false;
    }
    fetch(url, { cache: 'no-store', credentials: 'same-origin', signal: ctrl ? ctrl.signal : undefined, headers: { Accept: 'application/json' } })
      .then(function (r) { set(r.ok ? 'up' : 'down', r.ok ? 'status.up' : 'status.degraded'); })
      .catch(function () { set('down', navigator.onLine === false ? 'status.offline' : 'status.unreachable'); });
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
  initLang();
  initGreeting();
  i18n.onChange(initGreeting);
  initOffline();
  initHealth();
  initServiceWorker();

  // Refresh the greeting and health when the installed app comes back to the foreground.
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') { initGreeting(); initHealth(); }
  });
})();
