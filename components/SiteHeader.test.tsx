import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import SiteHeader from './SiteHeader';
import App from '../App';
import { getPublicStats } from '../services/autosafeApi';
import { HEADER_LINKS } from '../utils/siteNav';

vi.mock('../services/reportApi', () => ({ createReport: vi.fn(), getReport: vi.fn() }));
vi.mock('../services/autosafeApi', () => ({ getPublicStats: vi.fn() }));
vi.mock('../utils/analytics', () => ({
  trackConversion: vi.fn(),
  trackFunnel: vi.fn(),
  trackPageView: vi.fn(),
  trackReportView: vi.fn(),
}));
vi.mock('./ReportScreen', () => ({ default: () => <div data-testid="report-screen-probe" /> }));

function Navigator() {
  const navigate = useNavigate();
  return <button onClick={() => navigate('/app/example')}>go-example</button>;
}

function renderHeader(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SiteHeader />
      <Navigator />
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.mocked(getPublicStats).mockResolvedValue({ total_checks: 1, checks_this_month: 1, mot_records: '148M+' });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('SiteHeader', () => {
  it('has a labelled nav landmark with the logo and the four links as plain anchors', () => {
    renderHeader();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual(
      HEADER_LINKS.map((l) => [l.label, l.href])
    );
    expect(HEADER_LINKS.map((l) => l.href)).toEqual(['/', '/mot-check/', '/guides/', '/business']);
    const logo = screen.getByRole('link', { name: 'AutoSafe home' });
    expect(logo).toHaveAttribute('href', '/');
  });

  it.each([
    ['/', 'Check a car', 'page'],
    ['/app', 'Check a car', 'page'],
    ['/app/report/abc', 'Check a car', 'true'],
    ['/app/example', 'Check a car', 'true'],
    ['/app/guides/mot-checklist', 'MOT guides', 'true'],
  ])('at %s marks "%s" with aria-current=%s and no other link', (path, label, value) => {
    renderHeader(path);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    const marked = within(nav).getAllByRole('link').filter((a) => a.hasAttribute('aria-current'));
    expect(marked.map((a) => [a.textContent, a.getAttribute('aria-current')])).toEqual([[label, value]]);
  });

  it('collapses behind a menu button with aria-expanded and aria-controls', async () => {
    renderHeader();
    const button = screen.getByRole('button', { name: 'Menu' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    const controlled = button.getAttribute('aria-controls') as string;
    expect(document.getElementById(controlled)).toBeInTheDocument();
    expect(document.getElementById(controlled)?.className).toContain('hidden');
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(controlled)?.className).not.toContain('hidden');
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes on Escape and returns focus to the button', async () => {
    renderHeader();
    const button = screen.getByRole('button', { name: 'Menu' });
    await userEvent.click(button);
    await userEvent.tab();
    await userEvent.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
  });

  it('closes on a click outside and when the route changes', async () => {
    renderHeader();
    const button = screen.getByRole('button', { name: 'Menu' });
    await userEvent.click(button);
    await userEvent.click(document.body);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(screen.getByText('go-example'));
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('App: one header on every SPA route', () => {
  it.each([['/'], ['/app'], ['/app/example'], ['/app/report/tok123'], ['/app/guides/mot-checklist']])(
    'renders exactly one header, one Main navigation and no per-page logo header at %s',
    async (path) => {
      render(
        <HelmetProvider>
          <MemoryRouter initialEntries={[path]}>
            <App />
          </MemoryRouter>
        </HelmetProvider>
      );
      expect(await screen.findAllByTestId('site-header')).toHaveLength(1);
      expect(screen.getAllByRole('navigation', { name: 'Main' })).toHaveLength(1);
      expect(screen.queryByRole('navigation', { name: 'Main navigation' })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'AutoSafe - Return to home' })).not.toBeInTheDocument();
      // exactly one "AutoSafe" logo link across the page
      expect(screen.getAllByRole('link', { name: 'AutoSafe home' })).toHaveLength(1);
    }
  );
});
