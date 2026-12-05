import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { EXAMPLE_REPORT } from '../fixtures/exampleReport';
import { fixtureModelAverageLow } from '../fixtures/reportResponses';
import type { MotHistoryV2, ReportV2 } from '../types';
import { trackFunnel } from '../utils/analytics';
import { BuyerMonetisationSlot } from './BuyerOfferPanel';
import {
  BUYER_PARTNER_CTA,
  BUYER_REPORT_COST_CAPTION,
  NO_MOT_TESTS_QUESTION,
  buildSellerQuestionsText,
  readIntentFromLocation,
} from './buyerMode';
import ExampleReport from './ExampleReport';
import ReportResult from './ReportResult';

vi.mock('../utils/analytics', () => ({ trackConversion: vi.fn(), trackFunnel: vi.fn() }));
const trackFunnelMock = vi.mocked(trackFunnel);

const thaw = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const renderResult = (report: ReportV2 = thaw(EXAMPLE_REPORT)) =>
  render(<ReportResult report={report} onReminder={vi.fn()} onGarage={vi.fn()} />);

function stubClipboard(impl?: (text: string) => Promise<void>) {
  const writeText = vi.fn<(text: string) => Promise<void>>(impl ?? (() => Promise.resolve()));
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true, writable: true });
  return writeText;
}

beforeEach(() => {
  vi.clearAllMocks();
  window.history.replaceState({ keep: 1 }, '', '/app/report/abc?foo=1#top');
});
afterEach(() => {
  cleanup();
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true, writable: true });
});

describe('intent toggle and deep link', () => {
  it('defaults to owner mode with the Prepare callout and no buyer panel', () => {
    renderResult();
    const owner = screen.getByRole('radio', { name: 'I own this car' });
    expect(owner).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: 'Thinking of buying it' })).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText(/Prepare from/)).toBeInTheDocument();
    expect(screen.queryByTestId('buyer-offer-panel')).toBeNull();
  });

  it('?intent=buyer selects buyer mode on load and replaces the Prepare callout', () => {
    window.history.replaceState({}, '', '/app/report/abc?intent=buyer');
    expect(readIntentFromLocation()).toBe('buyer');
    renderResult();
    expect(screen.getByRole('radio', { name: 'Thinking of buying it' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('heading', { name: 'What to factor into your offer' })).toBeInTheDocument();
    expect(screen.queryByText(/Prepare from/)).toBeNull();
  });

  it('?intent=buyer also works on /app/example', () => {
    window.history.replaceState({}, '', '/app/example?intent=buyer');
    render(
      <HelmetProvider>
        <MemoryRouter>
          <ExampleReport />
        </MemoryRouter>
      </HelmetProvider>,
    );
    expect(screen.getByTestId('buyer-offer-panel')).toBeInTheDocument();
  });

  it('toggling switches the panel, rewrites only the intent param and tracks the change', async () => {
    const user = userEvent.setup();
    renderResult();
    await user.click(screen.getByRole('radio', { name: 'Thinking of buying it' }));
    expect(screen.getByTestId('buyer-offer-panel')).toBeInTheDocument();
    expect(window.location.pathname).toBe('/app/report/abc');
    expect(window.location.search).toBe('?foo=1&intent=buyer');
    expect(window.location.hash).toBe('#top');
    expect(window.history.state).toEqual({ keep: 1 });
    expect(trackFunnelMock).toHaveBeenCalledWith('intent_mode_toggled', { from_mode: 'owner', to_mode: 'buyer' });

    await user.click(screen.getByRole('radio', { name: 'I own this car' }));
    expect(screen.queryByTestId('buyer-offer-panel')).toBeNull();
    expect(window.location.search).toBe('?foo=1');
    expect(trackFunnelMock).toHaveBeenLastCalledWith('intent_mode_toggled', { from_mode: 'buyer', to_mode: 'owner' });
    // Re-selecting the current mode is not a toggle.
    const calls = trackFunnelMock.mock.calls.length;
    await user.click(screen.getByRole('radio', { name: 'I own this car' }));
    expect(trackFunnelMock.mock.calls.length).toBe(calls);
  });

  it('is a keyboard-operable radiogroup: roving tabindex, arrows, Home and End', async () => {
    const user = userEvent.setup();
    renderResult();
    const owner = screen.getByRole('radio', { name: 'I own this car' });
    const buyer = screen.getByRole('radio', { name: 'Thinking of buying it' });
    expect(screen.getByRole('radiogroup')).toBeInTheDocument();
    expect(owner).toHaveAttribute('tabindex', '0');
    expect(buyer).toHaveAttribute('tabindex', '-1');

    owner.focus();
    await user.keyboard('{ArrowRight}');
    expect(buyer).toHaveFocus();
    expect(buyer).toHaveAttribute('aria-checked', 'true');
    expect(buyer).toHaveAttribute('tabindex', '0');
    expect(screen.getByTestId('buyer-offer-panel')).toBeInTheDocument();
    await user.keyboard('{ArrowRight}');
    expect(owner).toHaveFocus();
    expect(owner).toHaveAttribute('aria-checked', 'true');
    await user.keyboard('{End}');
    expect(buyer).toHaveFocus();
    await user.keyboard('{Home}');
    expect(owner).toHaveFocus();
    await user.keyboard('{ArrowLeft}');
    expect(buyer).toHaveAttribute('aria-checked', 'true');
  });
});

