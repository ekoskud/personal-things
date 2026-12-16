/* NyuciYuk hub: theme and language toggles, greeting, app health dots, offline note, update banner, service worker registration. */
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

  /*
   * "A new version is available": an installed app resumes the page it still has in memory, so compare the build id of
   * this page with the live one whenever the page comes back. Both are written by the Dockerfile; without the meta tag
   * (public/ served as is) nothing runs. Same behaviour and look as in the apps (keep in sync).
   */
  function initUpdate() {
    var CHECK_EVERY = 15 * 60000, MIN_GAP = 30000, TIMEOUT = 10000, SNOOZE = 30 * 60000;
    var meta = document.querySelector('meta[name="suite-build"]');
    var own = meta && meta.getAttribute('content');
    if (!own || typeof fetch !== 'function') return;
    var last = 0, busy = false, found = false, snoozedAt = 0, postponed = 0, timer;

    function button(className, action) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = className;
      b.setAttribute('data-update', action);
      return b;
    }

    function show() {
      var bar = document.createElement('div');
      bar.id = 'update-banner';
      bar.className = 'update-banner';
      bar.setAttribute('role', 'status');
      // The data-i18n hooks let a language switch relabel the bar.
      var text = document.createElement('span');
      text.setAttribute('data-i18n', 'update.text');
      var reload = button('btn primary', 'reload');
      reload.setAttribute('data-i18n', 'update.reload');
      reload.addEventListener('click', function () { reload.disabled = true; location.reload(); });
      var later = button('update-later', 'later');
      later.setAttribute('data-i18n-aria-label', 'update.later');
      later.setAttribute('data-i18n-title', 'update.later');
      later.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';
      later.addEventListener('click', function () { snoozedAt = Date.now(); bar.remove(); });
      bar.appendChild(text);
      bar.appendChild(reload);
      bar.appendChild(later);
      i18n.translate(bar);
      document.body.appendChild(bar);
    }

    function check() {
      if (found || busy || postponed || document.visibilityState !== 'visible') return;
      // Too soon: check when the gap is over instead of dropping it. A phone that wakes up often fails its first
      // request and comes online a moment later.
      var wait = last + MIN_GAP - Date.now();
      if (wait > 0) { postponed = setTimeout(function () { postponed = 0; check(); }, wait); return; }
      busy = true;
      last = Date.now();
      var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      var abort = setTimeout(function () { if (ctrl) ctrl.abort(); }, TIMEOUT);
      fetch('/version.json', { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
        .then(function (r) { return r.status === 200 ? r.json() : null; })
        .then(function (v) {
          var live = v && v.build;
          if (typeof live !== 'string' || !/^[0-9a-f]{10}$/.test(live) || live === own) return;
          found = true;
          clearInterval(timer);
          show();
        })
        .catch(function () { /* offline or a bad answer: try again later */ })
        .then(function () { clearTimeout(abort); busy = false; });
    }

    // The page came back: look for an update, or bring back a banner put off at least half an hour ago.
    function onReturn() {
      if (snoozedAt && document.visibilityState === 'visible' && Date.now() - snoozedAt >= SNOOZE) { snoozedAt = 0; show(); }
      check();
    }

    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('pageshow', function (e) { if (e.persisted) onReturn(); });
    window.addEventListener('online', check);
    timer = setInterval(check, CHECK_EVERY);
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
  initUpdate();
  initServiceWorker();

  // Refresh the greeting and health when the installed app comes back to the foreground.
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') { initGreeting(); initHealth(); }
  });
})();
