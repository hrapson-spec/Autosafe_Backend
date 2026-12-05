/**
 * "Recorded MOT history & advisories" (spec 2.2). Renders only real recorded
 * DVSA history: hidden when mot_history is absent, null or unavailable.
 * Describes the record; never the vehicle's current condition.
 */
import React, { useId, useState } from 'react';
import type { MotHistoryV2, MotTestRecordV2, ReportV2 } from '../types';
import { ChevronRight, CircleAlert } from './Icons';
import { hasVehicleComparison, isVehiclePrediction } from './ReportCopy';
import {
  MILEAGE_ANOMALY_TEXT,
  MOT_HISTORY_SOURCE_LINE,
  formatMonthYear,
  formatOdometer,
  formatTestDate,
  groupDefects,
  latestAdvisories,
  latestTest,
  linkedCategory,
  rankedComponents,
  resultPill,
  usableHistory,
} from './motHistory';

function resultCopy(report: ReportV2): string {
  if (isVehiclePrediction(report)) {
    return 'The result shown is a model estimate. It is not an inspection, diagnosis or guarantee.';
  }
  if (report.evidence.match_scope === 'unavailable') {
    return 'The result shown is a dataset reference only; vehicle-matched evidence is unavailable.';
  }
  return hasVehicleComparison(report)
    ? 'The result shown is a historical group comparison, not a prediction for this vehicle.'
    : 'The result shown is a dataset-wide reference, not a vehicle-matched result.';
}

const PILL_CLASS = {
  pass: 'bg-green-50 text-green-700',
  fail: 'bg-red-50 text-red-700',
  other: 'bg-slate-100 text-slate-700',
} as const;

function DefectList({ title, items, tone }: { title: string; items: string[]; tone: 'red' | 'amber' | 'slate' }) {
  if (items.length === 0) return null;
  const toneClass = {
    red: 'border-red-200 bg-red-50 text-red-800',
    amber: 'border-amber-200 bg-amber-50 text-amber-900',
    slate: 'border-slate-200 bg-slate-50 text-slate-700',
  }[tone];
  return (
    <div className={`rounded-lg border px-3 py-2 ${toneClass}`}>
      <p className="text-xs font-semibold uppercase tracking-wider">
        {title} ({items.length})
      </p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
        {items.map((text, index) => (
          <li key={`${index}-${text}`}>{text}</li>
        ))}
      </ul>
    </div>
  );
}

function TestEntry({ test, defaultOpen }: { test: MotTestRecordV2; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const baseId = useId();
  const panelId = `${baseId}-panel`;
  const pill = resultPill(test.result);
  const groups = groupDefects(test);
  const hasReading = typeof test.odometer_value === 'number';
  const noItems = test.defects.length === 0;

  return (
    <li className="py-1">
      <h4>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((current) => !current)}
          className="flex w-full items-center gap-3 rounded-lg py-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
        >
          <ChevronRight
            className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 ${open ? 'rotate-90' : ''}`}
            aria-hidden="true"
          />
          <span className="font-semibold text-slate-900">{formatTestDate(test.completed_date)}</span>
          <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${PILL_CLASS[pill.tone]}`}>
            {pill.label}
          </span>
          <span className="ml-auto text-sm font-normal text-slate-600">
            {hasReading ? formatOdometer(test.odometer_value as number, test.odometer_unit) : 'No mileage reading'}
          </span>
        </button>
      </h4>
      <div id={panelId} role="region" hidden={!open} className="mb-3 ml-7 space-y-2">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-0.5 text-sm text-slate-700">
          <dt className="text-slate-500">Mileage</dt>
          <dd>{hasReading ? formatOdometer(test.odometer_value as number, test.odometer_unit) : 'No reading recorded'}</dd>
          {test.expiry_date && (
            <>
              <dt className="text-slate-500">Expiry</dt>
              <dd>{formatTestDate(test.expiry_date)}</dd>
            </>
          )}
        </dl>
        {noItems && <p className="text-sm text-slate-600">No defects or advisories were recorded for this test.</p>}
        <DefectList title="Dangerous" items={groups.dangerous} tone="red" />
        <DefectList title="Major" items={groups.major} tone="red" />
        <DefectList title="Minor" items={groups.minor} tone="amber" />
        <DefectList title="Advisories" items={groups.advisory} tone="slate" />
        <DefectList title="Repaired at the test (PRS)" items={groups.prs} tone="slate" />
        <DefectList title="Other notes" items={groups.other} tone="slate" />
      </div>
    </li>
  );
}

