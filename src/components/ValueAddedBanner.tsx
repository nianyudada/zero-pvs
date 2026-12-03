import React, { useState } from 'react';
import { ArrowRight, Lock } from 'lucide-react';
import { ConsultModal } from './ConsultModal';

interface ValueAddedBannerProps {
  serviceName: string;
  description: string;
  pricingHint: string;
  actionLabel?: string;
}

export const ValueAddedBanner: React.FC<ValueAddedBannerProps> = ({
  serviceName,
  description,
  pricingHint,
  actionLabel = '申请开通服务',
}) => {
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <>
      <div className="bg-gradient-to-r from-amber-50 via-amber-50/90 to-amber-100/60 border border-amber-300 rounded-lg px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 shadow-xs">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-9 h-9 rounded-md bg-amber-100 border border-amber-200 text-amber-800 flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <div className="space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-700 text-white text-[11px] font-semibold tracking-wide shrink-0">
                增值服务 · 未开通
              </span>
              <span className="text-sm font-semibold text-slate-900">
                {serviceName}
              </span>
              <span className="text-xs text-amber-900/75">
                · {pricingHint}
              </span>
            </div>
            {description && (
              <p className="text-xs text-amber-900/80">{description}</p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="h-8 px-4 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
        >
          {actionLabel}
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <ConsultModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        serviceName={serviceName}
      />
    </>
  );
};
