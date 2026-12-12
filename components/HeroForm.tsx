import React, { useEffect, useRef, useState } from 'react';
import { RegistrationQuery } from '../types';

interface HeroFormProps {
  onSubmit: (data: RegistrationQuery) => void;
  isLoading: boolean;
  initialRegistration?: string;
}

function displayRegistration(raw: string, deleting = false): string {
  const upper = raw.toUpperCase();
  const compact = upper.replace(/\s/g, '');
  if (!deleting && /^[A-Z]{2}\d{2}[A-Z]{1,3}$/.test(compact)) {
    return compact.slice(0, 4) + ' ' + compact.slice(4);
  }
  return upper;
}

export default function HeroForm({ onSubmit, isLoading, initialRegistration = '' }: HeroFormProps) {
  const input = useRef<HTMLInputElement>(null);
  const edited = useRef(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!edited.current && input.current) input.current.value = displayRegistration(initialRegistration);
  }, [initialRegistration]);

  useEffect(() => {
    const matches = (query: string) => window.matchMedia?.(query).matches;
    if (matches('(min-width: 651px)') && (matches('(pointer: fine)') || navigator.maxTouchPoints === 0)
        && document.activeElement === document.body) {
      input.current?.focus({ preventScroll: true });
    }
  }, []);

  function format(field: HTMLInputElement, deleting: boolean) {
    const raw = field.value;
    const value = displayRegistration(raw, deleting);
    if (raw === value) return;
    const caret = field.selectionStart ?? raw.length;
    let nextCaret = caret;
    if (value !== raw.toUpperCase()) {
      const prefix = raw.slice(0, caret);
      const count = prefix.replace(/\s/g, '').length;
      nextCaret = count + Number(count > 4 || (count === 4 && /\s$/.test(prefix)));
    }
    field.value = value;
    field.setSelectionRange(nextCaret, nextCaret);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (isLoading || !input.current) return;
    const registration = input.current.value.toUpperCase().replace(/\s/g, '');
    if (!/^[A-Z0-9]{2,8}$/.test(registration)) {
      setError(!registration ? 'Registration is required' : registration.length < 2
        ? 'Registration is too short' : 'Enter a valid UK registration (2-8 characters)');
      input.current.focus();
      return;
    }
    onSubmit({ registration, postcode: '' });
  }

  return (
    <form onSubmit={submit} noValidate>
      <label htmlFor="registration">Registration Number</label>
      <input id="registration" ref={input} autoCapitalize="characters" autoComplete="off"
        spellCheck={false} placeholder="E.G. AB12 CDE" required
        aria-invalid={error ? true : undefined} aria-describedby={error ? 'registration-error' : undefined}
        onChange={event => {
          edited.current = true;
          setError('');
          const native = event.nativeEvent as InputEvent;
          if (!native.isComposing) format(event.currentTarget, native.inputType?.startsWith('delete') ?? false);
        }}
        onCompositionEnd={event => format(event.currentTarget, false)}
      />
      <button type="submit" disabled={isLoading}>{isLoading ? 'Loading…' : 'CHECK THIS CAR'}</button>
      {error && <p className="feedback" role="alert" id="registration-error">{error}</p>}
    </form>
  );
}
