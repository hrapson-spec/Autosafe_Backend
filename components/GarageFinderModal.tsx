import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { ReportV2, GarageLeadSubmission } from '../types';
import { submitGarageLead } from '../services/autosafeApi';
import { trackConversion } from '../utils/analytics';
import { getAllVariants } from '../utils/experiments';
import { reportRateDisplay } from './ReportCopy';
import { X, MapPin, Mail, Car, AlertTriangle, Heart, Phone, Clock } from './Icons';
import { Input, Button } from './ui';
import { componentPercentText, priorityLabel, readStoredPostcode, storePostcode } from './componentPriority';

interface GarageFinderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmitSuccess: () => void;
  report: ReportV2;
  postcode?: string;
  ctaText?: string;
  /** Component key (e.g. 'brakes') the user asked quotes for; shown and sent first. */
  focusComponent?: string | null;
}

// UK postcode pattern
const UK_POSTCODE_PATTERN = /^[A-Z]{1,2}[0-9][0-9A-Z]?\s?[0-9][A-Z]{2}$/i;

// Map canonical component keys (report_service.py's _COMPONENT_FIELDS: brakes,
// suspension, tyres, steering, visibility, lamps, body) to plain-language
// issue descriptions pre-filled into the garage lead's "tell the garage
// about" list.
const FAULT_TO_SUBJECT: Record<string, string> = {
  brakes: 'Inspect brakes',
  suspension: 'Inspect suspension',
  steering: 'Inspect steering',
  tyres: 'Inspect tyres',
  visibility: 'Inspect visibility items',
  lamps: 'Inspect lamps and electrics',
  body: 'Inspect body and chassis',
};

// A prediction's components are the model's inspection priorities for this
// vehicle; a comparison's are cohort patterns. Neither is a diagnosis.
const faultToIssue = (key: string, isPrediction: boolean): string | undefined => {
  const subject = FAULT_TO_SUBJECT[key];
  if (!subject) return undefined;
  return isPrediction
    ? `${subject} — inspection priority, not a diagnosed fault`
    : `${subject} — comparison pattern only, not a diagnosed fault`;
};

const URGENCY_OPTIONS = [
  { value: 'exploring', label: 'Just exploring', desc: 'Getting quotes for now' },
  { value: 'this_week', label: 'Soon', desc: 'Ideally within the next few weeks' },
  { value: 'asap', label: 'Urgent', desc: 'I need this fixed quickly' },
] as const;

const validateEmail = (value: string): string | undefined => {
  if (!value) return 'Email is required';
  if (!value.includes('@')) return 'Enter a valid email address';
  const [local, domain] = value.split('@');
  if (!local || !domain || !domain.includes('.')) {
    return 'Enter a valid email address';
  }
  return undefined;
};

const validatePostcode = (value: string): string | undefined => {
  if (!value) return 'Postcode is required';
  if (value.length < 3) return 'Postcode is too short';
  if (!UK_POSTCODE_PATTERN.test(value.replace(/\s/g, ''))) {
    return 'Enter a valid UK postcode';
  }
  return undefined;
};

/** Days from `now` until an ISO date/datetime string. Null-safe: undefined
 * when the date is unknown. Duplicated from ReportDashboard.tsx /
 * MotReminderCapture.tsx -- each file that needs MOT-day math computes it
 * inline from the same source-of-truth date field, per the "compute days
 * inline, null-safe" instruction; not hoisted into ReportCopy.tsx since that
 * module is deliberately pure/time-independent copy logic, not owned by this
 * pass. */
