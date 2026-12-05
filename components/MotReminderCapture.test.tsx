import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import MotReminderCapture from './MotReminderCapture';

vi.mock('../services/autosafeApi', () => ({ submitMotReminder: vi.fn() }));
vi.mock('../utils/analytics', () => ({ trackConversion: vi.fn(), trackFunnel: vi.fn() }));
vi.mock('../utils/experiments', () => ({ getAllVariants: () => ({}) }));

afterEach(() => cleanup());

describe('MotReminderCapture compact layout', () => {
  // Same sm:w-auto flex-grow row as the email-report form that overflowed at 768px (SITE_SPEC QA F6,
  // fixed in ReportDashboard); this copy had the identical latent defect. jsdom does no layout, so
  // the class contract is pinned here; the pixel check is e2e/consent-layout.spec.ts.
  it('lets the input row shrink inside its flex parent', () => {
    render(
      <MotReminderCapture
        registration="AB12CDE"
        motExpiryDate={null}
        vehicleMake="FORD"
        vehicleModel="FOCUS"
        vehicleYear={2015}
        failureRisk={0.2}
        matchScope="exact_band"
      />
    );
    const row = screen.getByPlaceholderText('your@email.com').parentElement!;
    expect(row).toHaveClass('min-w-0', 'max-w-full', 'flex-grow');
  });
});
