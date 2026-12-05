import React from 'react';
import { useLocation } from 'react-router-dom';
import { CONTACT_MAILTO, OGL_URL } from '../utils/siteConfig';

const linkClass =
  'inline-flex items-center min-h-[44px] px-3 py-2 text-slate-600 hover:text-slate-900 underline-offset-4 hover:underline ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 rounded';

/**
 * Site footer rendered once at App level so every SPA route (home, /app, the
 * report page and future /app/* routes) carries the Open Government Licence
 * attribution and the legal links. Legal pages are the canonical static
 * documents, so these are plain anchors, not router links.
 */
const SiteFooter: React.FC = () => {
  const { pathname } = useLocation();
  // The report page has a fixed bottom call-to-action bar on small screens;
  // keep the footer clear of it.
  const clearOfStickyBar = pathname.startsWith('/app/report/');

  const openMeasurementChoices = (event: React.MouseEvent<HTMLAnchorElement>) => {
    const open = window.autosafeMeasurement?.openControl;
    if (typeof open === 'function') {
      event.preventDefault();
      open();
    }
    // Otherwise the plain link to the privacy notice section is followed.
  };

  return (
    <footer
      data-testid="site-footer"
      className={`w-full bg-white border-t border-slate-200 px-4 pt-6 text-center ${clearOfStickyBar ? 'pb-28 md:pb-8' : 'pb-8'}`}
    >
      <p className="mx-auto max-w-xl text-xs leading-relaxed text-slate-600">
        Contains public sector information licensed under the{' '}
        <a
          href={OGL_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 rounded"
        >
          Open Government Licence v3.0
        </a>
        . Data from DVSA. Not official government advice.
      </p>
      <nav aria-label="Site links" className="mt-2 flex flex-wrap justify-center text-xs font-semibold tracking-wide">
        <a href="/terms" className={linkClass}>Terms</a>
        <a href="/privacy" className={linkClass}>Privacy</a>
        <a href={CONTACT_MAILTO} className={linkClass}>Contact</a>
        <a href="/privacy#website-measurement" onClick={openMeasurementChoices} className={linkClass}>
          Measurement choices
        </a>
      </nav>
    </footer>
  );
};

export default SiteFooter;
