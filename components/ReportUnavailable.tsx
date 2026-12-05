/**
 * Terminal, non-success state for the /app/report/:token route: the token
 * was expired, not found, or the report couldn't be loaded for some other
 * reason (network/storage/unexpected). Structurally incapable of rendering
 * vehicle data -- its only prop is `reason` -- so a caller can never
 * accidentally leak report contents into an error state.
 */
import React, { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle } from './Icons';
import { Button } from './ui';

export type ReportUnavailableReason = 'expired' | 'not_found' | 'error';

interface ReportUnavailableProps {
  reason: ReportUnavailableReason;
  /**
   * Optional post-commit hook, called once per mount with the fixed reason
   * enum only (never data). Absent for the error-boundary fallback, which is
   * a render failure, not a delivered unavailable view.
   */
  onShown?: (reason: ReportUnavailableReason) => void;
}

const COPY: Record<ReportUnavailableReason, { heading: string; body: string }> = {
  expired: {
    heading: 'This report link has expired',
    body: 'Reports are kept for a limited time. Run a fresh check to get an up-to-date result.',
  },
  not_found: {
    heading: "That report link isn't valid",
    body: 'The link may be incomplete or mistyped.',
  },
  error: {
    heading: "We couldn't load this report",
    body: 'Please check your connection and try again.',
  },
};

const ReportUnavailable: React.FC<ReportUnavailableProps> = ({ reason, onShown }) => {
  const navigate = useNavigate();
  const { heading, body } = COPY[reason];
  const onShownRef = useRef(onShown);
  useEffect(() => {
    onShownRef.current = onShown;
  });

  // Declared after the ref-sync effect above so it always reads the latest callback.
  useEffect(() => {
    onShownRef.current?.(reason);
  }, [reason]);

  return (
    <div className="min-h-screen flex flex-col font-sans text-slate-900 bg-[#F0F0F0]">
      <main className="flex-grow flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-sm p-8 md:p-10 text-center space-y-6">
          <div className="mx-auto w-12 h-12 rounded-full bg-red-50 flex items-center justify-center">
            <AlertCircle className="w-6 h-6 text-red-500" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="font-serif text-2xl font-medium text-slate-900">{heading}</h1>
            <p className="text-slate-600 leading-relaxed">{body}</p>
          </div>
          <Button variant="primary" size="lg" fullWidth onClick={() => navigate('/app')}>
            Check a vehicle
          </Button>
        </div>
      </main>
    </div>
  );
};

export default ReportUnavailable;
