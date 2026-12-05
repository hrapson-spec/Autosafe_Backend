/**
 * Pure helpers for the recorded-MOT-history section and the per-component
 * evidence lines (SITE_SPEC_20261205 spec 2.1-2.3, RULINGS R4/R5).
 *
 * Nothing here prints a per-component percentage. Everything is derived from
 * the optional contract fields (mot_history, ComponentRiskItem evidence);
 * absent or null fields are valid (reports persisted before they existed).
 */
import type {
  ComponentRiskItemV2,
  MotHistoryV2,
  MotTestRecordV2,
  ReportV2,
} from '../types';

/** R5: the one caption used wherever a GBP range is shown. */
export const COST_CAPTION = 'Typical UK garage price range — an indicative guide, not a quote.';

export const MOT_HISTORY_SOURCE_LINE =
  'Source: DVSA MOT history. Contains public sector information licensed under the Open Government Licence v3.0.';

export const MILEAGE_ANOMALY_TEXT =
  'A recorded reading is lower than an earlier one. This can be a recording error or a replaced instrument cluster — ask for an explanation and service records.';

/** How many component rows show before "Show all categories". */
export const DEFAULT_VISIBLE_COMPONENTS = 3;

function parseIsoDate(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return null;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** "14 Mar 2026"; the raw string if it is not an ISO date. UTC-stable. */
export function formatTestDate(iso: string): string {
  const date = parseIsoDate(iso);
  if (!date) return iso;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** "Mar 2026"; the raw string if it is not an ISO date. UTC-stable. */
export function formatMonthYear(iso: string): string {
  const date = parseIsoDate(iso);
  if (!date) return iso;
  return date.toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function normaliseOdometerUnit(unit: string | null | undefined): 'mi' | 'km' {
  return typeof unit === 'string' && unit.trim().toLowerCase().startsWith('k') ? 'km' : 'mi';
}

/** "58,200 mi" / "93,700 km". */
export function formatOdometer(value: number, unit: string | null | undefined): string {
  return `${value.toLocaleString('en-GB')} ${normaliseOdometerUnit(unit)}`;
}

/** A test's odometer reading is printable only when it is a real reading:
 * value > 0, unit exactly mi or km, and the DVSA result type READ (or absent,
 * as for records stored before the field existed). Mirrors the server rule in
 * mot_history._is_read_reading. */
export function hasPrintableOdometer(test: MotTestRecordV2): boolean {
  const value = test.odometer_value;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return false;
  if (test.odometer_unit !== 'mi' && test.odometer_unit !== 'km') return false;
  const resultType = test.odometer_result_type;
  return resultType == null || resultType.trim().toUpperCase() === 'READ';
}

/** The timeline's odometer text for one test: the reading when it is a real
 * one, "Not recorded" when nothing was recorded, otherwise "Odometer not read"
 * (unreadable / no odometer / zero / unit-less). Never "0 mi". */
export function timelineOdometerText(test: MotTestRecordV2): string {
  if (hasPrintableOdometer(test)) {
    return formatOdometer(test.odometer_value as number, test.odometer_unit);
  }
  const nothingRecorded = test.odometer_value == null && test.odometer_result_type == null;
  return nothingRecorded ? 'Not recorded' : 'Odometer not read';
}

/** The history to render, or null (absent, null or marked unavailable). */
export function usableHistory(report: ReportV2): MotHistoryV2 | null {
  const history = report.mot_history;
  if (!history || !history.available) return null;
  return history;
}

export function latestTest(history: MotHistoryV2): MotTestRecordV2 | null {
  return history.tests.length > 0 ? history.tests[0] : null;
}

export interface TestDefectGroups {
  dangerous: string[];
  major: string[];
  minor: string[];
  advisory: string[];
  prs: string[];
  other: string[];
}

/** Group a test's defect lines by severity. Unknown DVSA types go to "other". */
export function groupDefects(test: MotTestRecordV2): TestDefectGroups {
  const groups: TestDefectGroups = { dangerous: [], major: [], minor: [], advisory: [], prs: [], other: [] };
  for (const defect of test.defects) {
    const type = defect.type.toUpperCase();
    if (defect.dangerous || type === 'DANGEROUS') groups.dangerous.push(defect.text);
    else if (type === 'MAJOR' || type === 'FAIL') groups.major.push(defect.text);
    else if (type === 'MINOR') groups.minor.push(defect.text);
    else if (type === 'ADVISORY') groups.advisory.push(defect.text);
    else if (type === 'PRS') groups.prs.push(defect.text);
    else groups.other.push(defect.text);
  }
  return groups;
}

export type ResultTone = 'pass' | 'fail' | 'other';

export function resultPill(result: string): { label: string; tone: ResultTone } {
  const upper = result.toUpperCase();
  if (upper === 'PASSED') return { label: 'Pass', tone: 'pass' };
  if (upper === 'FAILED') return { label: 'Fail', tone: 'fail' };
  const lower = result.toLowerCase();
  return { label: lower.charAt(0).toUpperCase() + lower.slice(1), tone: 'other' };
}

/** The advisory lines recorded at the latest test (empty if none or no tests). */
export function latestAdvisories(history: MotHistoryV2): string[] {
  const test = latestTest(history);
  return test ? groupDefects(test).advisory : [];
}

function norm(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * Component label a latest-test advisory is linked to, using the components'
 * own recent_advisories (the backend maps text to category; nothing is
 * re-guessed here). Only the first `maxRank` ranked categories count as
 * "in your checks". Matching tolerates the backend's 200-character clip.
 */
export function linkedCategory(
  advisory: string,
  rankedItems: readonly ComponentRiskItemV2[],
  maxRank: number = DEFAULT_VISIBLE_COMPONENTS,
): string | null {
  const target = norm(advisory);
  for (const item of rankedItems.slice(0, maxRank)) {
    for (const candidate of item.recent_advisories ?? []) {
      const c = norm(candidate);
      if (c === target || (c.length > 0 && target.startsWith(c))) return item.label;
    }
  }
  return null;
}

/** Components in rank order (highest ordering key first). Never prints the key. */
export function rankedComponents(report: ReportV2): ComponentRiskItemV2[] {
  return report.components.available && report.components.items
    ? [...report.components.items].sort((a, b) => b.risk - a.risk)
    : [];
}

/** "Mar 2026" for the latest recorded test, or null. */
export function latestTestMonthYear(report: ReportV2): string | null {
  const history = usableHistory(report);
  const test = history ? latestTest(history) : null;
  if (test) return formatMonthYear(test.completed_date);
  return report.mot.last_test_date ? formatMonthYear(report.mot.last_test_date) : null;
}

/** "£150–£360" */
export function formatGbpRange(min: number, max: number): string {
  return `£${min.toLocaleString('en-GB')}–£${max.toLocaleString('en-GB')}`;
}

/** Report-level repair range text, or null when there is no estimate. */
export function repairRangeText(report: ReportV2): string | null {
  const estimate = report.repair_estimate;
  if (!estimate) return null;
  return formatGbpRange(estimate.range_low, estimate.range_high);
}
