import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { Routes, Route as RouterRoute, Link, useLocation, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import HeroForm from './components/HeroForm';
import './components/HomePage.css';
import { FileText } from 'lucide-react';

const ReportScreen = lazy(() => import('./components/ReportScreen'));
const PrivacyPage = lazy(() => import('./components/PrivacyPage'));
const TermsPage = lazy(() => import('./components/TermsPage'));
const MOTChecklist = lazy(() => import('./components/guides').then(m => ({ default: m.MOTChecklist })));
const CommonFailures = lazy(() => import('./components/guides').then(m => ({ default: m.CommonFailures })));
const WhenMOTDue = lazy(() => import('./components/guides').then(m => ({ default: m.WhenMOTDue })));
import { RegistrationQuery, PublicStats } from './types';
import { getPublicStats } from './services/autosafeApi';
import { createReport } from './services/reportApi';
import { ReportApiError, mapErrorToMessage } from './services/errorMessages';
import { AlertCircle, BrainCircuit, Route } from './components/Icons';
import { Logo } from './components/Logo';
import { trackConversion, trackFunnel, trackPageView } from './utils/analytics';
import { checkErrorCategory, emitAcquisitionEvent, newOperationId } from './utils/acquisitionEvents';

interface HomePageProps {
  onSubmit: (data: RegistrationQuery) => void;
  isLoading: boolean;
  errorMessage: string | null;
  stats: PublicStats | null;
  initialRegistration: string;
}

function consumePendingRegistration(): string {
  if (typeof window === 'undefined') return '';
  try {
    const raw = window.sessionStorage.getItem('autosafe_pending_registration') || '';
    window.sessionStorage.removeItem('autosafe_pending_registration');
    const normalized = raw.replace(/\s/g, '').toUpperCase();
    return /^[A-Z0-9]{2,8}$/.test(normalized) ? normalized : '';
  } catch {
    return '';
  }
}

// Hoisted to module scope so it has a stable component identity across App
// re-renders (e.g. `stats` resolving, `loading`/`errorMessage` changing).
// It previously lived inside App's render body, which meant every App
// re-render created a brand-new HomePage function/component type -- React
// treated that as a different component and unmounted+remounted the whole
// subtree, including HeroForm, wiping any text the user had already typed.
// Props-driven + module scope fixes that: same function reference every
// render, so React updates in place instead of remounting.
function HomePage({ onSubmit, isLoading, errorMessage, stats, initialRegistration }: HomePageProps) {
  return (
    <div className="autosafe-home">
      <Helmet>
        <title>AutoSafe | MOT Records &amp; Evidence</title>
        <meta name="description" content="Check recorded MOT history, understand the evidence behind your result, and prepare for your next test. Estimates and comparisons are clearly labelled." />
        <meta property="og:title" content="Check your MOT record and understand the evidence." />
        <meta property="og:description" content="Recorded MOT history and clearly labelled results to help you prepare. A report cannot inspect your car or guarantee its next MOT result." />
        <link rel="canonical" href="https://www.autosafe.one/" />
      </Helmet>
      <header>
        <Link to="/app" aria-label="AutoSafe - Return to home"><Logo />AutoSafe</Link>
      </header>

      <main id="main-content">
        <h1>Will your car fail its MOT?</h1>
        <p className="intro"><em>
          Fix it before they find it.
        </em></p>
        <HeroForm onSubmit={onSubmit} isLoading={isLoading} initialRegistration={initialRegistration} />
        <p className="reassurance">
          <span>{stats ? `${stats.mot_records} recorded MOT tests analysed` : 'Recorded DVSA MOT tests'}</span>
          {' · '}<span>Free &amp; instant</span>
        </p>
        <div className="features" role="region" aria-label="Report benefits" tabIndex={0}>
          <section>
            <span className="icon" aria-hidden="true"><FileText /></span>
            <h2>Review your MOT history</h2>
            <p>See past failures, advisories, and mileage from DVSA records—and we’ll flag any gaps.</p>
          </section>
          <section>
            <span className="icon" aria-hidden="true"><BrainCircuit /></span>
            <h2>Understand your result</h2>
            <p>We show you what’s on record and explain when a result is an estimate or a comparison with other cars.</p>
          </section>
          <section>
            <span className="icon" aria-hidden="true"><Route /></span>
            <h2>Prepare for your next MOT</h2>
            <p>We look at your MOT history and explain what it means for your car’s future, so you know what to ask a garage to check.</p>
          </section>
        </div>
        {errorMessage && (
          <div
            className="fixed bottom-8 left-1/2 transform -translate-x-1/2 bg-white text-red-600 px-6 py-3 rounded-full shadow-lg border border-red-100 flex items-center gap-2 z-50"
            role="alert"
          >
            <AlertCircle className="w-5 h-5" aria-hidden="true" />
            {errorMessage}
          </div>
        )}
      </main>
      <footer className="text-center space-y-8 opacity-80">
        <div className="text-[10px] md:text-xs text-slate-400 max-w-md mx-auto leading-relaxed uppercase tracking-widest font-medium">
          Contains public sector information licensed under the Open Government Licence v3.0.
          <br />
          Data from DVSA • Not official government advice.
        </div>
        <div className="flex justify-center gap-4 text-xs text-slate-600 font-semibold tracking-widest uppercase">
          <Link to="/app/terms" className="hover:text-slate-900 transition-colors py-2 px-3 min-h-[44px] flex items-center focus:ring-2 focus:ring-slate-900 focus:ring-offset-2 rounded">Terms</Link>
          <Link to="/app/privacy" className="hover:text-slate-900 transition-colors py-2 px-3 min-h-[44px] flex items-center focus:ring-2 focus:ring-slate-900 focus:ring-offset-2 rounded">Privacy</Link>
          <a href="mailto:autosafehq@gmail.com" className="hover:text-slate-900 transition-colors py-2 px-3 min-h-[44px] flex items-center focus:ring-2 focus:ring-slate-900 focus:ring-offset-2 rounded">Feedback</a>
        </div>
      </footer>
    </div>
  );
}

const App: React.FC = () => {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<PublicStats | null>(null);
  const [pendingRegistration] = useState(consumePendingRegistration);
  const pendingSubmission = useRef<{ fingerprint: string; idempotencyKey: string; operationId: string } | null>(null);

  useEffect(() => {
    getPublicStats().then(setStats).catch(() => { });
  }, []);

  // One page view per route; trackPageView skips bearer report routes.
  useEffect(() => {
    trackPageView();
  }, [pathname]);

  const handleCarCheck = async ({ registration, postcode }: RegistrationQuery) => {
    setLoading(true);
    setError(null);

    const fingerprint = `${registration.replace(/\s/g, '').toUpperCase()}|${postcode.replace(/\s/g, '').toUpperCase()}`;
    if (!pendingSubmission.current || pendingSubmission.current.fingerprint !== fingerprint) {
      // A new logical operation: one random, input-independent operation id
      // per deliberate check (OA-004). check_started is emitted once per
      // logical operation; a retry of the same unresolved operation (same
      // key above) keeps the id and does not announce a second start.
      pendingSubmission.current = {
        fingerprint,
        idempotencyKey: crypto.randomUUID(),
        operationId: newOperationId(),
      };
      emitAcquisitionEvent({
        event: 'check_started',
        operation_id: pendingSubmission.current.operationId,
        entry_mode: 'fresh_check',
      });
    }
    const operationId = pendingSubmission.current.operationId;
    let reportCreated = false;

    try {
      const report = await createReport(
        registration,
        postcode,
        pendingSubmission.current.idempotencyKey,
      );
      // The logical operation completed. A later deliberate check, even for
      // the same vehicle, should mint a new report; only an unresolved retry
      // reuses the key above.
      pendingSubmission.current = null;
      trackConversion('risk_check');
      trackFunnel('reg_entered');

      reportCreated = true;
      emitAcquisitionEvent({
        event: 'report_created',
        operation_id: operationId,
        entry_mode: 'fresh_check',
        result_kind: report.result_kind,
        match_scope: report.evidence.match_scope,
        persistence_mode: report.report_token ? 'saved' : 'inline_unsaved',
      });

      if (report.report_token) {
        navigate(`/app/report/${report.report_token}`, { state: { postcode, operationId } });
      } else {
        // Persistence-degraded response: report_token is null, so there is
        // no share-token route to send the user to. Rather than fabricate
        // one, carry the report itself through navigation state and route
        // to the literal 'unsaved' token -- components/ReportScreen.tsx
        // recognises that sentinel and renders location.state.inlineReport
        // directly instead of fetching. Sharing is already honestly
        // disabled inside the report (persistence.share_available is
        // false), so nothing here implies a link that doesn't exist.
        navigate('/app/report/unsaved', { state: { postcode, inlineReport: report, operationId } });
      }
    } catch (err) {
      if (!reportCreated) {
        emitAcquisitionEvent({
          event: 'check_failed',
          operation_id: operationId,
          entry_mode: 'fresh_check',
          error_category: checkErrorCategory(err),
          stage: 'create_report',
        });
      }
      if (err instanceof ReportApiError) {
        // A 409 means the server has positively established that this key
        // cannot represent the pending operation. Reusing it would trap the
        // next deliberate retry in the same conflict.
        if (err.code === 'idempotency_conflict') {
          pendingSubmission.current = null;
        }
        // .message is already mapped to safe, user-facing copy at the
        // point each ReportApiError is thrown (see services/reportApi.ts /
        // errorMessages.ts) -- never the server's raw message.
        setError(err.message);
      } else {
        setError(mapErrorToMessage('unknown'));
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <Suspense fallback={<div className="flex justify-center py-20"><div className="animate-spin h-8 w-8 border-2 border-slate-300 border-t-slate-900 rounded-full" /></div>}>
      <Routes>
        <RouterRoute path="/" element={<HomePage onSubmit={handleCarCheck} isLoading={loading} errorMessage={error} stats={stats} initialRegistration={pendingRegistration} />} />
        <RouterRoute path="/app" element={<HomePage onSubmit={handleCarCheck} isLoading={loading} errorMessage={error} stats={stats} initialRegistration={pendingRegistration} />} />
        <RouterRoute path="/app/report/:token" element={<ReportScreen />} />
        <RouterRoute path="/app/privacy" element={<PrivacyPage />} />
        <RouterRoute path="/app/terms" element={<TermsPage />} />
        <RouterRoute path="/app/guides/mot-checklist" element={<MOTChecklist />} />
        <RouterRoute path="/app/guides/common-mot-failures" element={<CommonFailures />} />
        <RouterRoute path="/app/guides/when-is-mot-due" element={<WhenMOTDue />} />
      </Routes>
    </Suspense>
  );
};

export default App;
