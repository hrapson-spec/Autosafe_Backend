import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import ExampleReport from './ExampleReport';
import { EXAMPLE_REPORT } from '../fixtures/exampleReport';
import { isReportV2 } from '../services/reportValidation';

afterEach(() => cleanup());

describe('example report fixture', () => {
  it('is a valid, unsaved, unshareable vehicle_prediction report', () => {
    expect(isReportV2(EXAMPLE_REPORT)).toBe(true);
    expect(EXAMPLE_REPORT.result_kind).toBe('vehicle_prediction');
    expect(EXAMPLE_REPORT.persistence).toEqual({ saved: false, share_available: false });
    expect(EXAMPLE_REPORT.report_token).toBeNull();
    expect(EXAMPLE_REPORT.share_url).toBeNull();
    expect(EXAMPLE_REPORT.report_id).toBeNull();
  });

  it('is deeply frozen', () => {
    expect(Object.isFrozen(EXAMPLE_REPORT)).toBe(true);
    expect(Object.isFrozen(EXAMPLE_REPORT.vehicle)).toBe(true);
    expect(Object.isFrozen(EXAMPLE_REPORT.components.items)).toBe(true);
  });
});

describe('ExampleReport component', () => {
  it('shows the badge, the placeholder instead of a plate, and Check your own car', () => {
    render(
      <HelmetProvider>
        <MemoryRouter>
          <ExampleReport />
        </MemoryRouter>
      </HelmetProvider>,
    );
    expect(screen.getByTestId('example-badge')).toHaveTextContent('Example report — not a real vehicle');
    expect(screen.getByText(/Registration hidden in this example/)).toBeInTheDocument();
    expect(screen.getByTestId('example-check-own-car')).toHaveAttribute('href', '/');
    expect(document.body.textContent).not.toMatch(/ZZ99\s?ZZZ/);
  });

  it('shows the full experience: evidence chips, expected repair bill and a six-test history', () => {
    render(
      <HelmetProvider>
        <MemoryRouter>
          <ExampleReport />
        </MemoryRouter>
      </HelmetProvider>,
    );
    expect(screen.getAllByText('Failed here before').length).toBeGreaterThan(0);
    expect(screen.getByTestId('repair-cost-summary')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Recorded MOT history & advisories' })).toBeInTheDocument();
    expect(screen.getByText('6 tests: 5 passed, 1 failed')).toBeInTheDocument();
  });
});