describe('buyer panel content', () => {
  const openBuyer = async () => {
    window.history.replaceState({}, '', '/app/report/abc?intent=buyer');
    renderResult();
    return screen.getByTestId('buyer-offer-panel');
  };

  it('shows the R5-labelled exposure, seller questions, advisories and an inspection recommendation', async () => {
    const panel = await openBuyer();
    expect(panel).toHaveTextContent('Indicative repair exposure');
    expect(panel).toHaveTextContent('£150–£390');
    expect(panel).toHaveTextContent(
      'Indicative estimate built from typical UK garage prices for the categories most likely to fail — a guide, not a quote.',
    );
    expect(panel).not.toHaveTextContent('Typical UK garage price range');
    expect(within(panel).getByRole('heading', { name: 'Questions to ask the seller' })).toBeInTheDocument();
    expect(panel).toHaveTextContent('Brake pads wearing thin');
    expect(panel).toHaveTextContent('Linked to Brakes in your checks');
    expect(panel).toHaveTextContent('independent pre-purchase inspection');
    expect(panel).toHaveTextContent('not an inspection');
    expect(screen.queryByTestId('buyer-anomaly-question')).toBeNull();
  });

  it('shows the mileage anomaly as a seller question', () => {
    window.history.replaceState({}, '', '/app/report/abc?intent=buyer');
    const report = thaw(EXAMPLE_REPORT);
    (report.mot_history as MotHistoryV2).mileage_anomaly = true;
    renderResult(report);
    expect(screen.getByTestId('buyer-anomaly-question')).toHaveTextContent(
      'A recorded mileage reading is lower than an earlier one. Can you explain why, and show the service records?',
    );
  });

  it('works for a comparison result with no history (old-shape report)', () => {
    window.history.replaceState({}, '', '/app/report/abc?intent=buyer');
    const report = thaw(fixtureModelAverageLow);
    delete report.mot_history;
    renderResult(report);
    const panel = screen.getByTestId('buyer-offer-panel');
    expect(panel).not.toHaveTextContent('No MOT tests are recorded');
    expect(panel).not.toHaveTextContent('ask the seller why');
    expect(screen.queryByTestId('buyer-no-tests-question')).toBeNull();
    expect(panel).toHaveTextContent('independent pre-purchase inspection');
  });
});