function daysUntil(dateIso: string | null, now: number = Date.now()): number | undefined {
  if (!dateIso) return undefined;
  const diffMs = new Date(dateIso).getTime() - now;
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

const GarageFinderModal: React.FC<GarageFinderModalProps> = ({
  isOpen,
  onClose,
  onSubmitSuccess,
  report,
  postcode: postcodeProp,
  ctaText,
  focusComponent = null,
}) => {
  const [email, setEmail] = useState('');
  const [postcode, setPostcode] = useState(postcodeProp ?? readStoredPostcode());
  const [phone, setPhone] = useState('');
  const [description, setDescription] = useState('');
  const [urgency, setUrgency] = useState('');
  const [consentGiven, setConsentGiven] = useState(false);
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState({
    email: false,
    postcode: false,
    consent: false,
  });
  const [issueItems, setIssueItems] = useState<string[]>([]);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  // Single failure-rate derivation for display/CTA thresholds. Never rename
  // a second score derived from the same arithmetic.
  const risk = reportRateDisplay(report);

  // components.items arrives in a fixed display order (brakes, suspension,
  // tyres, steering, visibility, lamps, body), not risk-sorted -- rank
  // client-side for "top risks" (modal summary + lead payload). Empty
  // whenever components.available is false, never a fabricated list.
  const sortedItems = report.components.available && report.components.items
    ? [...report.components.items].sort((a, b) => b.risk - a.risk)
    : [];
  const topRisks = sortedItems.slice(0, 3);
  const isPrediction = report.result_kind === 'vehicle_prediction';
  // Display order: a component the user asked about goes first, even when it
  // ranks outside the top 3 (it is prepended, de-duplicated); labels still
  // reflect its true rank (RULING R4: relative label, never a percentage).
  const focusIndex = focusComponent
    ? sortedItems.findIndex((item) => item.key === focusComponent)
    : -1;
  const displayRisks = [
    ...(focusIndex >= 0 ? [{ item: sortedItems[focusIndex], rank: focusIndex + 1 }] : []),
    ...topRisks
      .map((item, index) => ({ item, rank: index + 1 }))
      .filter(({ item }) => item.key !== focusComponent),
  ];
  const hasRisks = displayRisks.length > 0;

  // Check if step 1 is complete (email + postcode valid)
  const step1Complete = !validateEmail(email) && !validatePostcode(postcode);

  // Build issue items from top risks
  useEffect(() => {
    if (isOpen) {
      if (postcodeProp) {
        setPostcode(postcodeProp);
      } else {
        const stored = readStoredPostcode();
        if (stored) setPostcode((current) => current || stored);
      }

      // Map top risks to plain-language issues
      const issues: string[] = [];
      displayRisks.forEach(({ item }) => {
        const issue = faultToIssue(item.key, report.result_kind === 'vehicle_prediction');
        if (issue) {
          issues.push(issue);
        }
      });

      // Safe fallback when no faults map (includes: no component evidence at all)
      if (issues.length === 0) {
        issues.push('Pre-MOT check / general inspection');
      }

      setIssueItems(issues);

      // Set default urgency
      const daysUntilMotExpiry = daysUntil(report.mot.expiry_date);
      if (daysUntilMotExpiry !== undefined && daysUntilMotExpiry <= 30) {
        setUrgency('this_week');
      } else if (risk.value > 50) {
        setUrgency('this_week');
      } else {
        setUrgency('exploring');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Remember the trigger, auto-focus the email input, and return focus to the
  // trigger on close.
  useEffect(() => {
    if (!isOpen) return;
    triggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const timer = setTimeout(() => {
      // Never take focus from a field the user is already in: if focus has
      // moved inside the dialog (to anything but the dialog itself), keep it.
      const root = dialogRef.current;
      const active = document.activeElement;
      if (root && active && active !== root && root.contains(active)) return;
      (emailInputRef.current ?? root)?.focus();
    }, 100);
    return () => {
      clearTimeout(timer);
      const trigger = triggerRef.current;
      triggerRef.current = null;
      if (trigger && trigger.isConnected) trigger.focus();
    };
  }, [isOpen]);

  // Keep a valid postcode for the rest of the session (RULING R1; session only).
  useEffect(() => {
    if (!validatePostcode(postcode)) storePostcode(postcode);
  }, [postcode]);

  // Lock body scroll when modal is open
  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [isOpen]);

  // While this aria-modal dialog is open the cookie banner must not sit over it
  // (it would cover the submit button). The consent CSS hides the banner while
  // this attribute is present and it returns when the dialog closes. Hiding is
  // presentational only: it records no consent decision.
  useEffect(() => {
    if (!isOpen) return;
    const root = document.documentElement;
    root.setAttribute('data-as-modal-open', '');
    return () => root.removeAttribute('data-as-modal-open');
  }, [isOpen]);

  // Handle Escape key
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [isOpen, onClose]);

  // Focus trap: Tab and Shift+Tab cycle inside the dialog.
  const handleDialogKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return;
    const root = dialogRef.current;
    if (!root) return;
    const focusable = Array.from(
      root.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((el) => !el.closest('[inert]'));
    if (focusable.length === 0) {
      e.preventDefault();
      root.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === root || !root.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !root.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  };

  const removeIssue = (index: number) => {
    setIssueItems(prev => prev.filter((_, i) => i !== index));
  };

  const emailError = touched.email ? validateEmail(email) : undefined;
  const postcodeError = touched.postcode ? validatePostcode(postcode) : undefined;
  const consentError = touched.consent && !consentGiven
    ? 'You must consent to proceed'
    : undefined;

  const isFormValid =
    !validateEmail(email) &&
    !validatePostcode(postcode) &&
    consentGiven &&
    !isSubmitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched({
      email: true,
      postcode: true,
      consent: true,
    });

    if (!isFormValid) return;

    setIsSubmitting(true);
    setError(null);

    try {
      const mileageValue = report.mileage.effective_value;
      const lead: GarageLeadSubmission = {
        email: email.toLowerCase().trim(),
        postcode: postcode.toUpperCase().trim(),
        phone: phone.trim() || undefined,
        lead_type: 'garage',
        services_requested: issueItems.map(i => i.toLowerCase()),
        description: description.trim() || undefined,
        urgency,
        consent_given: true,
        vehicle: {
          make: report.vehicle.make,
          model: report.vehicle.model,
          year: report.vehicle.year,
          // mileage: included only when a real value is known -- a null
          // effective_value (mileage.source === 'missing') must never become
          // a fabricated 0 or an omitted-but-still-numeric field.
          ...(mileageValue !== null ? { mileage: mileageValue } : {}),
          mileage_source: report.mileage.source,
        },
        risk_data: {
          failure_risk: report.risk.failure_risk,
          match_scope: report.evidence.match_scope,
          top_risks: displayRisks.map(({ item }) => item.key),
        },
        experiment_variant: getAllVariants() || undefined,
        // NOTE: no registration field -- backend LeadSubmission (main.py) has
        // none. Known product gap, not filled in here; see the parent
        // report's flags for the orchestrator.
      };

      await submitGarageLead(lead);
      trackConversion('repair_booking');
      onSubmitSuccess();
      onClose();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Something went wrong';
      setError(message + '. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOverlayClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) {
      onClose();
    }
  };

  if (!isOpen) return null;

  // Portalled to <body> so no ancestor transform (e.g. the page's fade-in
  // animation) can become the containing block of this fixed overlay.
  return createPortal(
    <div
      className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
      onClick={handleOverlayClick}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        tabIndex={-1}
        onKeyDown={handleDialogKeyDown}
        className="bg-white rounded-2xl shadow-xl max-w-md w-full max-h-[90vh] flex flex-col outline-none"
      >
        {/* Fixed header */}
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <h2 id="modal-title" className="text-xl font-semibold text-slate-900">
            Get matched with a garage
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="-mr-2 p-2 hover:bg-slate-100 rounded-full transition-colors focus:ring-2 focus:ring-slate-900 focus:ring-offset-2"
            aria-label="Close modal"
          >
            <X className="w-5 h-5 text-slate-500" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col" noValidate>
        {/* Scrollable middle */}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Vehicle Summary */}
          <div className="flex items-center gap-3">
            <div className="p-2 bg-slate-100 rounded-lg">
              <Car className="w-5 h-5 text-slate-600" />
            </div>
            <div>
              <p className="text-sm text-slate-600">Your vehicle</p>
              <p className="font-semibold text-slate-900">
                {report.vehicle.year ? `${report.vehicle.year} ` : ''}{report.vehicle.make} {report.vehicle.model}
              </p>
            </div>
          </div>

          {/* Risk Summary */}
          {!report.components.available ? (
            <div className="bg-slate-50 rounded-lg p-4">
              <p className="text-sm text-slate-600">
                No component breakdown is available for this report.
              </p>
            </div>
          ) : hasRisks ? (
            <div className="bg-slate-50 rounded-lg p-4">
              <p className="text-sm text-slate-600 mb-2">
                {report.result_kind === 'vehicle_prediction'
                  ? 'Inspection priorities, not diagnosed faults'
                  : 'Comparison patterns, not diagnosed faults'}
              </p>
              <div className="space-y-2">
                {displayRisks.map(({ item, rank }) => {
                  const percent = componentPercentText(item.risk);
                  return (
                    <div key={item.key} className="flex items-center gap-2">
                      <AlertTriangle className={`w-4 h-4 ${
                        rank === 1 ? 'text-red-500' : 'text-yellow-500'
                      }`} aria-hidden="true" />
                      <span className="text-sm text-slate-700">{item.label}</span>
                      <span className={`text-xs px-2 py-0.5 rounded-full ${
                        rank === 1
                          ? 'bg-red-100 text-red-700'
                          : 'bg-yellow-100 text-yellow-700'
                      }`}>
                        {priorityLabel(rank, isPrediction)}
                        {percent ? ` · ${percent}` : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="bg-slate-50 rounded-lg p-4">
              <div className="flex items-center gap-2">
                <Heart className="w-4 h-4 text-slate-600" aria-hidden="true" />
                <p className="text-sm text-slate-700 font-medium">No component pattern is available</p>
              </div>
              <p className="text-xs text-slate-600 mt-1">
                This does not confirm the condition of your car; a physical inspection can.
              </p>
            </div>
          )}

          <p className="text-slate-600 text-sm">
            Enter your details and we'll find the right mechanic for your car.
          </p>

            {/* Step 1: Email + Postcode (always visible) */}
            <div className="space-y-3">
              <Input
                ref={emailInputRef}
                id="garage-email"
                label="Email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={setEmail}
                onBlur={() => setTouched(t => ({ ...t, email: true }))}
                error={emailError}
                success={touched.email && !emailError}
                required
                icon={<Mail className="w-3.5 h-3.5 text-slate-500" />}
              />

              <Input
                id="garage-postcode"
                label="Postcode"
                placeholder="e.g. SW1A 1AA"
                value={postcode}
                onChange={setPostcode}
                onBlur={() => setTouched(t => ({ ...t, postcode: true }))}
                error={postcodeError}
                success={touched.postcode && !postcodeError}
                maxLength={10}
                uppercase
                required
                icon={<MapPin className="w-3.5 h-3.5 text-slate-500" />}
              />
            </div>

            {/* Step 2: Revealed after email + postcode are valid */}
            <div
              inert={!step1Complete}
              className={`space-y-5 transition-all duration-500 ease-in-out ${
                step1Complete
                  ? 'max-h-[2000px] opacity-100'
                  : 'max-h-0 opacity-0 overflow-hidden'
              }`}
            >
              {/* Phone (recommended, not required) */}
              <Input
                id="garage-phone"
                label="Phone (recommended for faster response)"
                type="tel"
                placeholder="e.g. 07700 900000"
                value={phone}
                onChange={setPhone}
                maxLength={20}
                icon={<Phone className="w-3.5 h-3.5 text-slate-500" />}
              />

              {/* Issue Bullets from top risks */}
              <div>
                <p className="text-sm font-medium text-slate-800 mb-2">We'll tell the garage about:</p>
                <div className="space-y-2">
                  {issueItems.map((issue, idx) => (
                    <div key={idx} className="flex items-center justify-between bg-slate-50 rounded-lg px-3 py-2">
                      <span className="text-sm text-slate-700">{issue}</span>
                      <button
                        type="button"
                        onClick={() => removeIssue(idx)}
                        className="text-xs text-slate-400 hover:text-red-500 transition-colors ml-2 min-h-[44px] min-w-[44px] flex items-center justify-center"
                        aria-label={`Remove: ${issue}`}
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Free-text (visible, not collapsed) */}
              <div>
                <label htmlFor="garage-description" className="block text-sm text-slate-600 mb-1.5 ml-1">
                  Anything else the garage should know?
                </label>
                <textarea
                  id="garage-description"
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  placeholder="e.g. Grinding noise when braking, car pulling to the left..."
                  maxLength={1000}
                  rows={3}
                  className="w-full px-4 py-3 bg-white border border-slate-200 rounded-lg appearance-none transition-all text-slate-900 placeholder-slate-400 focus:ring-2 focus:ring-slate-900 focus:ring-offset-2 focus:border-slate-900 text-sm resize-none"
                />
                <p className="text-xs text-slate-400 mt-1 ml-1">{description.length}/1000</p>
              </div>

              {/* 3-option urgency */}
              <fieldset>
                <legend className="text-sm font-medium text-slate-800 mb-2">
                  <Clock className="w-3.5 h-3.5 text-slate-500 inline mr-1" aria-hidden="true" />
                  How urgent is this?
                </legend>
                <div className="grid grid-cols-3 gap-2">
                  {URGENCY_OPTIONS.map(option => {
                    const isSelected = urgency === option.value;
                    return (
                      <label
                        key={option.value}
                        className={`flex flex-col items-center text-center px-3 py-3 rounded-lg border cursor-pointer transition-all ${
                          isSelected
                            ? 'border-slate-900 bg-slate-50'
                            : 'border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <input
                          type="radio"
                          name="urgency"
                          value={option.value}
                          checked={isSelected}
                          onChange={e => setUrgency(e.target.value)}
                          className="sr-only"
                        />
                        <span className={`text-sm ${isSelected ? 'text-slate-900 font-medium' : 'text-slate-700'}`}>
                          {option.label}
                        </span>
                        <p className="text-[11px] text-slate-500 mt-0.5">{option.desc}</p>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              {/* Consent */}
              <div className="border-t border-slate-100 pt-4 space-y-3">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={consentGiven}
                    onChange={e => {
                      setConsentGiven(e.target.checked);
                      if (!touched.consent) setTouched(t => ({ ...t, consent: true }));
                    }}
                    className="sr-only"
                  />
                  <span className={`mt-0.5 w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0 transition-colors ${
                    consentGiven
                      ? 'bg-slate-900 border-slate-900'
                      : consentError
                      ? 'border-red-400'
                      : 'border-slate-300'
                  }`}>
                    {consentGiven && (
                      <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </span>
                  <span className="text-sm text-slate-600">
                    I agree AutoSafe may share my details with selected local garages so they can contact me about this request.{' '}
                    <a
                      href="/privacy"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-600 hover:underline"
                      onClick={e => e.stopPropagation()}
                    >
                      Privacy notice
                    </a>
                  </span>
                </label>
                {consentError && (
                  <p className="ml-8 text-sm text-red-600" role="alert">
                    {consentError}
                  </p>
                )}

                {/* Marketing consent (optional, unticked) */}
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={marketingConsent}
                    onChange={e => setMarketingConsent(e.target.checked)}
                    className="sr-only"
                  />
                  <span className={`mt-0.5 w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0 transition-colors ${
                    marketingConsent
                      ? 'bg-slate-900 border-slate-900'
                      : 'border-slate-300'
                  }`}>
                    {marketingConsent && (
                      <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                  </span>
                  <span className="text-sm text-slate-500">
                    Send me occasional tips about maintaining my vehicle.
                  </span>
                </label>
              </div>
            </div>
        </div>

        {/* Fixed footer: error and primary CTA stay visible while the middle scrolls */}
        <div className="shrink-0 space-y-3 border-t border-slate-100 px-6 py-4">
            {error && (
              <div className="bg-red-50 text-red-700 px-4 py-3 rounded-lg text-sm" role="alert">
                {error}
              </div>
            )}

            <Button
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              loading={isSubmitting}
              disabled={!isFormValid}
            >
              {ctaText || (risk.value > 50
                ? 'Request a pre-MOT inspection'
                : risk.value > 30
                ? 'Book a pre-MOT check'
                : 'Find Garages Near Me'
              )}
            </Button>
        </div>
        </form>
      </div>
    </div>,
    document.body
  );
};

export default GarageFinderModal;
