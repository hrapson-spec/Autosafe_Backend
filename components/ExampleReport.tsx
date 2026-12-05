/**
 * /app/example: the existing report UI rendered from a frozen synthetic
 * report (fixtures/exampleReport.ts). SITE_SPEC_20261205 R3 / D-004.
 *
 * Hard properties (asserted in ExampleReport.test.tsx):
 *  - no fetch, no storage, no persistence: the report is a module constant;
 *  - NO acquisition or acknowledgement events: this component never imports
 *    utils/acquisitionEvents and never calls trackReportView/trackFunnel. A
 *    fictitious car is never a supported result (OA-004 / D-004);
 *  - noindex, and the shell's homepage canonical/description are detached;
 *  - garage, reminder, email and share actions are not offered: the two
 *    buttons ReportResult always renders only reveal a notice that points to
 *    "Check your own car" (/), so nothing is ever submitted for this car.
 */
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { EXAMPLE_PLATE_PLACEHOLDER, EXAMPLE_REPORT } from '../fixtures/exampleReport';
import { suppressShellMetadata } from '../utils/shellMetadata';
import { buildScopeDisclosure, sampleSizeBadge } from './ReportCopy';
import { AlertTriangle, ArrowRight } from './Icons';
import { Logo } from './Logo';
import ReportResult from './ReportResult';

export const EXAMPLE_BADGE_TEXT = 'Example report — not a real vehicle';

const CHECK_OWN_CAR_CLASS =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-black focus:outline-none focus:ring-2 focus:ring-slate-900 focus:ring-offset-2';

const ExampleReport: React.FC = () => {
  const [showActionNotice, setShowActionNotice] = useState(false);
  const report = EXAMPLE_REPORT;

  // Same treatment as the bearer report route: no homepage canonical,
  // description, social tags or JSON-LD inherited from the shell.
  useEffect(() => suppressShellMetadata(), []);

  return (
    <>
      <Helmet>
        <title>Example report | AutoSafe</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <div className="mx-auto w-full max-w-5xl space-y-8 p-4 animate-fade-in md:p-8">
        <div
          data-testid="example-badge"
          role="status"
          className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800"
        >
          <AlertTriangle className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
          {EXAMPLE_BADGE_TEXT}
        </div>

        <div className="flex flex-col items-start justify-between gap-4 border-b border-slate-200 pb-6 md:flex-row md:items-center">
          <div>
            <div className="flex items-center gap-2">
              <Link
                to="/"
                aria-label="AutoSafe home"
                className="rounded-lg focus:outline-none focus:ring-2 focus:ring-slate-900 focus:ring-offset-2"
              >
                <Logo className="h-7 w-7" />
              </Link>
              <h1 className="text-2xl font-semibold text-slate-900">Vehicle report</h1>
            </div>
            <p className="mt-1 text-slate-600">
              {report.vehicle.year ? `${report.vehicle.year} ` : ''}
              {report.vehicle.make} {report.vehicle.model}
              {` · ${EXAMPLE_PLATE_PLACEHOLDER}`}
            </p>
          </div>
          <Link to="/" className={CHECK_OWN_CAR_CLASS} data-testid="example-check-own-car">
            Check your own car <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>

        <ReportResult
          report={report}
          onReminder={() => setShowActionNotice(true)}
          onGarage={() => setShowActionNotice(true)}
        />

        {showActionNotice && (
          <div
            role="status"
            data-testid="example-action-notice"
            className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 sm:flex-row sm:items-center sm:justify-between"
          >
            <p>
              Reminders and garage requests are switched off for this example car. Check your own car to use them.
            </p>
            <Link to="/" className={CHECK_OWN_CAR_CLASS}>
              Check your own car
            </Link>
          </div>
        )}

        <details className="group rounded-xl border border-slate-200 bg-white">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-5 font-semibold text-slate-900 transition-colors hover:bg-slate-50">
            How a result is calculated
          </summary>
          <div className="space-y-2 border-t border-slate-100 px-5 py-4 text-sm leading-relaxed text-slate-600">
            <p>{buildScopeDisclosure(report)}</p>
            <p>{sampleSizeBadge(report)}</p>
            <p>All figures on this page are invented for illustration.</p>
          </div>
        </details>
      </div>
    </>
  );
};

export default ExampleReport;
