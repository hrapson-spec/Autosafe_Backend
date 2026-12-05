import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { fixtureExactHigh, fixturePopulationDefault, fixtureVehiclePrediction } from '../fixtures/reportResponses';
import { submitGarageLead } from '../services/autosafeApi';
import type { GarageLeadSubmission, ReportV2 } from '../types';
import GarageFinderModal from './GarageFinderModal';

vi.mock('../services/autosafeApi', () => ({
  submitGarageLead: vi.fn().mockResolvedValue({ success: true, lead_id: 'lead_1', message: 'ok' }),
}));

const submitGarageLeadMock = vi.mocked(submitGarageLead);

async function fillAndSubmit(user: ReturnType<typeof userEvent.setup>) {
  // GarageFinderModal schedules a one-shot setTimeout(..., 100) on open to
  // auto-focus the email field (pre-existing behaviour, unchanged by this
  // pass). Left unawaited, that timer can fire *during* userEvent's typing
  // into a later field (postcode) and yank focus back to email mid-keystroke,
  // corrupting both fields and silently failing form validation --
  // order-dependent flakiness, not a real assertion failure. Waiting past
  // the timer's fire point first makes the sequence deterministic.
  await new Promise(resolve => setTimeout(resolve, 150));

  await user.type(screen.getByLabelText(/^email/i), 'driver@example.com');
  await user.type(screen.getByLabelText(/^postcode/i), 'SW1A 1AA');
  // Step 2 (including consent) only reveals once email+postcode are valid.
  await user.click(screen.getByText(/I agree AutoSafe may share my details/i));
  await user.click(
    screen.getByRole('button', { name: /find garages near me|book a pre-mot check|reduce your failure risk/i })
  );
}

function submittedPayload(): GarageLeadSubmission {
  expect(submitGarageLeadMock).toHaveBeenCalledTimes(1);
  return submitGarageLeadMock.mock.calls[0][0];
}

