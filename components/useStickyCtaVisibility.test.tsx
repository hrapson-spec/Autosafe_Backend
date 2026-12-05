import React, { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { shouldShowStickyCta, useStickyCtaVisibility } from '../hooks/useStickyCtaVisibility';

type Callback = (entries: Partial<IntersectionObserverEntry>[]) => void;
const observers: { target: Element; callback: Callback }[] = [];

class FakeObserver {
  private callback: Callback;
  constructor(callback: Callback) {
    this.callback = callback;
  }
  observe(target: Element) {
    observers.push({ target, callback: this.callback });
  }
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

function Harness({ hasSubmitted = false }: { hasSubmitted?: boolean }) {
  const actionsRef = useRef<HTMLDivElement>(null);
  const reminderRef = useRef<HTMLDivElement>(null);
  const { showStickyCta } = useStickyCtaVisibility({ actionsRef, reminderRef, hasSubmitted });
  return (
    <>
      <div ref={actionsRef} data-testid="actions" />
      <div ref={reminderRef} data-testid="reminder" />
      <span data-testid="state">{showStickyCta ? 'shown' : 'hidden'}</span>
    </>
  );
}

function fire(testId: string, entry: Partial<IntersectionObserverEntry>) {
  const target = screen.getByTestId(testId);
  const match = observers.filter((o) => o.target === target).pop();
  expect(match).toBeDefined();
  act(() => match!.callback([entry]));
}

const ABOVE = { isIntersecting: false, boundingClientRect: { bottom: -20 } as DOMRectReadOnly, rootBounds: { top: 0 } as DOMRectReadOnly };
const BELOW = { isIntersecting: false, boundingClientRect: { bottom: 1200 } as DOMRectReadOnly, rootBounds: { top: 0 } as DOMRectReadOnly };
const VISIBLE = { isIntersecting: true, boundingClientRect: { bottom: 400 } as DOMRectReadOnly, rootBounds: { top: 0 } as DOMRectReadOnly };

describe('shouldShowStickyCta', () => {
  const base = { isMobile: true, actionsScrolledPast: true, reminderVisible: false, hasSubmitted: false, isKeyboardOpen: false };
  it('needs every condition', () => {
    expect(shouldShowStickyCta(base)).toBe(true);
    expect(shouldShowStickyCta({ ...base, isMobile: false })).toBe(false);
    expect(shouldShowStickyCta({ ...base, actionsScrolledPast: false })).toBe(false);
    expect(shouldShowStickyCta({ ...base, reminderVisible: true })).toBe(false);
    expect(shouldShowStickyCta({ ...base, hasSubmitted: true })).toBe(false);
    expect(shouldShowStickyCta({ ...base, isKeyboardOpen: true })).toBe(false);
  });
});

describe('useStickyCtaVisibility', () => {
  beforeEach(() => {
    observers.length = 0;
    vi.stubGlobal('IntersectionObserver', FakeObserver);
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('is hidden on first paint and while the action buttons are visible or still below the fold', () => {
    render(<Harness />);
    expect(screen.getByTestId('state')).toHaveTextContent('hidden');
    fire('actions', BELOW);
    expect(screen.getByTestId('state')).toHaveTextContent('hidden');
    fire('actions', VISIBLE);
    expect(screen.getByTestId('state')).toHaveTextContent('hidden');
  });

  it('appears once the action buttons have scrolled above the viewport and hides again when they return', () => {
    render(<Harness />);
    fire('actions', ABOVE);
    expect(screen.getByTestId('state')).toHaveTextContent('shown');
    fire('actions', VISIBLE);
    expect(screen.getByTestId('state')).toHaveTextContent('hidden');
  });

  it('hides while the reminder block is on screen', () => {
    render(<Harness />);
    fire('actions', ABOVE);
    fire('reminder', VISIBLE);
    expect(screen.getByTestId('state')).toHaveTextContent('hidden');
    fire('reminder', BELOW);
    expect(screen.getByTestId('state')).toHaveTextContent('shown');
  });

  it('re-checks the real position on scroll so a jump that skips the viewport cannot leave the bar stuck', () => {
    render(<Harness />);
    fire('actions', ABOVE);
    expect(screen.getByTestId('state')).toHaveTextContent('shown');
    // Home key: actions go from above the viewport to below it with no intersection change.
    const target = screen.getByTestId('actions');
    target.getBoundingClientRect = () => ({ top: 780, bottom: 870, width: 300, height: 90 }) as DOMRect;
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    expect(screen.getByTestId('state')).toHaveTextContent('hidden');
  });

  it('ignores scroll events for an element that has no layout', () => {
    render(<Harness />);
    fire('actions', ABOVE);
    act(() => {
      window.dispatchEvent(new Event('scroll'));
    });
    expect(screen.getByTestId('state')).toHaveTextContent('shown');
  });

  it('stays hidden on wide viewports', () => {
    Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true, writable: true });
    render(<Harness />);
    fire('actions', ABOVE);
    expect(screen.getByTestId('state')).toHaveTextContent('hidden');
  });
});
