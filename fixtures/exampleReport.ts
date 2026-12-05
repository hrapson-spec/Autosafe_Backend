/**
 * Frozen synthetic report for the /app/example route (SITE_SPEC_20261205 R3).
 *
 * Every value is invented: nothing here describes a real vehicle, and no
 * lookup, persistence or share is attached to it (persistence.saved is false,
 * every token / id / url is null). It is shaped as a valid `vehicle_prediction`
 * ReportV2 so the existing report UI renders it unchanged, and
 * reportValidation.isReportV2 accepts it (asserted in ExampleReport.test.tsx).
 *
 * It carries the full Phase 2 experience: per-component evidence (typical
 * price range, an advisory noted at the latest MOT, "failed before"), a
 * report-level repair estimate and a synthetic six-test MOT history (one fail
 * and its retest, advisories, no mileage anomaly). deepFreeze keeps it
 * immutable at runtime.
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
      {
        key: 'brakes',
        label: 'Brakes',
        risk: 0.18,
        typical_cost_gbp: { min: 80, max: 350 },
        recent_advisories: ['Brake pads wearing thin'],
        failed_before: true,
      },
      {
        key: 'tyres',
        label: 'Tyres',
        risk: 0.12,
        typical_cost_gbp: { min: 60, max: 200 },
        recent_advisories: ['Nearside front tyre worn close to the legal limit'],
        failed_before: false,
      },
      {
        key: 'suspension',
        label: 'Suspension',
        risk: 0.09,
        typical_cost_gbp: { min: 150, max: 600 },
        recent_advisories: [],
        failed_before: false,
      },
      {
        key: 'steering',
        label: 'Steering',
        risk: 0.06,
        typical_cost_gbp: { min: 100, max: 500 },
        recent_advisories: [],
        failed_before: false,
      },
      {
        key: 'lamps',
        label: 'Lamps & Electrical',
        risk: 0.05,
        typical_cost_gbp: { min: 30, max: 200 },
        recent_advisories: [],
        failed_before: true,
      },
      {
        key: 'visibility',
        label: 'Visibility',
        risk: 0.04,
        typical_cost_gbp: { min: 20, max: 150 },
        recent_advisories: [],
        failed_before: false,
      },
      {
        key: 'body',
        label: 'Body & Chassis',
        risk: 0.03,
        typical_cost_gbp: { min: 200, max: 1000 },
        recent_advisories: [],
        failed_before: false,
      },
    ],
  },
  // Must equal the backend's own computation for the risks above
  // (tests/test_example_report_fixture_consistency.py).
  repair_estimate: { expected: 330, range_low: 200, range_high: 550 },
  persistence: {
    saved: false,
    share_available: false,
  },
  prediction_source: 'model_v55',
  vehicle_data_source: 'demo',
  note: null,
  mot_history: {
    available: true,
    total_tests: 6,
    passed: 5,
    failed: 1,
    latest_odometer: 58200,
    latest_odometer_unit: 'mi',
    avg_annual_miles: 8470,
    mileage_anomaly: false,
    tests: [
      {
        completed_date: '2026-03-15',
        result: 'PASSED',
        odometer_value: 58200,
        odometer_unit: 'mi',
        odometer_result_type: 'READ',
        expiry_date: '2027-03-14',
        defects: [
          { type: 'ADVISORY', text: 'Brake pads wearing thin', dangerous: false },
          { type: 'ADVISORY', text: 'Nearside front tyre worn close to the legal limit', dangerous: false },
          { type: 'ADVISORY', text: 'Oil leak, but not excessive', dangerous: false },
        ],
      },
      {
        completed_date: '2025-03-10',
        result: 'PASSED',
        odometer_value: 49500,
        odometer_unit: 'mi',
        odometer_result_type: 'READ',
        expiry_date: '2026-03-09',
        defects: [{ type: 'ADVISORY', text: 'Slight corrosion on the underside of the car', dangerous: false }],
      },
      {
        completed_date: '2024-03-19',
        result: 'PASSED',
        odometer_value: 41850,
        odometer_unit: 'mi',
        odometer_result_type: 'READ',
        expiry_date: '2025-03-11',
        defects: [{ type: 'PRS', text: 'Nearside headlamp aim too high', dangerous: false }],
      },
      {
        completed_date: '2024-03-12',
        result: 'FAILED',
        odometer_value: 41800,
        odometer_unit: 'mi',
        odometer_result_type: 'READ',
        expiry_date: null,
        defects: [
          { type: 'MAJOR', text: 'Offside rear brake pad worn below the minimum thickness', dangerous: false },
          { type: 'MAJOR', text: 'Nearside headlamp aim too high', dangerous: false },
          { type: 'MINOR', text: 'Number plate lamp lens cracked', dangerous: false },
        ],
      },
      {
        completed_date: '2023-03-08',
        result: 'PASSED',
        odometer_value: 33100,
        odometer_unit: 'mi',
        odometer_result_type: 'READ',
        expiry_date: '2024-03-07',
        defects: [],
      },
      {
        completed_date: '2022-03-14',
        result: 'PASSED',
        odometer_value: 24300,
        odometer_unit: 'mi',
        odometer_result_type: 'READ',
        expiry_date: '2023-03-13',
        defects: [{ type: 'ADVISORY', text: 'Windscreen has a small chip outside the driver’s view', dangerous: false }],
      },
    ],
  },
} satisfies ReportV2);
