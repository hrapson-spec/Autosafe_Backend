/**
 * Buyer mode (SITE_SPEC_20261205 spec 3.2, RULING R12): state, deep link,
 * the monetisation-slot config and the clipboard text.
 *
 * The clipboard text carries make / model / year only: never the plate, the
 * share token or URL, and never a percentage (R4: no per-component number;
 * R12: no % anywhere in it).
 */
import { useCallback, useState } from 'react';
import type { ReportV2 } from '../types';
import { trackFunnel } from '../utils/analytics';
import { isVehiclePrediction } from './ReportCopy';
import { priorityLabel } from './componentPriority';
import {
  DEFAULT_VISIBLE_COMPONENTS,
  formatMonthYear,
  latestAdvisories,
  latestTest,
  linkedCategory,
  rankedComponents,
  repairRangeText,
  usableHistory,
} from './motHistory';

/** Phrased for the seller; the neutral buyer-facing wording is MILEAGE_ANOMALY_TEXT. */
export const ANOMALY_SELLER_QUESTION =
  'A recorded mileage reading is lower than an earlier one. Can you explain why, and show the service records?';

/**
 * The report-level repair figure is an expected cost given a failure, built
 * from hand-set category weights, so it is captioned as an estimate, not as a
 * price range (review fix 2). Identical to REPORT_COST_CAPTION in costCopy.ts
 * on the phase-1/2 branch; deduplicate at merge.
 */
export const BUYER_REPORT_COST_CAPTION =
  'Indicative estimate built from typical UK garage prices for the categories most likely to fail — a guide, not a quote.';

/** Shown only when DVSA reports zero tests for a car that is old enough to have had its first MOT. */
export const NO_MOT_TESTS_QUESTION =
  'No MOT tests are recorded for this car. Cars normally have their first MOT at three years old — as this one is older, ask the seller why.';

/** A car is "older than three years" when its manufacture year is more than three calendar years back. */
export const FIRST_MOT_AGE_YEARS = 3;

/**
 * True only when MOT history was successfully looked up (available === true),
 * DVSA holds no tests, and the vehicle year shows the car is past the age of
 * its first MOT. Absent, null or unavailable history says nothing.
 */
export function shouldAskWhyNoMotTests(report: ReportV2, now: Date = new Date()): boolean {
  const history = report.mot_history;
  if (!history || history.available !== true || history.total_tests !== 0) return false;
  const year = report.vehicle?.year;
  if (typeof year !== 'number' || !Number.isFinite(year)) return false;
  return now.getFullYear() - year > FIRST_MOT_AGE_YEARS;
}

export type ReportIntent = 'owner' | 'buyer';

export const INTENT_QUERY_PARAM = 'intent';

export const ALL_INTENTS: readonly ReportIntent[] = ['owner', 'buyer'];

/**
 * Buyer-monetisation slot (partner CTA such as a warranty quote). Renders
 * NOTHING while this is null. To enable, set
 * `{ label: 'Compare warranty quotes', href: 'https://partner.example/...', disclosure: 'Partner link' }`.
 * Only https links render.
 */
export interface BuyerPartnerCta {
  label: string;
  href: string;
  /** Short text shown beside the link, for example "Partner link". */
  disclosure: string;
}
export const BUYER_PARTNER_CTA: BuyerPartnerCta | null = null;

export function readIntentFromLocation(search: string = window.location.search): ReportIntent {
  return new URLSearchParams(search).get(INTENT_QUERY_PARAM) === 'buyer' ? 'buyer' : 'owner';
}

/** Rewrite only the intent query parameter; path, other params, hash and history state are kept. */
export function writeIntentToLocation(intent: ReportIntent): void {
  try {
    const url = new URL(window.location.href);
    if (intent === 'buyer') url.searchParams.set(INTENT_QUERY_PARAM, 'buyer');
    else url.searchParams.delete(INTENT_QUERY_PARAM);
    window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  } catch {
    // The URL is a convenience only; the mode still changes in memory.
  }
}

