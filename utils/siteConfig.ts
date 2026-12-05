/** Site-wide public constants. One place to change the public contact address
 * once a branded mailbox exists (RULING R6: autosafe.one has no MX record, so
 * the confirmed Gmail address stays until then). Server-rendered pages read the
 * same value from the `contact_email` Jinja global in seo_pages.py. Static
 * HTML files cannot import this and keep the literal address; the unit test in
 * utils/siteConfig.test.ts and tests/test_wp3_copy_legal.py pin the list. */
export const CONTACT_EMAIL = 'autosafehq@gmail.com';

export const CONTACT_MAILTO = `mailto:${CONTACT_EMAIL}`;

export const OGL_URL = 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/';