function SummaryStrip({ history }: { history: MotHistoryV2 }) {
  const hasMileage =
    typeof history.latest_odometer === 'number' && history.latest_odometer_unit != null;
  return (
    <dl className="grid gap-3 sm:grid-cols-2" data-testid="mot-history-summary">
      {hasMileage && (
        <div className="rounded-lg bg-slate-50 px-4 py-3">
          <dt className="text-xs font-semibold uppercase tracking-wider text-slate-600">Latest recorded mileage</dt>
          <dd className="mt-0.5 text-slate-900">
            <span className="font-semibold">
              {formatOdometer(history.latest_odometer as number, history.latest_odometer_unit)}
            </span>
            {typeof history.avg_annual_miles === 'number' && (
              <span className="text-slate-600">{` · ~${history.avg_annual_miles.toLocaleString('en-GB')} mi/yr`}</span>
            )}
          </dd>
        </div>
      )}
      <div className="rounded-lg bg-slate-50 px-4 py-3">
        <dt className="text-xs font-semibold uppercase tracking-wider text-slate-600">Recorded tests</dt>
        <dd className="mt-0.5 font-semibold text-slate-900">
          {`${history.total_tests} ${history.total_tests === 1 ? 'test' : 'tests'}: ${history.passed} passed, ${history.failed} failed`}
        </dd>
      </div>
    </dl>
  );
}

export default function MotHistorySection({ report }: { report: ReportV2 }) {
  const history = usableHistory(report);
  if (!history) return null;

  const latest = latestTest(history);
  const advisories = latestAdvisories(history);
  const ranked = rankedComponents(report);

  return (
    <section
      data-testid="mot-history-section"
      aria-labelledby="mot-history-heading"
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 md:p-6"
    >
      <h2 id="mot-history-heading" className="text-xl font-semibold text-slate-900">
        Recorded MOT history &amp; advisories
      </h2>

      {history.total_tests === 0 || !latest ? (
        <div data-testid="mot-history-empty" className="space-y-1 text-sm leading-relaxed text-slate-700">
          <p className="font-medium text-slate-900">No MOT tests are recorded for this vehicle yet.</p>
          <p>{resultCopy(report)}</p>
        </div>
      ) : (
        <>
          <SummaryStrip history={history} />

          {history.mileage_anomaly && (
            <div
              role="note"
              data-testid="mileage-anomaly"
              className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
            >
              <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>{MILEAGE_ANOMALY_TEXT}</p>
            </div>
          )}

          <div data-testid="latest-advisories" className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
            <h3 className="text-sm font-semibold text-slate-900">
              {`Advisories at the latest test (${formatMonthYear(latest.completed_date)})`}
            </h3>
            {advisories.length === 0 ? (
              <p className="mt-1 text-sm text-slate-600">No advisories were recorded at the latest test.</p>
            ) : (
              <>
                <ul className="mt-1 space-y-1.5 text-sm text-slate-700">
                  {advisories.map((text, index) => {
                    const category = linkedCategory(text, ranked);
                    return (
                      <li key={`${index}-${text}`}>
                        {text}
                        {category && (
                          <span className="ml-2 inline-flex rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700">
                            Linked to {category} in your checks
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-2 text-xs text-slate-500">
                  An advisory notes something to watch at that test. The record does not show whether it has since been
                  dealt with.
                </p>
              </>
            )}
          </div>

          <div>
            <h3 className="text-sm font-semibold text-slate-900">Test timeline, newest first</h3>
            <ol className="mt-1 divide-y divide-slate-100">
              {history.tests.map((test, index) => (
                <TestEntry key={`${test.completed_date}-${index}`} test={test} defaultOpen={index === 0} />
              ))}
            </ol>
          </div>
        </>
      )}

      <p className="text-xs leading-relaxed text-slate-500">{MOT_HISTORY_SOURCE_LINE}</p>
    </section>
  );
}
