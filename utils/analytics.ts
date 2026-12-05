/**
 * Analytics utility.
 * - Google Ads conversion tracking (gtag)
 * - Umami page views and custom event tracking for funnel visibility
 */

type UmamiPayload = Record<string, unknown>;

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    umami?: {
      track: (
        event?: string | ((props: UmamiPayload) => UmamiPayload),
        data?: Record<string, string | number | boolean>
      ) => void;
    };
  }
}

type ConversionType = 'risk_check' | 'mot_booking' | 'repair_booking' | 'mot_reminder';

function analyticsAllowed(): boolean {
  return (
    typeof window !== 'undefined' &&
    !/^\/app\/report\//i.test(window.location.pathname)
  );
}

const CONVERSION_MAP: Record<ConversionType, { send_to: string; value: number }> = {
  risk_check: {
    send_to: 'AW-17896487388/C81ZCL3WgfQbENzz2tVC',
    value: 1.0,
  },
  mot_booking: {
    send_to: 'AW-17896487388/5dOuCMDWgfQbENzz2tVC',
    value: 5.0,
  },
  repair_booking: {
    send_to: 'AW-17896487388/fe4lCMPWgfQbENzz2tVC',
    value: 5.0,
  },
  mot_reminder: {
    send_to: 'AW-17896487388/Z1LqCJ6Bj_QbENzz2tVC',
    value: 1.0,
  },
};

export function trackConversion(type: ConversionType): void {
  if (!analyticsAllowed()) return;
  const config = CONVERSION_MAP[type];
  if (!config) return;

  if (typeof window !== 'undefined' && window.gtag) {
    try {
      window.gtag('event', 'conversion', {
        send_to: config.send_to,
        value: config.value,
        currency: 'GBP',
      });
    } catch {
      // Analytics is never allowed to break the user operation it observes.
    }
  }
}

// ============================================================================
// Page views (Umami, cookieless)
// ============================================================================

const UMAMI_READY_EVENT = 'autosafe:umami-ready';
let pageViewPending = false;

function sendPageView(): void {
  if (!analyticsAllowed() || !window.umami?.track) return;
  try {
    // Path only: no query string, hash or report token ever reaches Umami.
    // index.html's autosafeUmamiBeforeSend enforces the same rule.
    window.umami.track((props) => ({ ...props, url: window.location.pathname }));
  } catch {
    // Analytics is best-effort and must not alter product behaviour.
  }
}

/**
 * Record a page view for the current route. Umami loads deferred, so a view
 * requested before it is ready is sent once the script's load event fires;
 * views requested while waiting collapse into one for the route current then.
 */
export function trackPageView(): void {
  if (!analyticsAllowed()) return;
  if (window.umami?.track) {
    sendPageView();
    return;
  }
  if (pageViewPending) return;
  pageViewPending = true;
  window.addEventListener(
    UMAMI_READY_EVENT,
    () => {
      pageViewPending = false;
      sendPageView();
    },
    { once: true }
  );
}

// ============================================================================
// Funnel Event Tracking (Umami custom events)
// ============================================================================

type FunnelStep =
  | 'page_view'
  | 'reg_entered'
  | 'report_viewed'
  | 'garage_cta_clicked'
  | 'garage_lead_submitted'
  | 'mot_reminder_submitted'
  | 'email_report_submitted'
  | 'recommendation_viewed'
  | 'motivator_card_viewed'
  | 'secondary_cta_clicked'
  | 'accordion_opened'
  | 'sticky_cta_clicked'
  | 'share_whatsapp'
  | 'share_copy_link'
  | 'risk_category_expanded'
  | 'garage_modal_opened'
  | 'intent_mode_toggled';

const ALLOWED_FUNNEL_DATA_KEYS = new Set([
  'make',
  'model',
  'risk_bucket',
  'risk_percent',
  'primary_action',
  'variant',
  // Fixed vocabularies only (component key, list rank, UI source): never
  // plate, postcode, token or probability.
  'category',
  'rank',
  'trigger_source',
  // Buyer-mode toggle (R12/R14): the two fixed values 'owner' | 'buyer'.
  'from_mode',
  'to_mode',
]);

function sanitizeEventData(
  data?: Record<string, string | number>
): Record<string, string | number> | undefined {
  if (!data) return undefined;
  const safeEntries = Object.entries(data).filter(([key]) => ALLOWED_FUNNEL_DATA_KEYS.has(key));
  return safeEntries.length ? Object.fromEntries(safeEntries) : undefined;
}

/**
 * Track a funnel step via Umami custom events.
 * Events are fire-and-forget; failures are silently ignored.
 */
export function trackFunnel(
  step: FunnelStep,
  data?: Record<string, string | number>
): void {
  if (!analyticsAllowed()) return;

  // Umami custom event tracking
  if (window.umami?.track) {
    try {
      window.umami.track(step, sanitizeEventData(data));
    } catch {
      // Analytics is best-effort and must not alter product behaviour.
    }
  }
}

/**
 * Track report view with vehicle context for funnel analysis.
 */
export function trackReportView(make: string, model: string, riskPercent: number): void {
  trackFunnel('report_viewed', {
    make,
    model,
    risk_bucket: riskPercent > 50 ? 'high' : riskPercent > 30 ? 'medium' : 'low',
  });
}

// ============================================================================
// Lookup events (SITE_SPEC_20261205, RULING R14)
//
// lookup_submitted / lookup_failed describe the *form*, never the person or
// the vehicle: fixed enums and booleans only. The registration, postcode,
// report token and report id are structurally impossible to pass here -- the
// payload is rebuilt from the typed fields, so extra keys are dropped.
// ============================================================================

export type LookupSource = 'home' | 'app' | 'seo_handoff';
export type LookupErrorCode = 'invalid_format' | 'vehicle_not_found' | 'server_error';

export interface LookupSubmittedData {
  source_page: LookupSource;
  is_example_car: boolean;
  has_postcode: boolean;
}

function sendLookupEvent(
  name: 'lookup_submitted' | 'lookup_failed',
  data: Record<string, string | boolean>
): void {
  if (!analyticsAllowed()) return;
  if (!window.umami?.track) return;
  try {
    window.umami.track(name, data);
  } catch {
    // Analytics is best-effort and must not alter product behaviour.
  }
}

export function trackLookupSubmitted(data: LookupSubmittedData): void {
  sendLookupEvent('lookup_submitted', {
    source_page: data.source_page,
    is_example_car: data.is_example_car === true,
    has_postcode: data.has_postcode === true,
  });
}

export function trackLookupFailed(errorCode: LookupErrorCode): void {
  sendLookupEvent('lookup_failed', { error_code: errorCode });
}

/** Map a failed lookup's error code (client or API) to the reviewed enum. */
export function lookupErrorCodeFor(code: string | undefined): LookupErrorCode {
  if (code === 'invalid_registration' || code === 'invalid_format') return 'invalid_format';
  if (code === 'vehicle_not_found') return 'vehicle_not_found';
  return 'server_error';
}
