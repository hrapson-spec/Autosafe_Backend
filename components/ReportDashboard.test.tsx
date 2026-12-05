import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  fixtureExactHigh,
  fixtureModelAverageLow,
  fixtureUnavailableDegraded,
  fixtureVehiclePrediction,
} from '../fixtures/reportResponses';
import {
  submitGarageLead,
  submitReportEmail,
} from '../services/autosafeApi';
import { trackFunnel } from '../utils/analytics';
import { buildScopeDisclosure, sampleSizeBadge } from './ReportCopy';
import ReportDashboard from './ReportDashboard';
import { STICKY_CTA_PAGE_PADDING_CLASS } from './StickyCta';

vi.mock('../services/autosafeApi', () => ({
  submitReportEmail: vi.fn().mockResolvedValue({ success: true }),
  submitGarageLead: vi.fn().mockResolvedValue({ success: true, lead_id: 'lead_1', message: 'ok' }),
  submitMotReminder: vi.fn().mockResolvedValue({ success: true, message: 'ok' }),
}));

vi.mock('../utils/analytics', () => ({
  trackConversion: vi.fn(),
  trackFunnel: vi.fn(),
}));

const EXPERIMENTS_KEY = 'autosafe_experiments';
const submitGarageLeadMock = vi.mocked(submitGarageLead);
const submitReportEmailMock = vi.mocked(submitReportEmail);
const trackFunnelMock = vi.mocked(trackFunnel);

function stubClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
    writable: true,
  });
  return writeText;
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    value: vi.fn(),
    configurable: true,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ReportDashboard final layout', () => {
  it('shows the honest comparison result while keeping methodology collapsed', async () => {
    const user = userEvent.setup();

    render(<ReportDashboard report={fixtureExactHigh} postcode="SW1A 1AA" onReset={vi.fn()} />);

    expect(screen.getByTestId('comparison-result')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'This result isn’t a prediction for AB12 CDE' })
    ).toBeInTheDocument();
    expect(screen.queryByTestId('vehicle-prediction-result')).not.toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'Vehicle report' })).toBeInTheDocument();
    // The home link lives in the App-level SiteHeader, not in the dashboard.
    expect(screen.queryByRole('link', { name: 'AutoSafe home' })).not.toBeInTheDocument();
    expect(
      screen.getByText('2021 TESTMAKE TESTMODEL · AB12 CDE · 62,411 miles (last recorded MOT mileage)')
    ).toBeInTheDocument();
    expect(screen.getByText('Last recorded MOT mileage: 62,411 miles on 18 Apr 2026')).toBeInTheDocument();

    expect(screen.queryByRole('heading', { name: 'Evidence Quality' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Evidence Summary' })).not.toBeInTheDocument();
    expect(screen.queryByText('Population average')).not.toBeInTheDocument();
    expect(screen.queryByText(/Based on 148M\+ recorded DVSA MOT tests/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Comparable-Vehicle Cost Context/i)).not.toBeInTheDocument();

    const result = screen.getByTestId('comparison-result');
    expect(within(result).queryByText(/1,842 recorded MOT tests/i)).not.toBeInTheDocument();
    expect(within(result).queryByText(/18%|9%|7%/)).not.toBeInTheDocument();

    const methodologySummary = screen.getByText('How this result was calculated');
    const methodology = methodologySummary.closest('details');
    expect(methodology).not.toBeNull();
    expect(methodology).not.toHaveAttribute('open');
    expect(
      within(methodology as HTMLDetailsElement).getByText(buildScopeDisclosure(fixtureExactHigh), { exact: true })
    ).not.toBeVisible();
    expect(
      within(methodology as HTMLDetailsElement).getByText(sampleSizeBadge(fixtureExactHigh), { exact: true })
    ).not.toBeVisible();

    await user.click(methodologySummary);

    expect(methodology).toHaveAttribute('open');
    expect(
      within(methodology as HTMLDetailsElement).getByText(buildScopeDisclosure(fixtureExactHigh), { exact: true })
    ).toBeVisible();
    expect(
      within(methodology as HTMLDetailsElement).getByText(sampleSizeBadge(fixtureExactHigh), { exact: true })
    ).toBeVisible();
    await waitFor(() => expect(trackFunnelMock).toHaveBeenCalledWith('accordion_opened'));
  });

  it('renders prediction copy only for the explicit vehicle-prediction contract state', () => {
    render(<ReportDashboard report={fixtureVehiclePrediction} onReset={vi.fn()} />);

    expect(screen.getByTestId('vehicle-prediction-result')).toBeInTheDocument();
    // The registration moved from an in-card eyebrow to the header identity line.
    expect(screen.queryByText('AutoSafe prediction for AB12 CDE')).not.toBeInTheDocument();
    expect(screen.getByText(/AB12 CDE/)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Your car’s predicted chance of failing its next MOT' })
    ).toBeInTheDocument();
    expect(screen.queryByTestId('comparison-result')).not.toBeInTheDocument();
  });

  it('methodology for a prediction discloses the vehicle-history basis with no cohort sample sizes', () => {
    const { container } = render(
      <ReportDashboard report={fixtureVehiclePrediction} onReset={vi.fn()} />
    );

    const methodology = screen.getByText('How this result was calculated').closest('details');
    expect(methodology).not.toBeNull();
    const scoped = within(methodology as HTMLDetailsElement);
    expect(
      scoped.getByText(buildScopeDisclosure(fixtureVehiclePrediction), { exact: true })
    ).toBeInTheDocument();
    expect(scoped.getByText('Vehicle-specific result', { exact: true })).toBeInTheDocument();
    const methodologyText = (methodology as HTMLDetailsElement).textContent ?? '';
    expect(methodologyText).not.toMatch(/\d+ tests/);
    expect(methodologyText).not.toMatch(/comparison uses/);
    expect(container.textContent).not.toMatch(/recorded MOT failure rate of/);
  });

  it('preserves sharing and reset without exposing the postcode', async () => {
    const user = userEvent.setup();
    const writeText = stubClipboard();
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const onReset = vi.fn();

    const { container } = render(
      <ReportDashboard report={fixtureExactHigh} postcode="SW1A 1AA" onReset={onReset} />
    );

    expect(screen.getByText('Share report')).toBeInTheDocument();
    expect(screen.getByText('Anyone with the link can view this report.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /copy report link/i }));
    expect(writeText).toHaveBeenCalledWith(fixtureExactHigh.share_url);

    await user.click(screen.getByRole('button', { name: /share on whatsapp/i }));
    expect(openSpy).toHaveBeenCalledTimes(1);
    const [whatsAppUrl] = openSpy.mock.calls[0] as [string];
    expect(whatsAppUrl).toContain(encodeURIComponent(fixtureExactHigh.share_url as string));

    await user.click(screen.getByRole('button', { name: /check another vehicle/i }));
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(container.innerHTML).not.toContain('SW1A 1AA');
    expect(whatsAppUrl.toUpperCase()).not.toContain('SW1A');
  });

  it('keeps the degraded demo banner and honest disabled-share state', () => {
    render(<ReportDashboard report={fixtureUnavailableDegraded} onReset={vi.fn()} />);

    expect(screen.getByTestId('demo-banner')).toHaveTextContent(
      'Demonstration data — not a real vehicle lookup.'
    );
    expect(screen.getByTestId('comparison-result')).toBeInTheDocument();

    const shareButtons = screen.getAllByRole('button', {
      name: /sharing isn't available for this report/i,
    });
    expect(shareButtons).toHaveLength(2);
    shareButtons.forEach((button) => expect(button).toBeDisabled());
    expect(screen.getByText("Sharing isn't available for this report")).toBeInTheDocument();
  });

  it('focuses the first email input and keeps the inactive sticky action out of the accessibility tree', async () => {
    const user = userEvent.setup();
    render(<ReportDashboard report={fixtureModelAverageLow} onReset={vi.fn()} />);

    const emailInputs = screen.getAllByPlaceholderText('your@email.com');
    expect(emailInputs).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: 'Set an MOT reminder' }));
    expect(emailInputs[0]).toHaveFocus();
    expect(
      screen.queryByRole('button', { name: 'Get this report & reminders' })
    ).not.toBeInTheDocument();
    expect(trackFunnelMock.mock.calls.filter(([event]) => event === 'sticky_cta_clicked')).toHaveLength(0);
  });

  it('opens the garage modal, tracks the action once, and keeps a visible success confirmation', async () => {
    const user = userEvent.setup();
    render(
      <ReportDashboard report={fixtureExactHigh} postcode="SW1A 1AA" onReset={vi.fn()} />
    );

    await user.click(screen.getByRole('button', { name: 'Find a local garage' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(trackFunnelMock.mock.calls.filter(([event]) => event === 'garage_cta_clicked')).toHaveLength(1);

    await new Promise((resolve) => setTimeout(resolve, 150));
    await user.type(screen.getByLabelText(/^email/i), 'driver@example.com');
    await user.click(screen.getByText(/I agree AutoSafe may share my details/i));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: /find garages near me|find a local garage|book a pre-mot check/i,
      })
    );

    await waitFor(() => expect(submitGarageLeadMock).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Request received')).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('lets the email-report input row shrink inside its flex parent (768px overflow regression)', () => {
    // SITE_SPEC QA F6: the "Send" row overflowed the page by 49px at 768px. jsdom does no layout,
    // so the class contract is pinned here; the pixel check is e2e/consent-layout.spec.ts.
    render(<ReportDashboard report={fixtureExactHigh} onReset={vi.fn()} />);
    const row = within(screen.getByText('Email me this report').closest('form') as HTMLFormElement)
      .getByPlaceholderText('your@email.com').parentElement!;
    expect(row).toHaveClass('min-w-0', 'max-w-full', 'flex-grow');
  });

  it('submits the email report but filters a retired results-page assignment from metadata', async () => {
    const user = userEvent.setup();
    localStorage.setItem(EXPERIMENTS_KEY, JSON.stringify({ results_page_v1: 'treatment' }));
    render(<ReportDashboard report={fixtureExactHigh} onReset={vi.fn()} />);

    const emailReportLabel = screen.getByText('Email me this report');
    const emailReportForm = emailReportLabel.closest('form');
    expect(emailReportForm).not.toBeNull();

    await user.type(
      within(emailReportForm as HTMLFormElement).getByPlaceholderText('your@email.com'),
      'owner@example.com'
    );
    await user.click(within(emailReportForm as HTMLFormElement).getByRole('button', { name: 'Send' }));

    await waitFor(() => expect(submitReportEmailMock).toHaveBeenCalledTimes(1));
    expect(submitReportEmailMock.mock.calls[0][0]).not.toHaveProperty('experiment_variant');
    expect(await screen.findByText('Report sent! Check your inbox.')).toBeVisible();
  });

  it('emails rank labels for components, never a per-component percentage (R4)', async () => {
    const user = userEvent.setup();
    render(<ReportDashboard report={fixtureVehiclePrediction} onReset={vi.fn()} />);
    const form = screen.getByText('Email me this report').closest('form') as HTMLFormElement;
    await user.type(within(form).getByPlaceholderText('your@email.com'), 'owner@example.com');
    await user.click(within(form).getByRole('button', { name: 'Send' }));

    await waitFor(() => expect(submitReportEmailMock).toHaveBeenCalledTimes(1));
    const payload = submitReportEmailMock.mock.calls[0][0];
    expect(payload.common_faults.map((f) => f.risk_level)).toEqual([
      'Top priority',
      'Worth checking',
      'Worth checking',
    ]);
    expect(JSON.stringify(payload.common_faults)).not.toContain('%');
    expect(payload.repair_cost_min).toBe(180);
    expect(payload.repair_cost_max).toBe(460);
  });

  it('does not emit analytics events that belonged to the retired experiment branches', () => {
    render(<ReportDashboard report={fixtureExactHigh} onReset={vi.fn()} />);

    const eventNames = trackFunnelMock.mock.calls.map(([event]) => event);
    expect(eventNames).not.toContain('recommendation_viewed');
    expect(eventNames).not.toContain('motivator_card_viewed');
    expect(eventNames).not.toContain('secondary_cta_clicked');
  });
});

