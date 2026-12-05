import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import HeroForm, { INVALID_REGISTRATION_MESSAGE } from './HeroForm';

afterEach(() => {
  cleanup();
});

describe('HeroForm: registration-only card', () => {
  it('has no postcode field', () => {
    render(<HeroForm onSubmit={vi.fn()} isLoading={false} />);

    expect(screen.queryByRole('textbox', { name: /postcode/i })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/postcode/i)).not.toBeInTheDocument();
    expect(document.querySelector('#postcode')).toBeNull();
  });

  it('renders the example-car link beneath the CTA', () => {
    render(<HeroForm onSubmit={vi.fn()} isLoading={false} />);

    const link = screen.getByRole('link', { name: 'Try an example car' });
    expect(link).toHaveAttribute('href', '/app/example');
    const button = screen.getByRole('button', { name: /check this car/i });
    expect(button.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('routes the example link through onTryExample without a page load', async () => {
    const user = userEvent.setup();
    const onTryExample = vi.fn();
    render(<HeroForm onSubmit={vi.fn()} isLoading={false} onTryExample={onTryExample} />);

    await user.click(screen.getByRole('link', { name: 'Try an example car' }));
    expect(onTryExample).toHaveBeenCalledTimes(1);
  });
});

describe('HeroForm: prefill', () => {
  it('prefills the registration field from initialRegistration', () => {
    render(<HeroForm onSubmit={vi.fn()} isLoading={false} initialRegistration="AB12CDE" />);

    expect(screen.getByLabelText('Registration Number', { exact: false })).toHaveValue('AB12CDE');
  });
});

describe('HeroForm: edit-lock', () => {
  it('keeps the user-typed registration when initialRegistration changes after an edit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const { rerender } = render(<HeroForm onSubmit={onSubmit} isLoading={false} initialRegistration="AB12CDE" />);

    const regInput = screen.getByLabelText('Registration Number', { exact: false });
    expect(regInput).toHaveValue('AB12CDE');

    await user.clear(regInput);
    await user.type(regInput, 'XY99ZZZ');
    expect(regInput).toHaveValue('XY99ZZZ');

    // Parent re-renders with a brand new one-use prefill value -- the user's
    // own typed value must win.
    rerender(<HeroForm onSubmit={onSubmit} isLoading={false} initialRegistration="NEWVAL12" />);

    expect(screen.getByLabelText('Registration Number', { exact: false })).toHaveValue('XY99ZZZ');
  });

  it('still resyncs from initialRegistration when the user has not edited yet', () => {
    const onSubmit = vi.fn();
    const { rerender } = render(<HeroForm onSubmit={onSubmit} isLoading={false} initialRegistration="AB12CDE" />);

    rerender(<HeroForm onSubmit={onSubmit} isLoading={false} initialRegistration="NEWVAL12" />);

    expect(screen.getByLabelText('Registration Number', { exact: false })).toHaveValue('NEWVAL12');
  });
});

describe('HeroForm: validation', () => {
  it('keeps the button clickable when empty and shows the inline helper on submit', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const onInvalidSubmit = vi.fn();
    render(<HeroForm onSubmit={onSubmit} isLoading={false} onInvalidSubmit={onInvalidSubmit} />);

    const button = screen.getByRole('button', { name: /check this car/i });
    expect(button).toBeEnabled();
    await user.click(button);

    expect(onSubmit).not.toHaveBeenCalled();
    expect(onInvalidSubmit).toHaveBeenCalledTimes(1);
    const input = screen.getByLabelText('Registration Number', { exact: false });
    const message = screen.getByText(INVALID_REGISTRATION_MESSAGE);
    expect(message).toBeInTheDocument();
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', message.id);
    expect(input).toHaveFocus();
  });

  it('shows the same helper for a too-short or malformed registration', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<HeroForm onSubmit={onSubmit} isLoading={false} />);

    const input = screen.getByLabelText('Registration Number', { exact: false });
    await user.type(input, 'A');
    await user.click(screen.getByRole('button', { name: /check this car/i }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText(INVALID_REGISTRATION_MESSAGE)).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, 'AB-12CDE');
    await user.click(screen.getByRole('button', { name: /check this car/i }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText(INVALID_REGISTRATION_MESSAGE)).toBeInTheDocument();
  });

  it('does not flag an empty field on blur, but flags a typed bad value', async () => {
    const user = userEvent.setup();
    render(<HeroForm onSubmit={vi.fn()} isLoading={false} />);

    const input = screen.getByLabelText('Registration Number', { exact: false });
    await user.click(input);
    await user.tab();
    expect(screen.queryByText(INVALID_REGISTRATION_MESSAGE)).not.toBeInTheDocument();

    await user.type(input, 'A');
    await user.tab();
    expect(screen.getByText(INVALID_REGISTRATION_MESSAGE)).toBeInTheDocument();
  });

  it('calls onSubmit with the registration only once it is valid', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(<HeroForm onSubmit={onSubmit} isLoading={false} />);

    await user.type(screen.getByLabelText('Registration Number', { exact: false }), 'AB12CDE');
    await user.click(screen.getByRole('button', { name: /check this car/i }));

    expect(onSubmit).toHaveBeenCalledWith({ registration: 'AB12CDE' });
    expect(Object.keys(onSubmit.mock.calls[0][0])).toEqual(['registration']);
  });
});