describe('no-MOT-tests question (review fix 1)', () => {
  const thisYear = new Date().getFullYear();
  const withHistory = (history: Partial<MotHistoryV2> | null | undefined, year: number | null): ReportV2 => {
    const report = thaw(EXAMPLE_REPORT);
    report.vehicle.year = year;
    if (history === undefined) delete report.mot_history;
    else if (history === null) report.mot_history = null;
    else report.mot_history = { ...(report.mot_history as MotHistoryV2), ...history };
    return report;
  };
  const zeroTests = { available: true, total_tests: 0, passed: 0, failed: 0, tests: [] } as Partial<MotHistoryV2>;

  const panelFor = (report: ReportV2) => {
    window.history.replaceState({}, '', '/app/report/abc?intent=buyer');
    renderResult(report);
    return screen.getByTestId('buyer-offer-panel');
  };

  it('asks once, neutrally, when history is available, has zero tests and the car is older than three years', () => {
    const report = withHistory(zeroTests, thisYear - 10);
    const panel = panelFor(report);
    expect(panel).toHaveTextContent(NO_MOT_TESTS_QUESTION);
    expect(screen.getAllByTestId('buyer-no-tests-question')).toHaveLength(1);
    const text = buildSellerQuestionsText(report);
    expect(text).toContain(`- ${NO_MOT_TESTS_QUESTION}`);
    expect(text).not.toContain('%');
  });

  it('says nothing when the car is three years old or younger, in the panel and the clipboard text', () => {
    for (const year of [thisYear, thisYear - 1, thisYear - 3]) {
      const report = withHistory(zeroTests, year);
      cleanup();
      const panel = panelFor(report);
      expect(panel).not.toHaveTextContent('No MOT tests are recorded');
      expect(buildSellerQuestionsText(report)).not.toContain('No MOT tests are recorded');
    }
  });

  it('says nothing when mot_history is absent (older saved report) or null, in the panel and the clipboard text', () => {
    for (const history of [undefined, null] as const) {
      const report = withHistory(history, thisYear - 10);
      cleanup();
      const panel = panelFor(report);
      expect(panel).not.toHaveTextContent('No MOT tests are recorded');
      expect(panel).not.toHaveTextContent('ask the seller why');
      const text = buildSellerQuestionsText(report);
      expect(text).not.toContain('No MOT tests are recorded');
      expect(text).not.toMatch(/ask the seller why|No recorded MOT history/);
    }
  });

  it('says nothing when history is unavailable, even with zero tests on an old car', () => {
    const report = withHistory({ ...zeroTests, available: false }, thisYear - 10);
    const panel = panelFor(report);
    expect(panel).not.toHaveTextContent('No MOT tests are recorded');
    expect(buildSellerQuestionsText(report)).not.toContain('No MOT tests are recorded');
  });

  it('says nothing when history has tests, or when the vehicle year is unknown', () => {
    expect(buildSellerQuestionsText(withHistory({}, thisYear - 10))).not.toContain('No MOT tests are recorded');
    expect(buildSellerQuestionsText(withHistory(zeroTests, null))).not.toContain('No MOT tests are recorded');
  });
});

