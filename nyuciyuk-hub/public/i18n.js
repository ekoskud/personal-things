/*
 * NyuciYuk hub i18n: English (default) and Indonesian.
 *
 * Loaded blocking in <head> so <html lang> is right before first paint. The static HTML is English; when the
 * stored language is not English the page is kept invisible (html.i18n-pending) until the DOM has been
 * translated, so the wrong language never flashes.
 *
 * The choice lives in localStorage "suite-lang" ("en" | "id"), shared with the apps on the same origin.
 * There is no navigator.language detection: English until the user picks.
 *
 * Indonesian copy follows the suite glossary (address the user as "Anda", sentence case).
 *
 * Markup hooks: data-i18n="key" (text), data-i18n-aria-label="key", data-i18n-title="key".
 */
(function () {
  'use strict';

  var KEY = 'suite-lang';
  var LANGS = ['en', 'id'];
  var DEFAULT = 'en';
  var root = document.documentElement;

  var DICT = {
    en: {
      'lang.label': 'Language',
      'brand.home': 'NyuciYuk Suite — home',
      'brand.subtitle': 'Suite',
      'hello.fallback': 'Hello.',
      'hello.morning': 'Good morning',
      'hello.afternoon': 'Good afternoon',
      'hello.evening': 'Good evening',
      'hello.night': 'Good evening',
      'hello.lede': 'Your finances, credit cards and vehicles — all in one place.',
      'offline.note': 'You are offline. The apps will open again as soon as the connection is back.',
      'theme.label': 'Theme: {name}',
      'theme.switch': 'Theme: {name}. Switch to {nextLower}',
      'theme.system': 'System',
      'theme.light': 'Light',
      'theme.dark': 'Dark',
      'status.up': 'Online',
      'status.degraded': 'Degraded',
      'status.offline': 'Offline',
      'status.unreachable': 'Unreachable',
      'app.balance.label': '01 · Net worth',
      'app.balance.desc': 'Track your net worth: accounts, assets and debts on one balance sheet.',
      'app.kartu.label': '02 · Credit cards',
      'app.kartu.desc': 'Keep track of bills, due dates and the remaining limit of every credit card.',
      'app.garasi.label': '03 · Vehicles',
      'app.garasi.desc': 'Manage your vehicles, services and garage expenses from one place.',
      'foot.suite': 'Ledger Suite',
      'update.text': 'A new version is available.',
      'update.reload': 'Update',
      'update.later': 'Not now',
    },
    id: {
      'lang.label': 'Bahasa',
      'brand.home': 'NyuciYuk Suite — beranda',
      'brand.subtitle': 'Suite',
      'hello.fallback': 'Halo.',
      'hello.morning': 'Selamat pagi',
      'hello.afternoon': 'Selamat siang',
      'hello.evening': 'Selamat sore',
      'hello.night': 'Selamat malam',
      'hello.lede': 'Keuangan, kartu kredit, dan kendaraan Anda — semuanya di satu tempat.',
      'offline.note': 'Anda sedang offline. Aplikasi akan terbuka lagi begitu koneksi kembali.',
      'theme.label': 'Tema: {name}',
      'theme.switch': 'Tema: {name}. Ganti ke {nextLower}',
      'theme.system': 'Sistem',
      'theme.light': 'Terang',
      'theme.dark': 'Gelap',
      'status.up': 'Online',
      'status.degraded': 'Gangguan',
      'status.offline': 'Offline',
      'status.unreachable': 'Tak terjangkau',
      'app.balance.label': '01 · Kekayaan bersih',
      'app.balance.desc': 'Pantau kekayaan bersih Anda: rekening, aset, dan utang dalam satu neraca.',
      'app.kartu.label': '02 · Kartu kredit',
      'app.kartu.desc': 'Catat tagihan, jatuh tempo, dan sisa limit kredit setiap kartu.',
      'app.garasi.label': '03 · Kendaraan',
      'app.garasi.desc': 'Kelola kendaraan, servis, dan pengeluaran garasi dari satu tempat.',
      'foot.suite': 'Ledger Suite',
      'update.text': 'Versi baru sudah tersedia.',
      'update.reload': 'Perbarui',
      'update.later': 'Nanti saja',
    },
  };
  var LOCALES = { en: 'en-US', id: 'id-ID' };

  function read() {
    try { var l = localStorage.getItem(KEY); return LANGS.indexOf(l) >= 0 ? l : DEFAULT; } catch (e) { return DEFAULT; }
  }

  var lang = read();
  var listeners = [];

  function t(key, vars) {
    var s = DICT[lang][key];
    if (s == null) s = DICT[DEFAULT][key];
    if (s == null) return key;
    if (vars) s = s.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; });
    return s;
  }

  function translate(scope) {
    var r = scope || document;
    var els, i;
    els = r.querySelectorAll('[data-i18n]');
    for (i = 0; i < els.length; i++) els[i].textContent = t(els[i].getAttribute('data-i18n'));
    els = r.querySelectorAll('[data-i18n-aria-label]');
    for (i = 0; i < els.length; i++) els[i].setAttribute('aria-label', t(els[i].getAttribute('data-i18n-aria-label')));
    els = r.querySelectorAll('[data-i18n-title]');
    for (i = 0; i < els.length; i++) els[i].setAttribute('title', t(els[i].getAttribute('data-i18n-title')));
  }

  function apply() {
    root.lang = lang;
    if (document.readyState !== 'loading') translate();
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](lang); } catch (e) { /* one broken listener must not block the others */ }
    }
  }

  function set(next) {
    if (LANGS.indexOf(next) < 0 || next === lang) return;
    lang = next;
    try { localStorage.setItem(KEY, next); } catch (e) { /* still switch for this page */ }
    apply();
  }

  // Before first paint: correct lang attribute; hide the English markup until it is translated.
  root.lang = lang;
  if (lang !== DEFAULT) root.classList.add('i18n-pending');

  document.addEventListener('DOMContentLoaded', function () {
    translate();
    root.classList.remove('i18n-pending');
  });

  // Another tab (hub or app) changed the language.
  window.addEventListener('storage', function (e) {
    if (e.key !== KEY && e.key !== null) return;
    var next = read();
    if (next !== lang) { lang = next; apply(); }
  });

  window.HubI18n = {
    t: t,
    lang: function () { return lang; },
    langs: LANGS.slice(),
    locale: function () { return LOCALES[lang]; },
    set: set,
    translate: translate,
    onChange: function (fn) { listeners.push(fn); },
  };
})();
