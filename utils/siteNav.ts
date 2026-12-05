/** Shared navigation lists for the React header and footer. The server-rendered
 * pages (templates/seo_base.html) and the static pages carry the same labels
 * and targets; tests/test_wp6_nav.py pins all three surfaces against these
 * values. All targets are plain anchors so crawlers follow them. */
export interface NavLink {
  label: string;
  href: string;
}

export const HEADER_LINKS: readonly NavLink[] = [
  { label: 'Check a car', href: '/' },
  { label: 'Car reliability', href: '/mot-check/' },
  { label: 'MOT guides', href: '/guides/' },
  { label: 'For business', href: '/business' },
];

export const FOOTER_TOOLS: readonly NavLink[] = [
  { label: 'Check a car', href: '/' },
  { label: 'Car make & model data', href: '/mot-check/' },
  { label: 'Methodology', href: '/will-my-car-pass-mot/' },
  { label: 'For business & API', href: '/business' },
];

export const FOOTER_GUIDES: readonly NavLink[] = [
  { label: '10-minute MOT checklist', href: '/guides/mot-checklist' },
  { label: 'Common MOT failures', href: '/guides/common-mot-failures' },
  { label: 'MOT rules 2026', href: '/guides/mot-rules-2026' },
  { label: 'MOT cost guide', href: '/guides/mot-cost' },
];

/** aria-current value for a header link: "page" on an exact match, "true" for a
 * page inside that link's section, otherwise none. The home link covers the
 * app routes (/, /app, /app/report/..., /app/example). */
export function ariaCurrentFor(href: string, pathname: string): 'page' | 'true' | undefined {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (href === '/') {
    if (path === '/' || path === '/app') return 'page';
    return path.startsWith('/app/') && !path.startsWith('/app/guides') ? 'true' : undefined;
  }
  if (href === '/guides/') {
    return path.startsWith('/app/guides') ? 'true' : undefined;
  }
  return undefined;
}
