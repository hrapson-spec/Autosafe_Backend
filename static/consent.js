/* AutoSafe optional analytics consent gate for standalone static pages. */
(function () {
  'use strict';

  var params = new URLSearchParams(window.location.search);
  var changed = false;
  ['reg', 'registration', 'vrm', 'postcode'].forEach(function (key) {
    if (params.has(key)) {
      params.delete(key);
      changed = true;
    }
  });
  if (changed) {
    var cleanQuery = params.toString();
    history.replaceState(
      null,
      '',
      window.location.pathname + (cleanQuery ? '?' + cleanQuery : '') + window.location.hash
    );
  }

  var analyticsAllowed = !/^\/app\/report\//i.test(window.location.pathname);
  window.autosafeAnalyticsAllowed = analyticsAllowed;
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'denied'
  });

  var loaded = false;
  function loadGtag() {
    if (!analyticsAllowed || loaded) return;
    loaded = true;
    window.gtag('consent', 'update', {
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'denied',
      analytics_storage: 'granted'
    });
    var script = document.createElement('script');
    script.async = true;
    script.src = 'https://www.googletagmanager.com/gtag/js?id=AW-17896487388';
    document.head.appendChild(script);
    window.gtag('config', 'AW-17896487388', { send_page_view: false });
  }

  var choice = null;
  try { choice = localStorage.getItem('autosafe_consent'); } catch (_) {}
  if (choice === 'accepted') {
    loadGtag();
    return;
  }
  if (choice === 'declined') return;

  function showConsent() {
    if (document.getElementById('consent-banner')) return;
    var banner = document.createElement('div');
    banner.id = 'consent-banner';
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-label', 'Cookie consent');
    // Compact: bottom bar on phones, bottom-right toast on desktop, and a top bar
    // on short viewports so it never covers the homepage check button.
    var style = document.createElement('style');
    style.id = 'consent-banner-style';
    style.textContent = '#consent-banner{position:fixed;z-index:9999;left:0;right:0;bottom:0;box-sizing:border-box;display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;padding:6px 12px;padding-bottom:max(6px,env(safe-area-inset-bottom));background:#1e293b;color:#f1f5f9;font:12.5px/1.3 system-ui,-apple-system,sans-serif}#consent-banner span{flex:1 1 230px}#consent-banner a{color:#bfdbfe;text-underline-offset:2px}#consent-banner a:focus-visible,#consent-banner button:focus-visible{outline:2px solid #fff;outline-offset:2px}#consent-banner button{font:inherit;min-height:30px;padding:3px 14px;border-radius:6px;cursor:pointer}#consent-accept{background:#2563eb;color:#fff;border:1px solid #2563eb}#consent-decline{background:transparent;color:#e2e8f0;border:1px solid #64748b}@media (max-height:700px) and (max-width:899px){ #consent-banner{bottom:auto;top:0;padding-top:max(6px,env(safe-area-inset-top))}}@media (min-width:900px){ #consent-banner{left:auto;right:16px;bottom:16px;max-width:360px;border-radius:12px;box-shadow:0 8px 24px rgba(15,23,42,.28)}}body{padding-bottom:var(--consent-h,0px)}html[data-as-modal-open] #consent-banner{visibility:hidden}';
    document.head.appendChild(style);
    banner.innerHTML = '<span>We use optional cookies to measure advertising conversions. None are set unless you accept. <a href="/privacy">Privacy notice</a></span><button id="consent-accept" type="button">Accept</button><button id="consent-decline" type="button">Decline</button>';
    document.body.appendChild(banner);
    var place = function () {
      var n = document.getElementById('autosafe-measurement-control');
      var top = window.matchMedia('(max-height:700px) and (max-width:899px)').matches;
      // On short viewports the banner sits at the top: keep it below the measurement notice.
      banner.style.top = top && n && n.style.position !== 'fixed' ? n.offsetHeight + 'px' : '';
    };
    // Reserve the space the banner occupies at the viewport bottom (--consent-h on <html>)
    // so it never permanently covers page content or fixed panels; removed on choice.
    var root = document.documentElement;
    var reserve = function () {
      var atTop = window.matchMedia('(max-height:700px) and (max-width:899px)').matches;
      root.style.setProperty('--consent-h', atTop ? '0px' : Math.ceil(window.innerHeight - banner.getBoundingClientRect().top) + 'px');
    };
    var update = function () { place(); reserve(); };
    update();
    var ro = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    if (ro) ro.observe(banner);
    window.addEventListener('load', update);
    window.addEventListener('resize', update);
    window.addEventListener('autosafe-measurement-render', update);
    var release = function () {
      if (ro) ro.disconnect();
      window.removeEventListener('load', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('autosafe-measurement-render', update);
      root.style.removeProperty('--consent-h');
      banner.remove();
    };
    document.getElementById('consent-accept').onclick = function () {
      try { localStorage.setItem('autosafe_consent', 'accepted'); } catch (_) {}
      loadGtag();
      release();
    };
    document.getElementById('consent-decline').onclick = function () {
      try { localStorage.setItem('autosafe_consent', 'declined'); } catch (_) {}
      release();
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', showConsent);
  } else {
    showConsent();
  }
})();
