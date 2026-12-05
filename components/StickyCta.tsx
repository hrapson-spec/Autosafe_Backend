import React from 'react';
import { trackFunnel } from '../utils/analytics';
import { Button } from './ui';

/**
 * Space a page must reserve at its bottom so fixed content is never covered
 * by the bar: bar height (1px border + 12px top padding + 44px md button +
 * max(16px, safe-area inset)) plus 24px of breathing room. Keep in step with
 * the classes below; verified by e2e/report-layout.spec.ts.
 */
export const STICKY_CTA_PAGE_PADDING_CLASS =
  'pb-[calc(81px+max(16px,env(safe-area-inset-bottom)))] md:pb-8';

interface StickyCtaProps {
  visible: boolean;
  ctaText: string;
  primaryAction: string;
  onClick: () => void;
}

const StickyCta: React.FC<StickyCtaProps> = ({ visible, ctaText, primaryAction, onClick }) => {
  const handleClick = () => {
    trackFunnel('sticky_cta_clicked', { primary_action: primaryAction });
    onClick();
  };

  return (
    <div
      aria-hidden={!visible}
      inert={!visible}
      className={`fixed bottom-0 left-0 right-0 z-40 md:hidden bg-white/95 backdrop-blur-sm border-t border-slate-200 transition-transform duration-300 ${
        visible ? 'translate-y-0' : 'translate-y-full pointer-events-none'
      }`}
      style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}
    >
      <div className="px-4 pt-3 flex justify-center">
        <Button
          variant="primary"
          size="md"
          onClick={handleClick}
          disabled={!visible}
        >
          {ctaText}
        </Button>
      </div>
    </div>
  );
};

export default StickyCta;
