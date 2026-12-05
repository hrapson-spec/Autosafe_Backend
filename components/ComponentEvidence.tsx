/**
 * Real-record evidence for a "Check these first" row (spec 2.1 / 2.3, R4 / R5):
 * evidence chips under the row title, and the typical price range plus
 * "Noted at your last MOT" lines inside the expanded panel. No numeric
 * per-component percentage appears anywhere here.
 */
import React from 'react';
import type { ComponentRiskItemV2 } from '../types';
import { COST_CAPTION, formatGbpRange } from './motHistory';

export function ComponentBadges({ item }: { item: ComponentRiskItemV2 }) {
  const hasAdvisory = (item.recent_advisories?.length ?? 0) > 0;
  if (!item.failed_before && !hasAdvisory) return null;
  return (
    <span className="mt-1.5 flex flex-wrap gap-1.5">
      {item.failed_before === true && (
        <span className="inline-flex items-center rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">
          Failed here before
        </span>
      )}
      {hasAdvisory && (
        <span className="inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">
          Advisory at last MOT
        </span>
      )}
    </span>
  );
}

export function ComponentExtras({
  item,
  lastTestMonthYear,
}: {
  item: ComponentRiskItemV2;
  /** "Mar 2026" for the latest recorded test, when known. */
  lastTestMonthYear: string | null;
}) {
  const cost = item.typical_cost_gbp;
  const advisories = item.recent_advisories ?? [];
  if (!cost && advisories.length === 0) return null;
  return (
    <div className="space-y-3 border-t border-slate-200 pt-3">
      {advisories.length > 0 && (
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            {lastTestMonthYear ? `Noted at your last MOT (${lastTestMonthYear})` : 'Noted at your last MOT'}
          </p>
          <ul className="mt-1 space-y-1 text-sm text-slate-700">
            {advisories.map((text) => (
              <li key={text} className="flex gap-2">
                <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {cost && (
        <div>
          <p className="text-sm font-semibold text-slate-900">
            Typical UK garage price: {formatGbpRange(cost.min, cost.max)}
            {item.key === 'tyres' ? ' per tyre' : ''}
          </p>
          <p className="text-xs leading-relaxed text-slate-500">{COST_CAPTION}</p>
        </div>
      )}
    </div>
  );
}
