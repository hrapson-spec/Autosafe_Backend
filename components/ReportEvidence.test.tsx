import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EXAMPLE_REPORT } from '../fixtures/exampleReport';
import { fixtureModelAverageLow, fixtureVehiclePrediction } from '../fixtures/reportResponses';
import { isReportV2 } from '../services/reportValidation';
import type { MotHistoryV2, ReportV2 } from '../types';
import MotHistorySection from './MotHistorySection';
import ReportResult from './ReportResult';
import { REPORT_COST_CAPTION } from './costCopy';
import { COST_CAPTION } from './motHistory';

vi.mock('../utils/analytics', () => ({ trackConversion: vi.fn(), trackFunnel: vi.fn() }));

afterEach(() => cleanup());

const thaw = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const withHistory = (history: MotHistoryV2 | null | undefined): ReportV2 => {
  const base = thaw(EXAMPLE_REPORT);
  if (history === undefined) delete base.mot_history;
  else base.mot_history = history;
  return base;
};
const renderResult = (report: ReportV2) =>
  render(<ReportResult report={report} onReminder={vi.fn()} onGarage={vi.fn()} />);

describe('example fixture (full Phase 2 experience)', () => {
  it('passes the report validator and has a 6-test history with one fail and no anomaly', () => {
    expect(isReportV2(thaw(EXAMPLE_REPORT))).toBe(true);
    const history = EXAMPLE_REPORT.mot_history as MotHistoryV2;
    expect(history.tests).toHaveLength(6);
    expect(history.tests.filter((t) => t.result === 'FAILED')).toHaveLength(1);
    expect(history.mileage_anomaly).toBe(false);
  });
});

