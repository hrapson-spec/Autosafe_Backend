import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import SiteFooter from './SiteFooter';
import { CONTACT_EMAIL } from '../utils/siteConfig';
import { FOOTER_GUIDES, FOOTER_TOOLS } from '../utils/siteNav';

function renderFooter(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SiteFooter />
    </MemoryRouter>
  );
}

afterEach(() => {
  cleanup();
  delete window.autosafeMeasurement;
});

describe('SiteFooter', () => {
  it('carries the OGL v3.0 / DVSA attribution with a licence link', () => {
    renderFooter();
    const footer = screen.getByTestId('site-footer');
    expect(footer.textContent).toContain(
      'Contains public sector information licensed under the Open Government Licence v3.0. Data from DVSA.'
    );
    const ogl = screen.getByRole('link', { name: 'Open Government Licence v3.0' });
    expect(ogl).toHaveAttribute('href', expect.stringContaining('nationalarchives.gov.uk/doc/open-government-licence/version/3/'));
  });

  it('links the canonical static legal pages as plain anchors and the contact address from siteConfig', () => {
    renderFooter();
    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
    expect(screen.getByRole('link', { name: 'Contact' })).toHaveAttribute('href', `mailto:${CONTACT_EMAIL}`);
  });

  it('opens the existing measurement switch from "Measurement choices" when the script is loaded', async () => {
    const openControl = vi.fn();
    window.autosafeMeasurement = { getContext: () => null, isOff: () => false, setOff: vi.fn(), openControl };
    renderFooter();
    await userEvent.click(screen.getByRole('link', { name: 'Measurement choices' }));
    expect(openControl).toHaveBeenCalledTimes(1);
  });

  it('falls back to the privacy notice section when the measurement script is absent', () => {
    renderFooter();
    expect(screen.getByRole('link', { name: 'Measurement choices' })).toHaveAttribute(
      'href',
      '/privacy#website-measurement'
    );
  });

  it('has three labelled columns: Tools, Popular guides, Legal & contact', () => {
    renderFooter();
    const footer = screen.getByTestId('site-footer');
    const nav = within(footer).getByRole('navigation', { name: 'Footer' });
    const lists = within(nav).getAllByRole('list');
    expect(lists.map((l) => l.getAttribute('aria-labelledby'))).toHaveLength(3);
    const columns = lists.map((list) => {
      const title = document.getElementById(list.getAttribute('aria-labelledby') as string)?.textContent;
      const links = within(list).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);
      return [title, links];
    });
    expect(columns).toEqual([
      ['Tools', FOOTER_TOOLS.map((l) => [l.label, l.href])],
      ['Popular guides', FOOTER_GUIDES.map((l) => [l.label, l.href])],
      [
        'Legal & contact',
        [
          ['Terms', '/terms'],
          ['Privacy', '/privacy'],
          ['Contact', `mailto:${CONTACT_EMAIL}`],
          ['Measurement choices', '/privacy#website-measurement'],
        ],
      ],
    ]);
    expect(FOOTER_TOOLS.map((l) => l.href)).toEqual(['/', '/mot-check/', '/will-my-car-pass-mot/', '/business']);
    expect(FOOTER_GUIDES.map((l) => l.href)).toEqual([
      '/guides/mot-checklist',
      '/guides/common-mot-failures',
      '/guides/mot-rules-2026',
      '/guides/mot-cost',
    ]);
  });

  it('keeps clear of the fixed bottom bar only on report routes', () => {
    const { unmount } = renderFooter('/app/report/abc');
    expect(screen.getByTestId('site-footer').className).toContain('pb-28');
    unmount();
    renderFooter('/app');
    expect(screen.getByTestId('site-footer').className).not.toContain('pb-28');
  });
});
