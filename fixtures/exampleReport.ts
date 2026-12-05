/**
 * Frozen synthetic report for the /app/example route (SITE_SPEC_20261205 R3).
 *
 * Every value is invented: nothing here describes a real vehicle, and no
 * lookup, persistence or share is attached to it (persistence.saved is false,
 * every token / id / url is null). It is shaped as a valid `vehicle_prediction`
 * ReportV2 so the existing report UI renders it unchanged, and
 * reportValidation.isReportV2 accepts it (asserted in ExampleReport.test.tsx).
 *
 * EXTENDING: add further fields (for example MOT history) to this object and
 * to its ReportV2 type together; deepFreeze keeps it immutable at runtime.
 */
import type { ReportV2 } from '../types';

/** Shown wherever a real report would show the registration plate. */
export const EXAMPLE_PLATE_PLACEHOLDER = 'Registration hidden in this example';

/** Syntactically valid but fictitious; never rendered (placeholder shown). */
const EXAMPLE_REGISTRATION = 'ZZ99ZZZ';

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

export const EXAMPLE_REPORT: ReportV2 = deepFreeze({
  contract_version: '2.0',
  result_kind: 'vehicle_prediction',
  report_id: null,
  report_token: null,
  share_url: null,
  created_at: '2026-12-01T09:00:00Z',
  expires_at: null,
  registration: EXAMPLE_REGISTRATION,
  vehicle: {
    make: 'EXAMPLE',
    model: 'HATCHBACK',
    year: 2018,
    fuel_type: 'PETROL',
    colour: 'GREY',
  },
  mot: {
    expiry_date: '2027-03-14T00:00:00',
    last_test_date: '2026-03-15T00:00:00',
    last_result: 'PASSED',
  },
  mileage: {
    effective_value: 58200,
    source: 'observed_mot',
    observed_at: '2026-03-15T00:00:00',
    unit_converted: false,
    anomaly: false,
  },
  evidence: {
    match_scope: 'model_prediction',
    age_band: null,
    mileage_band: null,
    total_tests: null,
    total_failures: null,
  },
  risk: {
    failure_risk: 0.34,
    confidence: 'Medium',
  },
  components: {
    available: true,
    items: [
      { key: 'brakes', label: 'Brakes', risk: 0.18 },
      { key: 'tyres', label: 'Tyres', risk: 0.12 },
      { key: 'suspension', label: 'Suspension', risk: 0.09 },
    ],
  },
  repair_estimate: null,
  persistence: {
    saved: false,
    share_available: false,
  },
  prediction_source: 'model_v55',
  vehicle_data_source: 'demo',
  note: null,
} satisfies ReportV2);
