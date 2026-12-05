import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useParams } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import App from '../App';
import { ReportApiError, mapErrorToMessage } from '../services/errorMessages';
import { fixtureExactHigh } from '../fixtures/reportResponses';
import { INVALID_REGISTRATION_MESSAGE } from './HeroForm';
import {
  __resetAcquisitionStateForTests,
  __setAcquisitionSinkForTests,
  type AcquisitionEvent,
} from '../utils/acquisitionEvents';

// Lookup funnel (SITE_SPEC_20261205): SEO handoff auto-submit, registration-only
// submit, example car route, lookup analytics. The network layer is mocked.
vi.mock('../services/reportApi', () => ({
  createReport: vi.fn(),
  getReport: vi.fn(),
}));
vi.mock('../services/autosafeApi', () => ({
  getPublicStats: vi.fn(),
}));
vi.mock('./ReportScreen', () => ({
  default: function ReportScreenProbe() {
    const { token } = useParams();
    const location = useLocation();
    return (
      <div data-testid="report-screen-probe">
        <span data-testid="probe-token">{token}</span>
        <span data-testid="probe-href">{location.pathname + location.search + location.hash}</span>
      </div>
    );
  },
}));

import { createReport, getReport } from '../services/reportApi';
import { getPublicStats } from '../services/autosafeApi';

type UmamiCall = [string, Record<string, unknown> | undefined];
let umamiCalls: UmamiCall[] = [];

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location-probe">{location.pathname + location.search + location.hash}</span>;
}

function renderApp(path: string, strict = false) {
  const tree = (
    <HelmetProvider>
      <MemoryRouter initialEntries={[path]}>
        <LocationProbe />
        <App />
      </MemoryRouter>
    </HelmetProvider>
  );
  return render(strict ? <React.StrictMode>{tree}</React.StrictMode> : tree);
}

const lookupCalls = () => umamiCalls.filter(([name]) => name.startsWith('lookup_'));

beforeEach(() => {
  sessionStorage.clear();
  umamiCalls = [];
  window.umami = {
    track: ((name: string, data?: Record<string, unknown>) => {
      if (typeof name === 'string') umamiCalls.push([name, data]);
    }) as NonNullable<typeof window.umami>['track'],
  };
  vi.mocked(getPublicStats).mockResolvedValue({ total_checks: 1, checks_this_month: 1, mot_records: '148M+' });
});

