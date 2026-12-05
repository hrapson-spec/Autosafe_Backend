/**
 * Buyer mode's replacement for the "Prepare from <date>" callout
 * (spec 3.2, R12): "What to factor into your offer".
 *
 * Describes the recorded history and an indicative price range. It never
 * implies the car's current condition and is not an inspection.
 */
import React, { useState } from 'react';
import type { ReportV2 } from '../types';
import { Check, CircleAlert } from './Icons';
import { Button } from './ui';
import {
  BUYER_PARTNER_CTA,
  ANOMALY_SELLER_QUESTION,
  buildSellerQuestionsText,
  sellerQuestions,
  type BuyerPartnerCta,
} from './buyerMode';
import { COST_CAPTION, formatMonthYear, latestTest, repairRangeText, usableHistory } from './motHistory';

type CopyState = 'idle' | 'copied' | 'failed';

/** Clipboard write with a legacy fallback. Resolves true on success, never throws. */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
    document.body.removeChild(area);
    return Boolean(ok);
  } catch {
    return false;
  }
}

export function BuyerMonetisationSlot({ config = BUYER_PARTNER_CTA }: { config?: BuyerPartnerCta | null }) {
  if (!config || !config.label || !/^https:\/\//i.test(config.href)) return null;
  return (
    <div data-testid="buyer-partner-slot" className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4">
      <a
        href={config.href}
        target="_blank"
        rel="sponsored noopener noreferrer"
        className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
      >
        {config.label}
      </a>
      <span className="text-xs text-slate-500">{config.disclosure}</span>
    </div>
  );
}

export default function BuyerOfferPanel({
  report,
  partnerCta = BUYER_PARTNER_CTA,
}: {
  report: ReportV2;
  partnerCta?: BuyerPartnerCta | null;
}) {
  const [copyState, setCopyState] = useState<CopyState>('idle');
  const questions = sellerQuestions(report);
  const range = repairRangeText(report);
  const history = usableHistory(report);
  const test = history ? latestTest(history) : null;

  const copy = async () => {
    const ok = await copyTextToClipboard(buildSellerQuestionsText(report));
    setCopyState(ok ? 'copied' : 'failed');
  };

  return (
    <section
      data-testid="buyer-offer-panel"
      aria-labelledby="buyer-offer-heading"
      className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 px-5 py-5"
    >
      <h2 id="buyer-offer-heading" className="text-xl font-semibold text-slate-900">
        What to factor into your offer
      </h2>

      <div>
        <h3 className="text-sm font-semibold text-slate-900">Indicative repair exposure</h3>
        {range ? (
          <>
            <p className="mt-0.5 text-slate-800">
              If it fails its MOT, the expected repair bill falls in a wide range: <strong>{range}</strong>.
            </p>
            <p className="text-xs text-slate-500">{COST_CAPTION}</p>
          </>
        ) : (
          <p className="mt-0.5 text-sm text-slate-600">No repair estimate is available for this report.</p>
        )}
      </div>

      <div>
        <h3 className="text-sm font-semibold text-slate-900">Questions to ask the seller</h3>
        <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
          {questions.advisories.map((advisory) => (
            <li key={advisory.text}>
              {`The latest recorded MOT${questions.advisoryMonthYear ? ` (${questions.advisoryMonthYear})` : ''} noted: “${advisory.text}”. Has it been dealt with? Ask for the invoice.`}
              {advisory.category && (
                <span className="ml-2 inline-flex rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700">
                  Linked to {advisory.category} in your checks
                </span>
              )}
            </li>
          ))}
          {questions.failedBefore.length > 0 && (
            <li>{`The record shows an earlier failure item in ${questions.failedBefore.join(', ')}. What was repaired, and by whom?`}</li>
          )}
          {questions.mileageAnomaly && (
            <li data-testid="buyer-anomaly-question" className="font-medium text-amber-900">
              <CircleAlert className="mr-1 inline h-4 w-4 align-text-bottom" aria-hidden="true" />
              {ANOMALY_SELLER_QUESTION}
            </li>
          )}
          <li>Can I see the service history and the previous MOT certificates?</li>
          {!questions.hasHistory && (
            <li>No recorded MOT history was available for this report. Ask the seller why, and ask to see the paperwork.</li>
          )}
        </ul>
        {test && questions.advisories.length === 0 && (
          <p className="mt-1 text-xs text-slate-500">
            {`No advisories were recorded at the latest test (${formatMonthYear(test.completed_date)}).`}
          </p>
        )}
        <p className="mt-1 text-xs text-slate-500">
          An advisory is a note from a past test. The record does not show whether it has since been dealt with.
        </p>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
        <p className="font-semibold text-slate-900">Get an independent pre-purchase inspection</p>
        <p className="mt-0.5">
          This report is built from recorded MOT history. It is not an inspection and says nothing about the car’s
          current condition. A qualified independent inspection before you commit is worth the cost.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" size="sm" onClick={copy}>
          Copy questions to ask the seller
        </Button>
        <span role="status" aria-live="polite" className="text-sm">
          {copyState === 'copied' && (
            <span className="inline-flex items-center gap-1 font-medium text-green-700">
              <Check className="h-4 w-4" aria-hidden="true" />
              Copied to clipboard.
            </span>
          )}
          {copyState === 'failed' && (
            <span className="font-medium text-red-700">
              Couldn’t copy automatically. Select the text below and copy it yourself.
            </span>
          )}
        </span>
      </div>
      {copyState === 'failed' && (
        <textarea
          readOnly
          aria-label="Questions to ask the seller"
          data-testid="buyer-questions-fallback"
          value={buildSellerQuestionsText(report)}
          onFocus={(event) => event.currentTarget.select()}
          rows={10}
          className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-800"
        />
      )}

      <BuyerMonetisationSlot config={partnerCta} />
    </section>
  );
}
