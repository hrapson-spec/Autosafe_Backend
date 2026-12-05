/**
 * Shared presentation rules for per-component results ("Check these first"
 * and the garage modal).
 *
 * RULING R4 (SITE_SPEC_20261205): component risks are hand-set heuristics
 * (model_v55.py:334-373: base rates x advisory/decay/prior-fail multipliers),
 * not calibrated model outputs. We therefore show rank order and a relative
 * label, never a numeric per-component percentage. SHOW_COMPONENT_PERCENT is
 * the single switch that gates any numeric display; it stays false.
 */

export const SHOW_COMPONENT_PERCENT: boolean = false;

/** Numeric text for a component risk fraction, or null while the switch is off. */
export function componentPercentText(risk: number): string | null {
  return SHOW_COMPONENT_PERCENT ? `${Math.round(risk * 100)}%` : null;
}

/**
 * Relative priority label for a 1-based rank. Prediction components are the
 * vehicle's inspection priorities; comparison components are cohort patterns.
 * The labels are the only place this wording is defined.
 */
export function priorityLabel(rank: number, isPrediction: boolean = true): string {
  if (isPrediction) return rank === 1 ? 'Top priority' : 'Worth checking';
  return rank === 1 ? 'Most common pattern' : 'Also common';
}

/**
 * Practical pre-MOT self-checks per component key (report_service.py's
 * _COMPONENT_FIELDS). Non-diagnostic: they help a driver notice something
 * worth showing a garage; they are not the MOT test and do not predict its
 * outcome. Wording stays consistent with the DVSA MOT inspection manual.
 */
export const COMPONENT_SELF_CHECKS: Record<string, readonly string[]> = {
  brakes: [
    'Press the brake pedal: it should feel firm and not sink slowly towards the floor.',
    'Apply the parking brake on level ground: it should feel firm, without the lever or pedal travelling a long way.',
    'Look at the dashboard: a brake warning light that stays on after the engine starts is worth a garage visit.',
  ],
  suspension: [
    'Press down firmly on each corner of the car. It should settle without bouncing repeatedly.',
    'Listen for knocks or clunks over bumps and when turning.',
    'Look for oily wet patches on the shock absorbers behind each wheel.',
  ],
  tyres: [
    'Check the tread depth. The legal minimum is 1.6 mm across the central three-quarters of the tyre.',
    'Look for cuts, bulges or cords showing on the tyre sidewalls.',
    'Check the pressures against the figures in your handbook.',
  ],
  steering: [
    'With the engine running, turn the wheel gently. It should feel smooth, without stiff spots or a lot of free play.',
    'Notice whether the car pulls to one side on a straight, flat road.',
    'Check the power steering warning light goes out after starting.',
  ],
  visibility: [
    'Look for chips or cracks in the windscreen, especially in your line of sight.',
    'Run the wipers and washers: the blades should clear the screen without smearing.',
    'Check the mirrors are secure and not cracked.',
  ],
  lamps: [
    'With a helper, check every exterior light: dipped and main beam, sidelights, brake lights, indicators and reverse light.',
    'Check the number plate lights work and the lenses are not cracked or filled with water.',
    'Check the hazard warning lights flash at a steady rate.',
  ],
  body: [
    'Open and close every door and the boot. They should latch securely.',
    'Look for sharp edges or damaged panels, and for rust near the mountings for the suspension and seat belts.',
    'Check the number plates are clean, secure and easy to read.',
  ],
};

const GENERIC_SELF_CHECK = 'Look over this area for visible damage, leaks or warning lights before the MOT.';

export function selfChecksFor(key: string): readonly string[] {
  return COMPONENT_SELF_CHECKS[key] ?? [GENERIC_SELF_CHECK];
}

const POSTCODE_STORAGE_KEY = 'autosafe_postcode';
const POSTCODE_PATTERN = /^[A-Z]{1,2}[0-9][0-9A-Z]?\s?[0-9][A-Z]{2}$/i;

/** Session-only postcode memory (RULING R1). Never throws; never sent to analytics. */
export function readStoredPostcode(): string {
  try {
    const value = window.sessionStorage.getItem(POSTCODE_STORAGE_KEY);
    if (value && POSTCODE_PATTERN.test(value.trim())) return value.trim().toUpperCase();
  } catch {
    // Storage can be unavailable (private mode, blocked); fall back to empty.
  }
  return '';
}

export function storePostcode(value: string): void {
  try {
    window.sessionStorage.setItem(POSTCODE_STORAGE_KEY, value.trim().toUpperCase());
  } catch {
    // Best effort only.
  }
}