afterEach(() => {
  cleanup();
  delete window.umami;
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('SEO handoff auto-submit', () => {
  function seedHandoff(reg = 'AB12CDE', flag: string | null = '1') {
    sessionStorage.setItem('autosafe_pending_registration', reg);
    if (flag !== null) sessionStorage.setItem('autosafe_pending_autosubmit', flag);
  }

  it('auto-submits once, consumes both keys, never puts the plate in a URL, and lands on the report', async () => {
    vi.mocked(createReport).mockResolvedValue(fixtureExactHigh);
    seedHandoff();
    renderApp('/app');

    expect(await screen.findByTestId('report-screen-probe')).toBeInTheDocument();
    expect(createReport).toHaveBeenCalledTimes(1);
    expect(vi.mocked(createReport).mock.calls[0][0]).toBe('AB12CDE');
    expect(vi.mocked(createReport).mock.calls[0][1]).toBeNull();
    expect(sessionStorage.getItem('autosafe_pending_registration')).toBeNull();
    expect(sessionStorage.getItem('autosafe_pending_autosubmit')).toBeNull();
    const href = screen.getByTestId('location-probe').textContent ?? '';
    expect(href).toBe(`/app/report/${fixtureExactHigh.report_token}`);
    expect(href).not.toContain('AB12');
    expect(lookupCalls()).toEqual([
      ['lookup_submitted', { source_page: 'seo_handoff', is_example_car: false, has_postcode: false }],
    ]);
  });

  it('submits exactly once under React StrictMode', async () => {
    vi.mocked(createReport).mockResolvedValue(fixtureExactHigh);
    seedHandoff();
    renderApp('/app', true);

    expect(await screen.findByTestId('report-screen-probe')).toBeInTheDocument();
    expect(createReport).toHaveBeenCalledTimes(1);
  });

  it('is one-shot: a later mount with the keys already consumed does not submit', async () => {
    vi.mocked(createReport).mockResolvedValue(fixtureExactHigh);
    seedHandoff();
    const first = renderApp('/app');
    await screen.findByTestId('report-screen-probe');
    first.unmount();

    renderApp('/app');
    await screen.findByLabelText('Registration Number', { exact: false });
    expect(createReport).toHaveBeenCalledTimes(1);
  });

  it('on failure stays on /app with the plate pre-filled, the error visible and the not-found styling', async () => {
    vi.mocked(createReport).mockRejectedValue(
      new ReportApiError('vehicle_not_found', mapErrorToMessage('vehicle_not_found'), 404),
    );
    seedHandoff('ZZ99ZZZ');
    renderApp('/app');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(mapErrorToMessage('vehicle_not_found'));
    const input = screen.getByLabelText('Registration Number', { exact: false });
    expect(input).toHaveValue('ZZ99ZZZ');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input.className).not.toContain('border-green-300');
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/app');
    expect(screen.queryByTestId('report-screen-probe')).not.toBeInTheDocument();
    expect(lookupCalls()).toEqual([
      ['lookup_submitted', { source_page: 'seo_handoff', is_example_car: false, has_postcode: false }],
      ['lookup_failed', { error_code: 'vehicle_not_found' }],
    ]);
  });

  it('only pre-fills (no submit) when the flag is absent, and drops an invalid plate', async () => {
    seedHandoff('AB12CDE', null);
    const { unmount } = renderApp('/app');
    expect(await screen.findByLabelText('Registration Number', { exact: false })).toHaveValue('AB12CDE');
    expect(createReport).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('autosafe_pending_registration')).toBeNull();
    unmount();

    seedHandoff('A-B!', '1');
    renderApp('/app');
    expect(await screen.findByLabelText('Registration Number', { exact: false })).toHaveValue('');
    expect(createReport).not.toHaveBeenCalled();
    expect(sessionStorage.getItem('autosafe_pending_autosubmit')).toBeNull();
  });

  it('ignores a legacy ?reg=&auto=1 URL', async () => {
    renderApp('/app?reg=AB12CDE&auto=1');
    expect(await screen.findByLabelText('Registration Number', { exact: false })).toHaveValue('');
    expect(createReport).not.toHaveBeenCalled();
  });
});