describe('HeroForm: lookup not found', () => {
  const input = () => screen.getByLabelText('Registration Number', { exact: false });

  it('shows green success styling for a valid typed value, then swaps it for the error border on vehicle_not_found', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<HeroForm onSubmit={vi.fn()} isLoading={false} lookupErrorId="lookup-error" />);

    await user.type(input(), 'ZZ99ZZZ');
    await user.tab();
    expect(input().className).toContain('border-green-300');
    expect(input()).not.toHaveAttribute('aria-invalid');

    rerender(
      <HeroForm onSubmit={vi.fn()} isLoading={false} lookupErrorCode="vehicle_not_found" lookupErrorId="lookup-error" />
    );

    expect(input().className).not.toContain('border-green-300');
    expect(input().className).toContain('border-red-300');
    expect(input()).toHaveAttribute('aria-invalid', 'true');
    expect(input()).toHaveAttribute('aria-describedby', 'lookup-error');
  });

  it('lifts the error styling once the user changes the registration', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<HeroForm onSubmit={vi.fn()} isLoading={false} initialRegistration="ZZ99ZZZ" />);
    rerender(<HeroForm onSubmit={vi.fn()} isLoading={false} initialRegistration="ZZ99ZZZ" lookupErrorCode="vehicle_not_found" />);
    expect(input().className).toContain('border-red-300');

    await user.type(input(), 'X');
    expect(input().className).not.toContain('border-red-300');
    expect(input()).not.toHaveAttribute('aria-invalid');
  });

  it('does not apply registration error styling for unrelated errors', () => {
    const { rerender } = render(<HeroForm onSubmit={vi.fn()} isLoading={false} initialRegistration="ZZ99ZZZ" />);
    rerender(<HeroForm onSubmit={vi.fn()} isLoading={false} initialRegistration="ZZ99ZZZ" lookupErrorCode="rate_limited" />);
    expect(input().className).not.toContain('border-red-300');
  });
});

describe('HeroForm: isLoading', () => {
  it('disables the submit button while isLoading is true', () => {
    render(<HeroForm onSubmit={vi.fn()} isLoading={true} initialRegistration="AB12CDE" />);

    expect(screen.getByRole('button')).toBeDisabled();
  });
});

describe('HeroForm: non-clearing across parent re-renders', () => {
  it('preserves the typed value across a parent re-render with the same props', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const { rerender } = render(<HeroForm onSubmit={onSubmit} isLoading={false} initialRegistration="AB12CDE" />);

    const regInput = screen.getByLabelText('Registration Number', { exact: false });
    await user.clear(regInput);
    await user.type(regInput, 'XY99ZZZ');

    // Simulates a parent re-render around a submit attempt (isLoading
    // toggling true then false on failure) with initialRegistration
    // unchanged -- must never reset what the user typed.
    rerender(<HeroForm onSubmit={onSubmit} isLoading={true} initialRegistration="AB12CDE" />);
    rerender(<HeroForm onSubmit={onSubmit} isLoading={false} initialRegistration="AB12CDE" />);

    expect(screen.getByLabelText('Registration Number', { exact: false })).toHaveValue('XY99ZZZ');
  });
});
