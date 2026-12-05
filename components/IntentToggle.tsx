/**
 * "I own this car" / "Thinking of buying it" segmented control (spec 3.2).
 * An ARIA radiogroup with roving tabindex: Tab enters the checked option,
 * arrow keys move and select, Home/End jump to the ends.
 */
import React, { useRef } from 'react';
import type { ReportIntent } from './buyerMode';

const OPTIONS: { value: ReportIntent; label: string }[] = [
  { value: 'owner', label: 'I own this car' },
  { value: 'buyer', label: 'Thinking of buying it' },
];

interface IntentToggleProps {
  value: ReportIntent;
  onChange: (next: ReportIntent) => void;
}

export default function IntentToggle({ value, onChange }: IntentToggleProps) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const select = (index: number) => {
    const next = (index + OPTIONS.length) % OPTIONS.length;
    onChange(OPTIONS[next].value);
    refs.current[next]?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent, index: number) => {
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        event.preventDefault();
        select(index + 1);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        event.preventDefault();
        select(index - 1);
        break;
      case 'Home':
        event.preventDefault();
        select(0);
        break;
      case 'End':
        event.preventDefault();
        select(OPTIONS.length - 1);
        break;
      default:
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label="How are you using this report?"
      data-testid="intent-toggle"
      className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1"
    >
      {OPTIONS.map((option, index) => {
        const checked = option.value === value;
        return (
          <button
            key={option.value}
            ref={(element) => {
              refs.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            onClick={() => onChange(option.value)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2 ${
              checked ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
