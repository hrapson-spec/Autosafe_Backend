/* Progressive enhancement for the shared header menu. The menu already opens
 * and closes without this file (it is a <details> element); this only keeps
 * aria-expanded in step, closes on Esc and on a click outside, and returns
 * focus to the button after Esc. No storage, no network, no identifiers. */
(function () {
  'use strict';
  function enhance(menu) {
    var summary = menu.querySelector('summary');
    var list = menu.querySelector('.sc-menu-list');
    if (!summary || !list) return;
    if (list.id) summary.setAttribute('aria-controls', list.id);
    function sync() { summary.setAttribute('aria-expanded', menu.open ? 'true' : 'false'); }
    sync();
    menu.addEventListener('toggle', sync);
    menu.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && menu.open) { menu.open = false; summary.focus(); sync(); }
    });
    document.addEventListener('click', function (event) {
      if (menu.open && !menu.contains(event.target)) { menu.open = false; sync(); }
    });
  }
  function init() {
    var menus = document.querySelectorAll('details.sc-menu');
    for (var i = 0; i < menus.length; i++) enhance(menus[i]);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
