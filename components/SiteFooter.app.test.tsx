import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import App from '../App';
import { getPublicStats } from '../services/autosafeApi';

vi.mock('../services/reportApi', () => ({ createReport: vi.fn(), getReport: vi.fn() }));
vi.mock('../services/autosafeApi', () => ({ getPublicStats: vi.fn() }));
vi.mock('../utils/analytics', () => ({
  trackConversion: vi.fn(),
  trackFunnel: vi.fn(),
  trackPageView: vi.fn(),
  trackReportView: vi.fn(),
}));
vi.mock('./ReportScreen', () => ({ default: () => <div data-testid="report-screen-probe" /> }));

function renderApp(path: string) {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </HelmetProvider>
  );
}

const originalLocation = window.location;

beforeEach(() => {
  sessionStorage.clear();
  vi.mocked(getPublicStats).mockResolvedValue({ total_checks: 1, checks_this_month: 1, mot_records: '148M+' });
});

afterEach(() => {
  cleanup();
  Object.defineProperty(window, 'location', { value: originalLocation, writable: true, configurable: true });
  vi.clearAllMocks();
});

describe('App: one footer on every route (OGL attribution + legal links)', () => {
  it.each([['/'], ['/app'], ['/app/report/tok123']])('renders exactly one footer at %s', async (path) => {
    renderApp(path);
    expect(await screen.findAllByTestId('site-footer')).toHaveLength(1);
    expect(screen.getByTestId('site-footer').textContent).toContain('Open Government Licence v3.0');
    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
  });

  it('keeps the footer on the report route when the report screen renders', async () => {
    renderApp('/app/report/tok123');
    expect(await screen.findByTestId('report-screen-probe')).toBeInTheDocument();
    expect(screen.getByTestId('site-footer')).toBeInTheDocument();
  });

  it('the old React legal routes redirect to the canonical static pages', async () => {
    const replace = vi.fn();
    Object.defineProperty(window, 'location', { value: { ...originalLocation, replace }, writable: true, configurable: true });
    renderApp('/app/terms');
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/terms'));
    cleanup();
    replace.mockClear();
    renderApp('/app/privacy');
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/privacy'));
  });

  it('the home page no longer carries its own inline footer links', async () => {
    renderApp('/');
    await screen.findByRole('heading', { level: 1 });
    expect(screen.getAllByRole('link', { name: 'Terms' })).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'Feedback' })).not.toBeInTheDocument();
  });
});
