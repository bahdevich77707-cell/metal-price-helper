// Тема оформления (Андрей, 2026-12-20): светлая / тёмная / как в системе (по умолчанию). Подключается в <head> каждой
// страницы — тема ставится до показа страницы, без белой вспышки. Страница красится переменными CSS: тёмные значения —
// в :root[data-theme="dark"] внутри @media screen, поэтому печать (КП) всегда светлая. Выбор — в localStorage, общий для
// всех страниц; переключили в одной вкладке — другие открытые вкладки перекрашиваются сами. Список #theme-select в шапке
// скрыт в разметке и показывается отсюда: без скрипта он ничего бы не делал.
(function () {
  var KEY = 'metal-price-helper.theme.v1';
  var CHOICES = ['light', 'dark', 'auto'];
  function normalize(choice) { return CHOICES.indexOf(choice) >= 0 ? choice : 'auto'; }
  function resolve(choice, systemDark) {
    choice = normalize(choice);
    return choice === 'auto' ? (systemDark ? 'dark' : 'light') : choice;
  }
  var Theme = { KEY: KEY, CHOICES: CHOICES, normalize: normalize, resolve: resolve };
  if (typeof module === 'object' && module.exports) { module.exports = Theme; return; }
  window.Theme = Theme;

  var root = document.documentElement;
  var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var memo = 'auto'; // если localStorage недоступен — выбор живёт до закрытия вкладки
  function load() { try { return normalize(localStorage.getItem(KEY)); } catch (e) { return memo; } }
  function save(choice) { memo = choice; try { localStorage.setItem(KEY, choice); } catch (e) { /* недоступно — только memo */ } }
  function apply() {
    var choice = load();
    root.setAttribute('data-theme', resolve(choice, mq && mq.matches));
    var sel = document.getElementById('theme-select');
    if (sel) { sel.value = choice; sel.hidden = false; }
  }
  apply();
  if (mq) {
    if (mq.addEventListener) mq.addEventListener('change', apply); else if (mq.addListener) mq.addListener(apply);
  }
  window.addEventListener('storage', function (e) { if (e.key === KEY) apply(); });
  document.addEventListener('DOMContentLoaded', function () {
    var sel = document.getElementById('theme-select');
    if (!sel) return;
    sel.addEventListener('change', function () { save(normalize(sel.value)); apply(); });
    apply();
  });
})();
