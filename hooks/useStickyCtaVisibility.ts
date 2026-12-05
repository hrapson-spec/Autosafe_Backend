import { useState, useEffect, RefObject } from 'react';

interface UseStickyCtaVisibilityOptions {
  /** The prediction card's primary action row. The bar is hidden while it is visible or still below the fold. */
  actionsRef: RefObject<HTMLElement | null>;
  /** The reminder/email block the bar scrolls to; the bar is redundant while it is on screen. */
  reminderRef: RefObject<HTMLElement | null>;
  hasSubmitted: boolean;
}

/**
 * Pure decision used by the hook and its tests. The sticky bar appears only
 * after the user has scrolled PAST the primary action buttons (they are above
 * the viewport), so it can never cover the prediction card on first paint.
 */
export function shouldShowStickyCta(state: {
  isMobile: boolean;
  actionsScrolledPast: boolean;
  reminderVisible: boolean;
  hasSubmitted: boolean;
  isKeyboardOpen: boolean;
}): boolean {
  return (
    state.isMobile
    && state.actionsScrolledPast
    && !state.reminderVisible
    && !state.hasSubmitted
    && !state.isKeyboardOpen
  );
}

export function useStickyCtaVisibility({
  actionsRef,
  reminderRef,
  hasSubmitted,
}: UseStickyCtaVisibilityOptions): { showStickyCta: boolean } {
  const [actionsScrolledPast, setActionsScrolledPast] = useState(false);
  const [reminderVisible, setReminderVisible] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState(false);

  // Primary actions: "scrolled past" means not intersecting AND above the viewport.
  useEffect(() => {
    const el = actionsRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setActionsScrolledPast(false);
          return;
        }
        const viewportTop = entry.rootBounds?.top ?? 0;
        setActionsScrolledPast(entry.boundingClientRect.bottom <= viewportTop);
      },
      { threshold: 0 }
    );
    observer.observe(el);

    // An observer only reports when the element enters or leaves the viewport.
    // A jump that skips the viewport entirely (Home/End keys, "tap status bar
    // to scroll to top") moves the element from above to below without a
    // crossing, which would leave the bar stuck over the card. Re-check from
    // the real position on scroll. An element with no layout (zero box) says
    // nothing, so it is ignored.
    const recheck = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      setActionsScrolledPast(rect.bottom <= 0);
    };
    window.addEventListener('scroll', recheck, { passive: true });

    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', recheck);
    };
  }, [actionsRef]);

  // Reminder block in view: no need for a second CTA.
  useEffect(() => {
    const el = reminderRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      ([entry]) => setReminderVisible(entry.isIntersecting),
      { threshold: 0 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [reminderRef]);

  // Track viewport width (the bar is md:hidden, so < 768 px)
  useEffect(() => {
    const checkMobile = () => setIsMobile(window.innerWidth < 768);
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Detect keyboard open via visualViewport
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const initialHeight = vv.height;
    const handleResize = () => {
      const shrink = 1 - vv.height / initialHeight;
      setIsKeyboardOpen(shrink > 0.3);
    };

    vv.addEventListener('resize', handleResize);
    return () => vv.removeEventListener('resize', handleResize);
  }, []);

  return {
    showStickyCta: shouldShowStickyCta({
      isMobile,
      actionsScrolledPast,
      reminderVisible,
      hasSubmitted,
      isKeyboardOpen,
    }),
  };
}
