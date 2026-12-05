/**
 * Report-level repair figure (spec 2.3.2, R5).
 *
 * What the number is (repair_costs.calculate_expected_repair_cost,
 * repair_costs.py:156-200): the EXPECTED repair bill IF the car fails its MOT,
 * E[cost | fail] = sum(category weight x typical cost) / failure probability,
 * widened to 0.6x-1.7x of that midpoint (floor GBP 150, rounded to GBP 10).
 * It is not a quote, not a per-repair price and not a statement about whether
 * the car will fail; the range is deliberately wide. Shown only when the
 * report carries a repair_estimate.
 */
import React from 'react';
import type { ReportV2 } from '../types';
import { isVehiclePrediction } from './ReportCopy';
import { REPORT_COST_CAPTION } from './costCopy';
import { formatGbpRange } from './motHistory';

export function RepairCostSummary({ report }: { report: ReportV2 }) {
  const estimate = report.repair_estimate;
  if (!estimate) return null;
  const subject = isVehiclePrediction(report) ? 'your car' : 'a vehicle like this';
  return (
    <section
      data-testid="repair-cost-summary"
      aria-labelledby="repair-cost-heading"
      className="rounded-xl border border-slate-200 bg-white px-5 py-4"
    >
      <h2 id="repair-cost-heading" className="text-base font-semibold text-slate-900">
        Expected repair bill if it fails
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-slate-700">
        If {subject} does fail its MOT, the expected repair bill is about{' '}
        <strong>£{estimate.expected.toLocaleString('en-GB')}</strong>, with a wide range of{' '}
        <strong>{formatGbpRange(estimate.range_low, estimate.range_high)}</strong>. This applies only if it fails and
        says nothing about whether it will.
      </p>
      <p className="mt-1 text-xs leading-relaxed text-slate-500">{REPORT_COST_CAPTION}</p>
    </section>
  );
}