describe('ReportDashboard component quotes and analytics', () => {
  it('opens the garage modal pre-tagged with the chosen component and emits a plate-free event', async () => {
    const user = userEvent.setup();
    render(<ReportDashboard report={fixtureVehiclePrediction} onReset={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: /^Tyres/ }));
    await user.click(screen.getByRole('button', { name: 'Get quotes for Tyres' }));

    const dialog = screen.getByRole('dialog', { name: 'Get matched with a garage' });
    expect(dialog).toBeInTheDocument();
    expect(trackFunnelMock).toHaveBeenCalledWith('garage_modal_opened', {
      trigger_source: 'component_row',
      category: 'tyres',
    });
    expect(trackFunnelMock).toHaveBeenCalledWith('risk_category_expanded', { category: 'tyres', rank: 2 });
    expect(JSON.stringify(trackFunnelMock.mock.calls)).not.toMatch(/AB12|postcode|token|%/i);
  });

  it('tags the hero garage button as source hero with a general category', async () => {
    const user = userEvent.setup();
    render(<ReportDashboard report={fixtureVehiclePrediction} onReset={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: 'Find a local garage' }));
    expect(trackFunnelMock).toHaveBeenCalledWith('garage_modal_opened', {
      trigger_source: 'hero',
      category: 'general',
    });
  });

  it('reserves bottom space for the mobile sticky bar', () => {
    const { container } = render(<ReportDashboard report={fixtureVehiclePrediction} onReset={vi.fn()} />);
    const page = container.firstElementChild as HTMLElement;
    expect(page.className).toContain(STICKY_CTA_PAGE_PADDING_CLASS);
  });
});
