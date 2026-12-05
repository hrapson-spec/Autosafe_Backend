import React, { useId, useState } from 'react';
import type { ComponentRiskItemV2 } from '../types';
import { ChevronRight, CarFront, Lightbulb, Tyre, Wrench } from './Icons';
import { trackFunnel } from '../utils/analytics';
import { Button } from './ui';
import { componentPercentText, priorityLabel, selfChecksFor } from './componentPriority';

export const COMPONENT_GUIDANCE: Record<string, string> = {
  body: 'Check mirrors, doors and visible damage',
  brakes: 'Check stopping feel and warning lights',
  lamps: 'Test all exterior lights',
  steering: 'Notice looseness, pulling or warning lights',
  suspension: 'Notice knocks or pulling',
  tyres: 'Check tread and damage',
  visibility: 'Check the windscreen, washers and wipers',
};

function componentIcon(key: string): React.ReactNode {
  const className = 'h-5 w-5';
  switch (key) {
    case 'lamps':
    case 'visibility':
      return <Lightbulb className={className} aria-hidden="true" />;
    case 'suspension':
    case 'steering':
    case 'body':
      return <CarFront className={className} aria-hidden="true" />;
    case 'tyres':
      return <Tyre className={className} aria-hidden="true" />;
    default:
      return <Wrench className={className} aria-hidden="true" />;
  }
}

interface ComponentAccordionProps {
  /** Already sorted, highest priority first. Index + 1 is the rank. */
  items: ComponentRiskItemV2[];
  onGetQuotes?: (item: ComponentRiskItemV2, rank: number) => void;
  /**
   * Extension point for later phases (cost range, linked advisories): rendered
   * inside each expanded panel after the self-checks and before the quote
   * button.
   */
  renderExtras?: (item: ComponentRiskItemV2, rank: number) => React.ReactNode;
  /**
   * Evidence chips rendered under the row title, visible while the row is
   * collapsed (real-record evidence only; never a percentage, R4).
   */
  renderBadges?: (item: ComponentRiskItemV2, rank: number) => React.ReactNode;
  /** Rows shown before the "Show all categories" toggle. Defaults to 3. */
  initialVisibleCount?: number;
}

function ComponentRow({
  item,
  rank,
  onGetQuotes,
  renderExtras,
  renderBadges,
}: {
  item: ComponentRiskItemV2;
  rank: number;
  onGetQuotes?: ComponentAccordionProps['onGetQuotes'];
  renderExtras?: ComponentAccordionProps['renderExtras'];
  renderBadges?: ComponentAccordionProps['renderBadges'];
}) {
  const [open, setOpen] = useState(false);
  const baseId = useId();
  const buttonId = `${baseId}-toggle`;
  const panelId = `${baseId}-panel`;
  const percent = componentPercentText(item.risk);
  const label = priorityLabel(rank);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) trackFunnel('risk_category_expanded', { category: item.key, rank });
  };

  return (
    <li>
      <h3>
        <button
          type="button"
          id={buttonId}
          aria-expanded={open}
          aria-controls={panelId}
          onClick={toggle}
          className="grid w-full grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-3 rounded-lg py-4 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
            {componentIcon(item.key)}
          </span>
          <span className="min-w-0">
            <span className="block font-semibold text-slate-900">{item.label}</span>
            <span className="block text-sm font-normal text-slate-600">
              {COMPONENT_GUIDANCE[item.key] ?? 'Check this area before the MOT'}
            </span>
            {renderBadges?.(item, rank)}
          </span>
          <ChevronRight
            className={`h-5 w-5 text-slate-400 transition-transform duration-200 ${open ? 'rotate-90' : ''}`}
            aria-hidden="true"
          />
        </button>
      </h3>
      <div
        id={panelId}
        role="region"
        aria-labelledby={buttonId}
        hidden={!open}
        className="mb-4 ml-[3.25rem] space-y-3 rounded-lg bg-slate-50 p-4"
      >
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
          {label}
          {percent ? ` · ${percent}` : ''}
        </p>
        <ul className="space-y-2 text-sm leading-relaxed text-slate-700">
          {selfChecksFor(item.key).map((check) => (
            <li key={check} className="flex gap-2">
              <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-slate-400" />
              <span>{check}</span>
            </li>
          ))}
        </ul>
        <p className="text-xs leading-relaxed text-slate-500">
          These are simple things to look at yourself. They are not the MOT test and do not diagnose a fault.
        </p>
        {renderExtras?.(item, rank)}
        {onGetQuotes && (
          <Button variant="secondary" size="sm" onClick={() => onGetQuotes(item, rank)}>
            <Wrench className="h-4 w-4" aria-hidden="true" />
            Get quotes for {item.label}
          </Button>
        )}
      </div>
    </li>
  );
}

export default function ComponentAccordion({
  items,
  onGetQuotes,
  renderExtras,
  renderBadges,
  initialVisibleCount = 3,
}: ComponentAccordionProps) {
  const [showAll, setShowAll] = useState(false);
  const listId = useId();
  const hiddenCount = Math.max(0, items.length - initialVisibleCount);
  const visible = showAll ? items : items.slice(0, initialVisibleCount);

  return (
    <>
      <ol id={listId} className="divide-y divide-slate-100">
        {visible.map((item, index) => (
          <ComponentRow
            key={item.key}
            item={item}
            rank={index + 1}
            onGetQuotes={onGetQuotes}
            renderExtras={renderExtras}
            renderBadges={renderBadges}
          />
        ))}
      </ol>
      {hiddenCount > 0 && (
        <button
          type="button"
          aria-expanded={showAll}
          aria-controls={listId}
          onClick={() => setShowAll((current) => !current)}
          className="mt-2 rounded-lg px-1 py-2 text-sm font-semibold text-slate-700 underline underline-offset-2 hover:text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
        >
          {showAll ? 'Show fewer categories' : 'Show all categories'}
        </button>
      )}
    </>
  );
}
