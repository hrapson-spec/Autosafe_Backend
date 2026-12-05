import React, { useEffect, useRef, useState } from 'react';
import { RegistrationQuery } from '../types';
import { Input, Button } from './ui';

interface HeroFormProps {
  onSubmit: (data: RegistrationQuery) => void;
  isLoading: boolean;
  initialRegistration?: string;
  /**
   * Error code of the most recent failed lookup (owned by the parent). When it
   * is `vehicle_not_found` (or the server's `invalid_registration`) the
   * registration input drops its green "valid format" styling and takes the
   * error border, until the user changes the value.
   */
  lookupErrorCode?: string | null;
  /** id of the parent's error alert; wired to the input via aria-describedby. */
  lookupErrorId?: string;
  /** Called once per rejected (client-side invalid) submit. */
  onInvalidSubmit?: () => void;
  /** Called when "Try an example car" is activated; falls back to a plain link. */
  onTryExample?: () => void;
}

// UK registration plate pattern: 2-8 alphanumeric characters (backend handles detailed format checking)
const UK_REG_PATTERN = /^[A-Z0-9]{2,8}$/i;

export const INVALID_REGISTRATION_MESSAGE = 'Enter a valid UK registration, e.g. AB12 CDE';

const REGISTRATION_REJECTED_CODES = new Set(['vehicle_not_found', 'invalid_registration']);

const compact = (value: string): string => value.replace(/\s/g, '').toUpperCase();

const validateRegistration = (value: string): string | undefined =>
  UK_REG_PATTERN.test(value.replace(/\s/g, '')) ? undefined : INVALID_REGISTRATION_MESSAGE;

const HeroForm: React.FC<HeroFormProps> = ({
  onSubmit,
  isLoading,
  initialRegistration = '',
  lookupErrorCode = null,
  lookupErrorId,
  onInvalidSubmit,
  onTryExample,
}) => {
  const [registration, setRegistration] = useState(initialRegistration);
  const [touched, setTouched] = useState(false);
  // Edit-lock: once the user has typed into the registration field, a
  // changed initialRegistration prop (e.g. a parent re-render triggered by
  // something unrelated) must never overwrite what they've typed.
  const [userEdited, setUserEdited] = useState(false);
  // The compacted value the lookup was rejected for, captured when the
  // parent's error code changes (derived during render, so the styling and the
  // alert appear in the same commit). Styling persists only while the field
  // still holds that value.
  const [rejection, setRejection] = useState<{ code: string | null; value: string | null }>({
    code: null,
    value: null,
  });
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!userEdited) {
      setRegistration(initialRegistration);
    }
  }, [initialRegistration, userEdited]);

  if (rejection.code !== lookupErrorCode) {
    setRejection({
      code: lookupErrorCode,
      value: lookupErrorCode && REGISTRATION_REJECTED_CODES.has(lookupErrorCode) ? compact(registration) : null,
    });
  }
  const rejectedValue = rejection.code === lookupErrorCode ? rejection.value : null;

  const handleRegistrationChange = (value: string) => {
    setUserEdited(true);
    setRegistration(value);
  };

  const registrationError = touched ? validateRegistration(registration) : undefined;
  const lookupRejected = rejectedValue !== null && compact(registration) === rejectedValue;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (isLoading) return;

    if (validateRegistration(registration)) {
      inputRef.current?.focus();
      onInvalidSubmit?.();
      return;
    }
    onSubmit({ registration });
  };

  const handleExampleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!onTryExample) return; // plain navigation to /app/example
    e.preventDefault();
    onTryExample();
  };

  return (
    <div className="hero-form-card w-full max-w-[500px] bg-white rounded-2xl shadow-sm p-8 md:p-10">
      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        <Input
          ref={inputRef}
          id="registration"
          label="Registration Number"
          placeholder="e.g. AB12 CDE"
          value={registration}
          onChange={handleRegistrationChange}
          // Show the format guidance on blur only once something was typed:
          // tabbing past an empty field is not a mistake worth flagging.
          onBlur={() => {
            if (registration) setTouched(true);
          }}
          error={registrationError}
          invalid={lookupRejected}
          describedBy={lookupRejected ? lookupErrorId : undefined}
          success={touched && !registrationError && !lookupRejected}
          maxLength={8}
          uppercase
          required
        />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          loading={isLoading}
          className="mt-4"
        >
          Check This Car
        </Button>

        <p className="text-center">
          <a
            href="/app/example"
            onClick={handleExampleClick}
            className="inline-flex min-h-[44px] items-center px-3 text-sm text-slate-600 underline underline-offset-4 hover:text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900 focus:ring-offset-2 rounded"
          >
            Try an example car
          </a>
        </p>
      </form>
    </div>
  );
};

export default HeroForm;