describe('registration-only submit and lookup analytics', () => {
  it('submits with no postcode and reports source_page home for /', async () => {
    const user = userEvent.setup();
    vi.mocked(createReport).mockResolvedValue(fixtureExactHigh);
    renderApp('/');

    await user.type(screen.getByLabelText('Registration Number', { exact: false }), 'AB12CDE');
    await user.click(screen.getByRole('button', { name: /check this car/i }));
    await screen.findByTestId('report-screen-probe');

    expect(vi.mocked(createReport).mock.calls[0][1]).toBeNull();
    expect(lookupCalls()).toEqual([
      ['lookup_submitted', { source_page: 'home', is_example_car: false, has_postcode: false }],
    ]);
  });

  it('shows the helper and emits lookup_failed invalid_format without calling the API', async () => {
    const user = userEvent.setup();
    renderApp('/app');

    await user.click(screen.getByRole('button', { name: /check this car/i }));

    expect(screen.getByText(INVALID_REGISTRATION_MESSAGE)).toBeInTheDocument();
    expect(createReport).not.toHaveBeenCalled();
    expect(lookupCalls()).toEqual([['lookup_failed', { error_code: 'invalid_format' }]]);
  });

  it.each([
    ['dvsa_unavailable', 'server_error'],
    ['network_error', 'server_error'],
    ['invalid_registration', 'invalid_format'],
    ['vehicle_not_found', 'vehicle_not_found'],
  ] as const)('maps API error %s to %s', async (code, expected) => {
    const user = userEvent.setup();
    vi.mocked(createReport).mockRejectedValue(new ReportApiError(code, mapErrorToMessage(code), 500));
    renderApp('/app');

    await user.type(screen.getByLabelText('Registration Number', { exact: false }), 'AB12CDE');
    await user.click(screen.getByRole('button', { name: /check this car/i }));
    await screen.findByRole('alert');

    expect(lookupCalls().at(-1)).toEqual(['lookup_failed', { error_code: expected }]);
  });

  it('never puts the plate, a postcode or a token in any lookup event payload', async () => {
    const user = userEvent.setup();
    vi.mocked(createReport).mockResolvedValue(fixtureExactHigh);
    renderApp('/app');

    await user.type(screen.getByLabelText('Registration Number', { exact: false }), 'AB12CDE');
    await user.click(screen.getByRole('button', { name: /check this car/i }));
    await screen.findByTestId('report-screen-probe');

    const json = JSON.stringify(umamiCalls);
    expect(json).not.toContain('AB12');
    expect(json).not.toContain(fixtureExactHigh.report_token as string);
    for (const [, data] of lookupCalls()) {
      expect(Object.keys(data ?? {}).every((k) => ['source_page', 'is_example_car', 'has_postcode', 'error_code'].includes(k))).toBe(true);
    }
  });
});

describe('example car route', () => {
  let events: AcquisitionEvent[] = [];

  beforeEach(() => {
    __resetAcquisitionStateForTests();
    events = [];
    __setAcquisitionSinkForTests({ emit: (e) => { events.push(e); } });
  });
  afterEach(() => __resetAcquisitionStateForTests());

  it('the link navigates to /app/example and records is_example_car without a lookup', async () => {
    const user = userEvent.setup();
    renderApp('/app');

    await user.click(screen.getByRole('link', { name: 'Try an example car' }));

    expect(await screen.findByTestId('example-badge')).toHaveTextContent('Example report — not a real vehicle');
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/app/example');
    expect(createReport).not.toHaveBeenCalled();
    expect(lookupCalls()).toEqual([
      ['lookup_submitted', { source_page: 'app', is_example_car: true, has_postcode: false }],
    ]);
  });

  it('renders the report UI with no fetch, no storage write, no API call and no acquisition events', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    renderApp('/app/example');

    expect(await screen.findByTestId('example-badge')).toBeInTheDocument();
    expect(screen.getByTestId('vehicle-prediction-result')).toBeInTheDocument();
    expect(screen.getByText('Check these first')).toBeInTheDocument();
    expect(screen.getByText(/Registration hidden in this example/)).toBeInTheDocument();
    expect(screen.queryByText(/ZZ99\s?ZZZ/)).not.toBeInTheDocument();
    expect(screen.queryByText('Email me this report')).not.toBeInTheDocument();
    expect(screen.queryByText('Share on WhatsApp')).not.toBeInTheDocument();

    await waitFor(() => expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow'));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(createReport).not.toHaveBeenCalled();
    expect(getReport).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 20)); // let any deferred acknowledgement fire
    expect(events).toEqual([]);
    expect(umamiCalls.map(([n]) => n)).not.toContain('report_viewed');
  });

  it('reminder and garage buttons submit nothing and point to Check your own car', async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    renderApp('/app/example');
    await screen.findByTestId('example-badge');

    await user.click(screen.getByRole('button', { name: /find a local garage/i }));
    expect(screen.getByTestId('example-action-notice')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /set an mot reminder/i }));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('example-check-own-car'));
    expect(await screen.findByLabelText('Registration Number', { exact: false })).toBeInTheDocument();
    expect(screen.getByTestId('location-probe')).toHaveTextContent('/');
  });
});