describe('GarageFinderModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // The modal now remembers a valid postcode for the session (RULING R1).
    window.sessionStorage.clear();
  });

  afterEach(() => {
    // vite.config.ts runs vitest with `globals: false`, so Testing
    // Library's auto-cleanup (which looks for a *global* afterEach) never
    // registers -- explicit cleanup() is required or renders accumulate in
    // document.body across tests. See ReportDashboard.test.tsx for the same note.
    cleanup();
  });

  it('flags <html> while open so the cookie banner steps aside, and clears it on close', () => {
    const { rerender, unmount } = render(
      <GarageFinderModal isOpen onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={fixtureExactHigh} />
    );
    expect(document.documentElement.hasAttribute('data-as-modal-open')).toBe(true);
    rerender(
      <GarageFinderModal isOpen={false} onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={fixtureExactHigh} />
    );
    expect(document.documentElement.hasAttribute('data-as-modal-open')).toBe(false);
    rerender(
      <GarageFinderModal isOpen onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={fixtureExactHigh} />
    );
    expect(document.documentElement.hasAttribute('data-as-modal-open')).toBe(true);
    unmount();
    expect(document.documentElement.hasAttribute('data-as-modal-open')).toBe(false);
  });

  it('omits the mileage key (not undefined/null) when effective_value is null, but still includes mileage_source', async () => {
    const user = userEvent.setup();
    render(
      <GarageFinderModal isOpen onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={fixturePopulationDefault} />
    );

    await fillAndSubmit(user);

    const payload = submittedPayload();
    expect('mileage' in payload.vehicle).toBe(false);
    expect(payload.vehicle.mileage_source).toBe('missing');
    expect(payload.vehicle.year).toBeNull();
  });

  it('includes the mileage key when effective_value is present', async () => {
    const user = userEvent.setup();
    render(<GarageFinderModal isOpen onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={fixtureExactHigh} />);

    await fillAndSubmit(user);

    const payload = submittedPayload();
    expect(payload.vehicle.mileage).toBe(62411);
    expect(payload.vehicle.mileage_source).toBe('observed_mot');
  });

  it('passes the failure rate without inventing a separate reliability score', async () => {
    const user = userEvent.setup();
    render(<GarageFinderModal isOpen onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={fixtureExactHigh} />);

    await fillAndSubmit(user);

    const payload = submittedPayload();
    expect('reliability_score' in payload.risk_data).toBe(false);
    expect(payload.risk_data.failure_risk).toBe(fixtureExactHigh.risk.failure_risk);
  });

  it('never includes a registration key anywhere in the payload (backend LeadSubmission has none)', async () => {
    const user = userEvent.setup();
    render(<GarageFinderModal isOpen onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={fixtureExactHigh} />);

    await fillAndSubmit(user);

    const payload = submittedPayload();
    expect('registration' in payload).toBe(false);
    expect('registration' in payload.vehicle).toBe(false);
  });

  it('sends an empty top_risks array when components are unavailable, and shows the honest no-data state (not a fabricated "healthy" claim)', async () => {
    const user = userEvent.setup();
    render(
      <GarageFinderModal isOpen onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={fixturePopulationDefault} />
    );

    expect(screen.getByText(/no component breakdown is available/i)).toBeInTheDocument();
    expect(screen.queryByText(/your car looks healthy/i)).not.toBeInTheDocument();

    await fillAndSubmit(user);

    const payload = submittedPayload();
    expect(payload.risk_data.top_risks).toEqual([]);
    expect(payload.risk_data.match_scope).toBe('population_default');
  });

  it('sends the top 3 highest-risk component keys, ranked by magnitude, when components are available', async () => {
    const user = userEvent.setup();
    render(<GarageFinderModal isOpen onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={fixtureExactHigh} />);

    await fillAndSubmit(user);

    const payload = submittedPayload();
    // fixtureExactHigh items: brakes .18, tyres .09, suspension .07 (already <=3, already descending)
    expect(payload.risk_data.top_risks).toEqual(['brakes', 'tyres', 'suspension']);
    expect(screen.getByText(/comparison patterns, not diagnosed faults/i)).toBeInTheDocument();
    expect(screen.queryByText(/^areas of concern$/i)).not.toBeInTheDocument();
  });

  it('labels prediction top risks as inspection priorities, not comparison patterns, and sends model_prediction scope', async () => {
    const user = userEvent.setup();
    render(
      <GarageFinderModal isOpen onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={fixtureVehiclePrediction} />
    );

    await fillAndSubmit(user);

    const payload = submittedPayload();
    expect(payload.risk_data.match_scope).toBe('model_prediction');
    expect(payload.risk_data.top_risks).toEqual(['brakes', 'tyres', 'suspension']);
    expect(screen.getByText(/inspection priorities, not diagnosed faults/i)).toBeInTheDocument();
    expect(screen.queryByText(/comparison patterns?,/i)).not.toBeInTheDocument();
    // Pre-filled issue lines (sent as services_requested) use the
    // prediction framing, never the comparison framing.
    const services = (payload.services_requested ?? []) as string[];
    expect(services.length).toBeGreaterThan(0);
    for (const service of services) {
      expect(service).toContain('inspection priority, not a diagnosed fault');
      expect(service).not.toContain('comparison pattern');
    }
  });

  it('seeds the postcode field from the postcode prop but the field remains user-editable', () => {
    render(
      <GarageFinderModal
        isOpen
        onClose={vi.fn()}
        onSubmitSuccess={vi.fn()}
        report={fixtureExactHigh}
        postcode="EC1A 1BB"
      />
    );
    expect(screen.getByLabelText(/^postcode/i)).toHaveValue('EC1A 1BB');
  });

  it('renders no numeric component percentage anywhere in the modal (RULING R4)', () => {
    render(<GarageFinderModal isOpen onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={fixtureVehiclePrediction} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).not.toMatch(/\d\s*%/);
    expect(screen.getByText('Top priority')).toBeInTheDocument();
    expect(screen.getAllByText('Worth checking').length).toBeGreaterThanOrEqual(1);
  });

  it('is a labelled modal dialog with fixed header, scrolling middle and fixed footer CTA', () => {
    render(<GarageFinderModal isOpen onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={fixtureVehiclePrediction} />);
    const dialog = screen.getByRole('dialog', { name: 'Get matched with a garage' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveClass('max-h-[90vh]', 'flex', 'flex-col');
    const submit = screen.getByRole('button', { name: /find garages near me|book a pre-mot check|request a pre-mot inspection/i });
    expect(submit.closest('.overflow-y-auto')).toBeNull();
    expect(screen.getByLabelText(/^email/i).closest('.overflow-y-auto')).not.toBeNull();
  });

  it('closes on Escape', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<GarageFinderModal isOpen onClose={onClose} onSubmitSuccess={vi.fn()} report={fixtureVehiclePrediction} />);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('traps Tab inside the dialog in both directions', async () => {
    const user = userEvent.setup();
    render(<GarageFinderModal isOpen onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={fixtureVehiclePrediction} />);
    await new Promise(resolve => setTimeout(resolve, 150));
    const close = screen.getByRole('button', { name: 'Close modal' });
    // Step 2 is inert until email + postcode are valid, so the last tab stop is the submit button.
    const submit = screen.getByRole('button', { name: /find garages near me|book a pre-mot check|request a pre-mot inspection/i });
    submit.focus();
    // Disabled submit is not focusable, so the last tab stop is the postcode input.
    const postcode = screen.getByLabelText(/^postcode/i);
    expect(document.activeElement).not.toBe(submit);
    postcode.focus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(postcode).toHaveFocus();
  });

  it('puts the component the user asked about first in the issue list and keeps its true rank label', async () => {
    const user = userEvent.setup();
    render(
      <GarageFinderModal
        isOpen
        onClose={vi.fn()}
        onSubmitSuccess={vi.fn()}
        report={fixtureVehiclePrediction}
        focusComponent="suspension"
      />
    );
    await user.type(screen.getByLabelText(/^email/i), 'driver@example.com');
    await user.type(screen.getByLabelText(/^postcode/i), 'SW1A 1AA');
    const removeButtons = await screen.findAllByRole('button', { name: /^Remove:/ });
    expect(removeButtons[0]).toHaveAccessibleName(/Inspect suspension/);
    const summaryRows = screen.getByText(/Inspection priorities, not diagnosed faults/).parentElement as HTMLElement;
    expect(summaryRows.textContent).toMatch(/^Inspection priorities, not diagnosed faultsSuspensionWorth checking/);
  });

  it('sends the pre-tagged component first in top_risks and keeps the others in rank order', async () => {
    const user = userEvent.setup();
    render(
      <GarageFinderModal
        isOpen
        onClose={vi.fn()}
        onSubmitSuccess={vi.fn()}
        report={fixtureVehiclePrediction}
        focusComponent="suspension"
      />
    );
    await fillAndSubmit(user);
    const lead = submittedPayload();
    expect(lead.risk_data.top_risks).toEqual(['suspension', 'brakes', 'tyres']);
    expect(lead.services_requested[0]).toMatch(/inspect suspension/);
  });

  it('prepends a pre-tagged component that ranks outside the top 3 (rank 5) to the summary and the lead', async () => {
    const user = userEvent.setup();
    const report: ReportV2 = {
      ...fixtureVehiclePrediction,
      components: {
        available: true,
        items: [
          { key: 'lamps', label: 'Lamps & Electrical', risk: 0.05 },
          { key: 'body', label: 'Body & Structure', risk: 0.04 },
          { key: 'brakes', label: 'Brakes', risk: 0.18 },
          { key: 'tyres', label: 'Tyres', risk: 0.09 },
          { key: 'suspension', label: 'Suspension', risk: 0.07 },
          { key: 'steering', label: 'Steering', risk: 0.06 },
          { key: 'visibility', label: 'Visibility', risk: 0.03 },
        ],
      },
    } as ReportV2;
    render(
      <GarageFinderModal
        isOpen
        onClose={vi.fn()}
        onSubmitSuccess={vi.fn()}
        report={report}
        focusComponent="lamps"
      />
    );
    const removeButtons = await screen.findAllByRole('button', { name: /^Remove:/ });
    expect(removeButtons[0]).toHaveAccessibleName(/Inspect lamps/i);
    const summaryRows = screen.getByText(/Inspection priorities, not diagnosed faults/).parentElement as HTMLElement;
    expect(summaryRows.textContent).toMatch(/^Inspection priorities, not diagnosed faultsLamps/);
    await fillAndSubmit(user);
    // lamps is rank 5 here; it is prepended once, the true top 3 follow.
    expect(submittedPayload().risk_data.top_risks).toEqual(['lamps', 'brakes', 'tyres', 'suspension']);
  });

  it('returns focus to the trigger when the modal closes', () => {
    const report = fixtureVehiclePrediction;
    const { rerender } = render(
      <>
        <button type="button">trigger</button>
        <GarageFinderModal isOpen={false} onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={report} />
      </>
    );
    const trigger = screen.getByRole('button', { name: 'trigger' });
    trigger.focus();
    rerender(
      <>
        <button type="button">trigger</button>
        <GarageFinderModal isOpen onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={report} />
      </>
    );
    screen.getByRole('button', { name: 'Close modal' }).focus();
    rerender(
      <>
        <button type="button">trigger</button>
        <GarageFinderModal isOpen={false} onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={report} />
      </>
    );
    expect(trigger).toHaveFocus();
  });

  it('seeds the postcode from sessionStorage when no prop is given, and prefers the prop', () => {
    window.sessionStorage.setItem('autosafe_postcode', 'ec1a 1bb');
    const { unmount } = render(
      <GarageFinderModal isOpen onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={fixtureExactHigh} />
    );
    expect(screen.getByLabelText(/^postcode/i)).toHaveValue('EC1A 1BB');
    unmount();
    render(
      <GarageFinderModal isOpen onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={fixtureExactHigh} postcode="M1 1AE" />
    );
    expect(screen.getByLabelText(/^postcode/i)).toHaveValue('M1 1AE');
  });

  it('does not move focus to the email field once the user is typing in another field', async () => {
    const user = userEvent.setup();
    render(<GarageFinderModal isOpen onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={fixtureExactHigh} />);
    const postcode = screen.getByLabelText(/^postcode/i);
    await user.click(postcode);
    // Outlast the 100 ms open-time auto-focus timer.
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(postcode).toHaveFocus();
    await user.type(postcode, 'SW1A 1AA');
    expect(postcode).toHaveValue('SW1A 1AA');
    expect(screen.getByLabelText(/^email/i)).toHaveValue('');
  });

  it('ignores an invalid stored postcode and writes a valid entry to sessionStorage only', async () => {
    const user = userEvent.setup();
    window.sessionStorage.setItem('autosafe_postcode', 'not a postcode');
    render(<GarageFinderModal isOpen onClose={vi.fn()} onSubmitSuccess={vi.fn()} report={fixtureExactHigh} />);
    const input = screen.getByLabelText(/^postcode/i);
    expect(input).toHaveValue('');
    await user.type(input, 'SW1A 1');
    expect(window.sessionStorage.getItem('autosafe_postcode')).toBe('not a postcode');
    await user.type(input, 'AA');
    expect(window.sessionStorage.getItem('autosafe_postcode')).toBe('SW1A 1AA');
    expect(window.localStorage.getItem('autosafe_postcode')).toBeNull();
  });
});
