import React from 'react';
import { useLocation } from 'react-router-dom';
import { CONTACT_MAILTO, OGL_URL } from '../utils/siteConfig';
import { FOOTER_GUIDES, FOOTER_TOOLS, type NavLink } from '../utils/siteNav';

const linkClass =
  'inline-flex items-center min-h-[44px] text-[0.9rem] text-slate-600 hover:text-slate-900 underline-offset-4 hover:underline ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2 rounded';

const titleClass = 'mb-2 text-xs font-bold uppercase tracking-[0.08em] text-slate-800';

function LinkColumn({ id, title, links }: { id: string; title: string; links: readonly NavLink[] }) {
  return (
    <div>
      <p id={id} className={titleClass}>
        {title}
      </p>
      <ul aria-labelledby={id} className="m-0 list-none p-0">
        {links.map((link) => (
          <li key={link.href}>
            <a href={link.href} className={linkClass}>
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Site footer rendered once at App level so every SPA route (home, /app, the
 * report page and future /app/* routes) carries the same three columns, the
 * Open Government Licence attribution and the legal links as the
 * server-rendered and static pages. Legal pages are the canonical static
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
      className={`w-full border-t border-slate-200 bg-white px-4 pt-8 text-left ${clearOfStickyBar ? 'pb-28 md:pb-8' : 'pb-8'}`}
    >
      <div className="mx-auto max-w-6xl">
        <nav aria-label="Footer" className="grid grid-cols-1 gap-6 sm:grid-cols-3">
          <LinkColumn id="site-footer-tools" title="Tools" links={FOOTER_TOOLS} />
          <LinkColumn id="site-footer-guides" title="Popular guides" links={FOOTER_GUIDES} />
          <div>
            <p id="site-footer-legal" className={titleClass}>
              Legal &amp; contact
            </p>
            <ul aria-labelledby="site-footer-legal" className="m-0 list-none p-0">
              <li>
                <a href="/terms" className={linkClass}>Terms</a>
              </li>
              <li>
                <a href="/privacy" className={linkClass}>Privacy</a>
              </li>
              <li>
                <a href={CONTACT_MAILTO} className={linkClass}>Contact</a>
              </li>
              <li>
                <a href="/privacy#website-measurement" onClick={openMeasurementChoices} className={linkClass}>
                  Measurement choices
                </a>
              </li>
            </ul>
          </div>
        </nav>
        <p className="mt-4 max-w-2xl text-[0.8rem] leading-relaxed text-slate-600">
          Contains public sector information licensed under the{' '}
          <a
            href={OGL_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 rounded"
          >
            Open Government Licence v3.0
          </a>
          . Data from DVSA. Not official government advice.
        </p>
      </div>
    </footer>
  );
};

export default SiteFooter;