export function useReportIntent(): [ReportIntent, (next: ReportIntent) => void] {
  const [intent, setIntent] = useState<ReportIntent>(() => readIntentFromLocation());
  const change = useCallback(
    (next: ReportIntent) => {
      if (next === intent) return;
      trackFunnel('intent_mode_toggled', { from_mode: intent, to_mode: next });
      setIntent(next);
      writeIntentToLocation(next);
    },
    [intent],
  );
  return [intent, change];
}

/** One advisory-derived question, shared by the panel and the clipboard text. */
export interface SellerQuestions {
  /** Advisories noted at the latest recorded test, with any category link. */
  advisories: { text: string; category: string | null }[];
  advisoryMonthYear: string | null;
  /** Labels of categories where a failure-type item appears in the recorded history. */
  failedBefore: string[];
  mileageAnomaly: boolean;
  /** True only when the no-recorded-tests question applies (see shouldAskWhyNoMotTests). */
  askWhyNoTests: boolean;
}

export function sellerQuestions(report: ReportV2): SellerQuestions {
  const history = usableHistory(report);
  const ranked = rankedComponents(report);
  const test = history ? latestTest(history) : null;
  return {
    advisories: history
      ? latestAdvisories(history).map((text) => ({ text, category: linkedCategory(text, ranked) }))
      : [],
    advisoryMonthYear: test ? formatMonthYear(test.completed_date) : null,
    failedBefore: ranked.filter((item) => item.failed_before === true).map((item) => item.label),
    mileageAnomaly: Boolean(history?.mileage_anomaly),
    askWhyNoTests: shouldAskWhyNoMotTests(report),
  };
}

/** Keeps the "no %" promise even if a DVSA free-text line contains one. */
function plain(text: string): string {
  return text.replace(/%/g, ' per cent').replace(/\s+/g, ' ').trim();
}

export function buildSellerQuestionsText(report: ReportV2): string {
  const { make, model, year } = report.vehicle;
  const vehicle = `${year ? `${year} ` : ''}${make} ${model}`;
  const prediction = isVehiclePrediction(report);
  const q = sellerQuestions(report);
  const lines: string[] = [];

  lines.push(`Questions to ask the seller: ${vehicle}`);
  lines.push('From an AutoSafe report on recorded DVSA MOT history. It is not an inspection and does not describe the car’s current condition.');
  lines.push('');

  const top = rankedComponents(report).slice(0, DEFAULT_VISIBLE_COMPONENTS);
  if (top.length > 0) {
    lines.push(prediction ? 'Areas to check first, in order:' : 'Areas most common among similar vehicles, in order:');
    top.forEach((item, index) => {
      lines.push(`${index + 1}. ${item.label}: ${priorityLabel(index + 1, prediction)}`);
    });
    lines.push('');
  }

  if (q.advisories.length > 0) {
    lines.push(`Advisories noted at the latest recorded MOT${q.advisoryMonthYear ? ` (${q.advisoryMonthYear})` : ''}:`);
    for (const advisory of q.advisories) {
      lines.push(`- ${plain(advisory.text)}${advisory.category ? ` (linked to ${advisory.category})` : ''}`);
    }
    lines.push('');
  }

  lines.push('Questions:');
  if (q.advisories.length > 0) {
    lines.push('- Have the advisories above been dealt with? Can I see the invoices or the garage’s notes?');
  }
  if (q.failedBefore.length > 0) {
    lines.push(`- The record shows an earlier failure item in: ${q.failedBefore.join(', ')}. What was repaired, and by whom?`);
  }
  if (q.mileageAnomaly) {
    lines.push(`- ${ANOMALY_SELLER_QUESTION}`);
  }
  lines.push('- Can I see the service history and the previous MOT certificates?');
  if (q.askWhyNoTests) {
    lines.push(`- ${NO_MOT_TESTS_QUESTION}`);
  }
  lines.push('');

  const range = repairRangeText(report);
  if (range) {
    lines.push(`If it fails its MOT, the expected repair bill is a wide range of ${range}. ${BUYER_REPORT_COST_CAPTION}`);
  }
  lines.push('I would also like an independent pre-purchase inspection before agreeing a price.');
  return lines.join('\n');
}
