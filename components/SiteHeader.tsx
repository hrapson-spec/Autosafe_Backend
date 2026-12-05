import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { HEADER_LINKS, ariaCurrentFor } from '../utils/siteNav';

const focusRing =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2';
const linkBase =
  `inline-flex min-h-[44px] items-center rounded-md px-3 text-[0.95rem] font-semibold text-slate-700 hover:bg-slate-100 hover:text-slate-900 ${focusRing}`;

/**
 * Site header rendered once at App level, so every SPA route carries the same
 * logo and four links as the server-rendered and static pages (the same
 * markup lives in templates/seo_base.html and static/*.html). Plain anchors:
 * the targets are other surfaces and crawlers must be able to follow them.
 * Below 768px the links collapse into a menu button (React state here;
 * <details> on the static pages).
 */
const SiteHeader: React.FC = () => {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // A route change closes the menu.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [open]);

  return (
    <header
      ref={rootRef}
      data-testid="site-header"
      className="sticky top-0 z-40 w-full border-b border-slate-200 bg-white text-slate-800"
    >
      <div className="relative mx-auto flex min-h-[56px] max-w-6xl items-center justify-between gap-4 px-4 py-2 md:px-8">
        <a href="/" aria-label="AutoSafe home" className={`inline-flex min-h-[44px] items-center rounded-md ${focusRing}`}>
          <img src="/static/logo_clean.png" alt="AutoSafe" width={98} height={32} className="block h-8 w-auto" />
        </a>
        <nav aria-label="Main">
          <button
            ref={buttonRef}
            type="button"
            aria-expanded={open}
            aria-controls="site-nav-links"
            onClick={() => setOpen((value) => !value)}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-400 bg-white px-3.5 text-[0.95rem] font-semibold text-slate-800 hover:bg-slate-100 md:hidden ${focusRing}`}
          >
            <svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true" focusable="false">
              <path d="M0 1h18M0 7h18M0 13h18" stroke="currentColor" strokeWidth="2" />
            </svg>
            Menu
          </button>
          <ul
            id="site-nav-links"
            className={
              open
                ? 'absolute left-0 right-0 top-full m-0 flex list-none flex-col gap-0.5 border-b border-slate-200 bg-white px-4 pb-4 pt-2 shadow-lg md:static md:flex-row md:items-center md:gap-1 md:border-0 md:bg-transparent md:p-0 md:shadow-none'
                : 'm-0 hidden list-none p-0 md:flex md:items-center md:gap-1'
            }
          >
            {HEADER_LINKS.map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  aria-current={ariaCurrentFor(link.href, pathname)}
                  className={`${linkBase} aria-[current=page]:text-slate-900 aria-[current=page]:shadow-[inset_0_-3px_0_#0f172a] aria-[current=true]:text-slate-900`}
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  );
};

export default SiteHeader;
