import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fixtureVehiclePrediction } from '../fixtures/reportResponses';
import { trackFunnel } from '../utils/analytics';
import ComponentAccordion from './ComponentAccordion';
import ReportResult from './ReportResult';
import { COMPONENT_SELF_CHECKS, SHOW_COMPONENT_PERCENT, priorityLabel } from './componentPriority';

vi.mock('../utils/analytics', () => ({
  trackConversion: vi.fn(),
  trackFunnel: vi.fn(),
}));

const trackFunnelMock = vi.mocked(trackFunnel);
const ITEMS = [
  { key: 'brakes', label: 'Brakes', risk: 0.18 },
  { key: 'tyres', label: 'Tyres', risk: 0.09 },
  { key: 'suspension', label: 'Suspension', risk: 0.07 },
];

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe('ComponentAccordion', () => {
  it('renders each row as a collapsed button with aria-expanded and aria-controls', () => {
    render(<ComponentAccordion items={ITEMS} />);
    const toggles = screen.getAllByRole('button');
    expect(toggles).toHaveLength(3);
    for (const toggle of toggles) {
      expect(toggle).toHaveAttribute('type', 'button');
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      const panel = document.getElementById(toggle.getAttribute('aria-controls') as string);
      expect(panel).not.toBeNull();
      expect(panel).toHaveAttribute('hidden');
      expect(panel).toHaveAttribute('aria-labelledby', toggle.id);
    }
  });

  it('opens and closes with Enter and Space, and rotates the chevron', async () => {
    const user = userEvent.setup();
    render(<ComponentAccordion items={ITEMS} />);
    const brakes = screen.getByRole('button', { name: /^Brakes/ });

    brakes.focus();
    await user.keyboard('{Enter}');
    expect(brakes).toHaveAttribute('aria-expanded', 'true');
    expect(Array.from(brakes.querySelectorAll('svg')).pop()).toHaveClass('rotate-90');
    const panel = document.getElementById(brakes.getAttribute('aria-controls') as string) as HTMLElement;
    expect(panel).not.toHaveAttribute('hidden');

    await user.keyboard(' ');
    expect(brakes).toHaveAttribute('aria-expanded', 'false');
    expect(panel).toHaveAttribute('hidden');
    expect(Array.from(brakes.querySelectorAll('svg')).pop()).not.toHaveClass('rotate-90');
  });

  it('shows a relative priority label and 2-3 self-checks, never a percentage', async () => {
    const user = userEvent.setup();
    render(<ComponentAccordion items={ITEMS} />);
    await user.click(screen.getByRole('button', { name: /^Brakes/ }));
    await user.click(screen.getByRole('button', { name: /^Tyres/ }));

    expect(SHOW_COMPONENT_PERCENT).toBe(false);
    const brakesPanel = screen.getByRole('region', { name: /^Brakes/ });
    const tyresPanel = screen.getByRole('region', { name: /^Tyres/ });
    expect(within(brakesPanel).getByText(priorityLabel(1))).toBeInTheDocument();
    expect(within(tyresPanel).getByText(priorityLabel(2))).toBeInTheDocument();
    expect(within(brakesPanel).getAllByRole('listitem').length).toBeGreaterThanOrEqual(2);
    expect(within(brakesPanel).getAllByRole('listitem').length).toBeLessThanOrEqual(3);
    expect(within(tyresPanel).getByText(/1\.6 mm across the central three-quarters/)).toBeInTheDocument();
    // MOT manual 1.1.6 / 1.4: parking brake lever travel is the owner-visible check; no slope test (unsafe if the brake is weak).
    expect(within(brakesPanel).getByText(/parking brake on level ground/)).toBeInTheDocument();
    expect(within(brakesPanel).queryByText(/slope/i)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/%/);
    expect(document.body.textContent).not.toMatch(/automatic(ally)? fail/i);
  });

  it('has 2-3 self-checks for each of the seven component keys', () => {
    for (const key of ['brakes', 'suspension', 'tyres', 'steering', 'visibility', 'lamps', 'body']) {
      expect(COMPONENT_SELF_CHECKS[key].length).toBeGreaterThanOrEqual(2);
      expect(COMPONENT_SELF_CHECKS[key].length).toBeLessThanOrEqual(3);
    }
  });

  it('emits risk_category_expanded with category and rank (no probability) on open only', async () => {
    const user = userEvent.setup();
    render(<ComponentAccordion items={ITEMS} />);
    const tyres = screen.getByRole('button', { name: /^Tyres/ });
    await user.click(tyres);
    await user.click(tyres);
    expect(trackFunnelMock).toHaveBeenCalledTimes(1);
    expect(trackFunnelMock).toHaveBeenCalledWith('risk_category_expanded', { category: 'tyres', rank: 2 });
  });

  it('calls onGetQuotes with the item and rank from the quote button', async () => {
    const user = userEvent.setup();
    const onGetQuotes = vi.fn();
    render(<ComponentAccordion items={ITEMS} onGetQuotes={onGetQuotes} />);
    await user.click(screen.getByRole('button', { name: /^Suspension/ }));
    await user.click(screen.getByRole('button', { name: 'Get quotes for Suspension' }));
    expect(onGetQuotes).toHaveBeenCalledWith(ITEMS[2], 3);
  });

  it('renders the extension slot inside the expanded panel', async () => {
    const user = userEvent.setup();
    render(<ComponentAccordion items={ITEMS} renderExtras={(item) => <p>extra for {item.key}</p>} />);
    await user.click(screen.getByRole('button', { name: /^Brakes/ }));
    expect(within(screen.getByRole('region', { name: /^Brakes/ })).getByText('extra for brakes')).toBeInTheDocument();
  });
});

describe('ReportResult "Check these first"', () => {
  it('renders no percentage inside the recommended-checks card', async () => {
    const user = userEvent.setup();
    render(<ReportResult report={fixtureVehiclePrediction} onReminder={vi.fn()} onGarage={vi.fn()} />);
    const checks = screen.getByRole('complementary', { name: 'Recommended checks' });
    for (const toggle of within(checks).getAllByRole('button', { name: /^(Brakes|Tyres|Suspension)/ })) {
      await user.click(toggle);
    }
    expect(within(checks).queryByText(/%/)).not.toBeInTheDocument();
  });

  it('forwards the component key and rank from the quote button', async () => {
    const user = userEvent.setup();
    const onGarageForComponent = vi.fn();
    render(
      <ReportResult
        report={fixtureVehiclePrediction}
        onReminder={vi.fn()}
        onGarage={vi.fn()}
        onGarageForComponent={onGarageForComponent}
      />
    );
    await user.click(screen.getByRole('button', { name: /^Tyres/ }));
    await user.click(screen.getByRole('button', { name: 'Get quotes for Tyres' }));
    expect(onGarageForComponent).toHaveBeenCalledWith('tyres', 2);
  });
});