describe('component evidence rows', () => {
  it('shows the top 3 rows, then the rest after "Show all categories"', async () => {
    const user = userEvent.setup();
    renderResult(thaw(EXAMPLE_REPORT));
    const list = screen.getByRole('heading', { name: 'Check these first' }).closest('aside') as HTMLElement;
    expect(within(list).getAllByRole('heading', { level: 3 })).toHaveLength(3);
    const toggle = within(list).getByRole('button', { name: 'Show all categories' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(within(list).getAllByRole('heading', { level: 3 })).toHaveLength(7);
    expect(within(list).getByRole('button', { name: 'Show fewer categories' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('shows the chips, price range with the R5 caption, and the advisory line with its month', async () => {
    const user = userEvent.setup();
    renderResult(thaw(EXAMPLE_REPORT));
    const brakes = screen.getByRole('button', { name: /^Brakes/ });
    expect(within(brakes).getByText('Failed here before')).toBeInTheDocument();
    expect(within(brakes).getByText('Advisory at last MOT')).toBeInTheDocument();
    await user.click(brakes);
    const panel = document.getElementById(brakes.getAttribute('aria-controls') as string) as HTMLElement;
    expect(within(panel).getByText('Typical UK garage price: £80–£350')).toBeInTheDocument();
    expect(within(panel).getByText(COST_CAPTION)).toBeInTheDocument();
    expect(within(panel).getByText('Noted at your last MOT (Mar 2026)')).toBeInTheDocument();
    expect(within(panel).getByText('Brake pads wearing thin')).toBeInTheDocument();
    // A row with no real-record evidence has no chips.
    expect(within(screen.getByRole('button', { name: /^Suspension/ })).queryByText(/before|Advisory/)).toBeNull();
  });

  it('states the tyre price is per tyre, as the repair-cost table defines it', async () => {
    const user = userEvent.setup();
    renderResult(thaw(EXAMPLE_REPORT));
    await user.click(screen.getByRole('button', { name: /Show all categories/i }));
    const tyres = screen.getByRole('button', { name: /^Tyres/ });
    await user.click(tyres);
    const panel = document.getElementById(tyres.getAttribute('aria-controls') as string) as HTMLElement;
    expect(within(panel).getByText('Typical UK garage price: £60–£200 per tyre')).toBeInTheDocument();
  });

  it('never prints a percentage inside any component row (R4)', async () => {
    const user = userEvent.setup();
    renderResult(thaw(EXAMPLE_REPORT));
    await user.click(screen.getByRole('button', { name: 'Show all categories' }));
    for (const toggle of screen.getAllByRole('button', { name: /^(Brakes|Tyres|Suspension|Steering|Lamps|Visibility|Body)/ })) {
      await user.click(toggle);
    }
    const aside = screen.getByRole('heading', { name: 'Check these first' }).closest('aside') as HTMLElement;
    expect(aside.textContent).not.toContain('%');
  });

  it('renders an old-shape report (no new fields) without extras', () => {
    const old = thaw(fixtureVehiclePrediction);
    delete old.mot_history;
    old.repair_estimate = null;
    old.components.items = (old.components.items ?? []).map(({ key, label, risk }) => ({ key, label, risk }));
    expect(isReportV2(old)).toBe(true);
    renderResult(old);
    expect(screen.queryByTestId('mot-history-section')).toBeNull();
    expect(screen.queryByTestId('repair-cost-summary')).toBeNull();
    expect(screen.queryByText('Failed here before')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Check these first' })).toBeInTheDocument();
  });
});

describe('report-level repair cost', () => {
  it('is labelled as the expected bill if it fails, with the range and the R5 caption', () => {
    renderResult(thaw(EXAMPLE_REPORT));
    const box = screen.getByTestId('repair-cost-summary');
    expect(within(box).getByRole('heading', { name: 'Expected repair bill if it fails' })).toBeInTheDocument();
    expect(box).toHaveTextContent('£330');
    expect(box).toHaveTextContent('£200–£550');
    expect(box).toHaveTextContent('says nothing about whether it will');
    expect(within(box).getByText(REPORT_COST_CAPTION)).toBeInTheDocument();
    expect(within(box).queryByText(COST_CAPTION)).toBeNull();
    expect(REPORT_COST_CAPTION).toBe(
      'Indicative estimate built from typical UK garage prices for the categories most likely to fail — a guide, not a quote.',
    );
    expect(COST_CAPTION).toBe('Typical UK garage price range — an indicative guide, not a quote.');
  });

  it('is absent when the report has no repair estimate', () => {
    const report = thaw(EXAMPLE_REPORT);
    report.repair_estimate = null;
    renderResult(report);
    expect(screen.queryByTestId('repair-cost-summary')).toBeNull();
  });
});

describe('MotHistorySection', () => {
  it('is hidden when mot_history is null, absent or unavailable', () => {
    for (const history of [null, undefined, { ...thaw(EXAMPLE_REPORT.mot_history as MotHistoryV2), available: false, total_tests: 0, passed: 0, failed: 0, tests: [] }]) {
      const { container, unmount } = render(<MotHistorySection report={withHistory(history)} />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });

  it('shows the summary strip, advisories with the category link, and the source line', () => {
    render(<MotHistorySection report={withHistory(thaw(EXAMPLE_REPORT.mot_history as MotHistoryV2))} />);
    expect(screen.getByRole('heading', { name: 'Recorded MOT history & advisories' })).toBeInTheDocument();
    const summary = screen.getByTestId('mot-history-summary');
    expect(summary).toHaveTextContent('58,200 mi');
    expect(summary).toHaveTextContent('~8,470 mi/yr');
    expect(summary).toHaveTextContent('6 tests: 5 passed, 1 failed');
    const callout = screen.getByTestId('latest-advisories');
    expect(callout).toHaveTextContent('Advisories at the latest test (Mar 2026)');
    expect(callout).toHaveTextContent('Brake pads wearing thin');
    expect(callout).toHaveTextContent('Linked to Brakes in your checks');
    expect(callout).toHaveTextContent('Linked to Tyres in your checks');
    // The unmapped advisory carries no link.
    const oil = within(callout).getByText(/Oil leak/).closest('li') as HTMLElement;
    expect(oil).not.toHaveTextContent('Linked to');
    expect(
      screen.getByText('Source: DVSA MOT history. Contains public sector information licensed under the Open Government Licence v3.0.'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('mileage-anomaly')).toBeNull();
  });

  it('flags a mileage anomaly in neutral wording', () => {
    const history = { ...thaw(EXAMPLE_REPORT.mot_history as MotHistoryV2), mileage_anomaly: true };
    render(<MotHistorySection report={withHistory(history)} />);
    expect(screen.getByTestId('mileage-anomaly')).toHaveTextContent(
      'A recorded reading is lower than an earlier one. This can be a recording error or a replaced instrument cluster — ask for an explanation and service records.',
    );
  });

  it('describes the result shown when no tests are recorded (prediction and comparison)', () => {
    const empty: MotHistoryV2 = { available: true, total_tests: 0, passed: 0, failed: 0, mileage_anomaly: false, tests: [] };
    const { unmount } = render(<MotHistorySection report={withHistory(empty)} />);
    const box = screen.getByTestId('mot-history-empty');
    expect(box).toHaveTextContent('No MOT tests are recorded for this vehicle yet.');
    expect(box).toHaveTextContent('model estimate');
    expect(screen.queryByTestId('mot-history-summary')).toBeNull();
    unmount();

    const comparison = { ...thaw(fixtureModelAverageLow), mot_history: empty };
    render(<MotHistorySection report={comparison} />);
    expect(screen.getByTestId('mot-history-empty')).toHaveTextContent('historical group comparison');
  });

  it('expands the latest test only, newest first, with severity groups and a fail pill', () => {
    render(<MotHistorySection report={withHistory(thaw(EXAMPLE_REPORT.mot_history as MotHistoryV2))} />);
    const entries = screen.getAllByRole('button', { expanded: false }).concat(screen.getAllByRole('button', { expanded: true }));
    expect(entries).toHaveLength(6);
    const first = screen.getByRole('button', { name: /15 Mar 2026/ });
    expect(first).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /10 Mar 2025/ })).toHaveAttribute('aria-expanded', 'false');
    const failed = screen.getByRole('button', { name: /12 Mar 2024/ });
    expect(within(failed).getByText('Fail')).toBeInTheDocument();
    expect(within(first).getByText('Pass')).toBeInTheDocument();
    expect(first).toHaveTextContent('58,200 mi');
    const failedPanel = document.getElementById(failed.getAttribute('aria-controls') as string) as HTMLElement;
    expect(failedPanel).toHaveAttribute('hidden');
    expect(failedPanel).toHaveTextContent('Major (2)');
    expect(failedPanel).toHaveTextContent('Minor (1)');
    const prsPanel = document.getElementById(
      screen.getByRole('button', { name: /19 Mar 2024/ }).getAttribute('aria-controls') as string,
    ) as HTMLElement;
    expect(prsPanel).toHaveTextContent('Repaired at the test (PRS) (1)');
    expect(document.getElementById(first.getAttribute('aria-controls') as string)).toHaveTextContent('Expiry14 Mar 2027');
  });

  it('opens and closes a test with Enter and Space and keeps buttons in tab order', async () => {
    const user = userEvent.setup();
    render(<MotHistorySection report={withHistory(thaw(EXAMPLE_REPORT.mot_history as MotHistoryV2))} />);
    const second = screen.getByRole('button', { name: /10 Mar 2025/ });
    await user.tab();
    expect(screen.getByRole('button', { name: /15 Mar 2026/ })).toHaveFocus();
    await user.tab();
    expect(second).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(second).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(second.getAttribute('aria-controls') as string)).not.toHaveAttribute('hidden');
    await user.keyboard(' ');
    expect(second).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows km readings with their unit', () => {
    const history = thaw(EXAMPLE_REPORT.mot_history as MotHistoryV2);
    history.latest_odometer = 93700;
    history.latest_odometer_unit = 'km';
    history.tests[0].odometer_value = 93700;
    history.tests[0].odometer_unit = 'km';
    render(<MotHistorySection report={withHistory(history)} />);
    expect(screen.getByTestId('mot-history-summary')).toHaveTextContent('93,700 km');
  });
});

describe('timeline odometer text', () => {
  const rowText = (patch: Partial<MotHistoryV2['tests'][number]>) => {
    const history = thaw(EXAMPLE_REPORT.mot_history as MotHistoryV2);
    history.tests[0] = { ...history.tests[0], ...patch };
    render(<MotHistorySection report={withHistory(history)} />);
    return screen.getByRole('button', { name: /15 Mar 2026/ });
  };

  it('prints a real READ reading and an absent result type', () => {
    expect(rowText({ odometer_value: 58200, odometer_unit: 'mi', odometer_result_type: 'READ' })).toHaveTextContent('58,200 mi');
    cleanup();
    expect(rowText({ odometer_value: 93700, odometer_unit: 'km', odometer_result_type: null })).toHaveTextContent('93,700 km');
  });

  it('never prints "0 mi": unreadable, zero, unit-less and non-READ rows say "Odometer not read"', () => {
    const cases = [
      { odometer_value: 0, odometer_unit: 'mi', odometer_result_type: 'UNREADABLE' },
      { odometer_value: 0, odometer_unit: null, odometer_result_type: null },
      { odometer_value: 58200, odometer_unit: null, odometer_result_type: 'READ' },
      { odometer_value: 58200, odometer_unit: 'mi', odometer_result_type: 'NO_ODOMETER' },
      { odometer_value: null, odometer_unit: 'mi', odometer_result_type: 'UNREADABLE' },
    ];
    for (const patch of cases) {
      const button = rowText(patch);
      expect(button).toHaveTextContent('Odometer not read');
      expect(button.textContent).not.toMatch(/\b0 mi\b/);
      const panel = document.getElementById(button.getAttribute('aria-controls') as string) as HTMLElement;
      expect(panel).toHaveTextContent('MileageOdometer not read');
      cleanup();
    }
  });

  it('says "Not recorded" when the row carries no odometer data at all', () => {
    const button = rowText({ odometer_value: null, odometer_unit: null, odometer_result_type: null });
    expect(button).toHaveTextContent('Not recorded');
  });
});

describe('ReportResult with history', () => {
  it('renders the section below the prediction row on the example report', () => {
    renderResult(thaw(EXAMPLE_REPORT));
    expect(screen.getByTestId('mot-history-section')).toBeInTheDocument();
  });
});