describe('copy questions to ask the seller', () => {
  it('builds text with make, model and year, ranked labels and advisories, and no plate, token or %', () => {
    const report = thaw(EXAMPLE_REPORT);
    report.registration = 'AB12CDE';
    report.report_token = 'tok_SECRET123';
    report.share_url = 'https://www.autosafe.one/app/report/tok_SECRET123';
    const text = buildSellerQuestionsText(report);
    expect(text).toContain('2018 EXAMPLE HATCHBACK');
    expect(text).toContain('1. Brakes: Top priority');
    expect(text).toContain('2. Tyres: Worth checking');
    expect(text).toContain('Brake pads wearing thin (linked to Brakes)');
    expect(text).toContain('£150–£390');
    expect(text).toContain(BUYER_REPORT_COST_CAPTION);
    expect(text).not.toContain('Typical UK garage price range');
    expect(text).toContain('independent pre-purchase inspection');
    expect(text).not.toMatch(/AB12\s?CDE/i);
    expect(text).not.toMatch(/tok_SECRET123|autosafe\.one/);
    expect(text).not.toContain('%');
  });

  it('turns a % in free-text DVSA wording into words', () => {
    const report = thaw(EXAMPLE_REPORT);
    (report.mot_history as MotHistoryV2).tests[0].defects.push({ type: 'ADVISORY', text: 'Tyre worn to 20% tread', dangerous: false });
    expect(buildSellerQuestionsText(report)).not.toContain('%');
  });

  it('includes the anomaly question only when the record has one', () => {
    const report = thaw(EXAMPLE_REPORT);
    expect(buildSellerQuestionsText(report)).not.toContain('mileage reading is lower');
    (report.mot_history as MotHistoryV2).mileage_anomaly = true;
    expect(buildSellerQuestionsText(report)).toContain('mileage reading is lower');
  });

  it('writes the text to the clipboard and confirms', async () => {
    const user = userEvent.setup();
    const writeText = stubClipboard();
    window.history.replaceState({}, '', '/app/report/abc?intent=buyer');
    renderResult();
    await user.click(screen.getByRole('button', { name: 'Copy questions to ask the seller' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const text = writeText.mock.calls[0][0];
    expect(text).toBe(buildSellerQuestionsText(thaw(EXAMPLE_REPORT)));
    expect(await screen.findByText('Copied to clipboard.')).toBeInTheDocument();
    expect(screen.queryByTestId('buyer-questions-fallback')).toBeNull();
  });

  it('falls back to execCommand when the Clipboard API is unavailable', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true, writable: true });
    const exec = vi.fn().mockReturnValue(true);
    Object.defineProperty(document, 'execCommand', { value: exec, configurable: true, writable: true });
    window.history.replaceState({}, '', '/app/report/abc?intent=buyer');
    renderResult();
    await user.click(screen.getByRole('button', { name: 'Copy questions to ask the seller' }));
    expect(exec).toHaveBeenCalledWith('copy');
    expect(await screen.findByText('Copied to clipboard.')).toBeInTheDocument();
  });

  it('reports failure and offers the text to select when nothing can copy', async () => {
    const user = userEvent.setup();
    stubClipboard(() => Promise.reject(new Error('denied')));
    Object.defineProperty(document, 'execCommand', { value: vi.fn().mockReturnValue(false), configurable: true, writable: true });
    window.history.replaceState({}, '', '/app/report/abc?intent=buyer');
    renderResult();
    await user.click(screen.getByRole('button', { name: 'Copy questions to ask the seller' }));
    expect(await screen.findByText(/Couldn’t copy automatically/)).toBeInTheDocument();
    const area = screen.getByTestId('buyer-questions-fallback') as HTMLTextAreaElement;
    expect(area.value).toContain('Questions to ask the seller');
    expect(area.value).not.toContain('%');
  });
});

describe('monetisation slot', () => {
  it('is empty by default: the config constant is null and nothing renders', () => {
    expect(BUYER_PARTNER_CTA).toBeNull();
    window.history.replaceState({}, '', '/app/report/abc?intent=buyer');
    renderResult();
    expect(screen.queryByTestId('buyer-partner-slot')).toBeNull();
    const { container } = render(<BuyerMonetisationSlot />);
    expect(container).toBeEmptyDOMElement();
  });

  it('renders a labelled https partner link only when configured', () => {
    render(<BuyerMonetisationSlot config={{ label: 'Compare warranty quotes', href: 'https://partner.example/w', disclosure: 'Partner link' }} />);
    const link = screen.getByRole('link', { name: 'Compare warranty quotes' });
    expect(link).toHaveAttribute('href', 'https://partner.example/w');
    expect(link).toHaveAttribute('rel', expect.stringContaining('sponsored'));
    expect(screen.getByText('Partner link')).toBeInTheDocument();
  });

  it('refuses a non-https link', () => {
    const { container } = render(
      <BuyerMonetisationSlot config={{ label: 'x', href: 'javascript:alert(1)', disclosure: 'Partner link' }} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
