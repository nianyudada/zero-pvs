import React, { useEffect } from 'react';
import { QrCode, X } from 'lucide-react';

interface ConsultModalProps {
  open: boolean;
  onClose: () => void;
  serviceName?: string;
}

const WECOM_QR_SRC = '/assets/aistudio/_______20261123135844_1f2d14a3.png';

export const ConsultModal: React.FC<ConsultModalProps> = ({
  open,
  onClose,
  serviceName,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="consult-modal-title"
    >
      <div
        className="bg-white border border-slate-200 rounded-lg w-full max-w-sm shadow-lg overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3
              id="consult-modal-title"
              className="text-sm font-semibold text-slate-900 truncate"
            >
              {serviceName ? `咨询开通 · ${serviceName}` : '咨询开通'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className="p-1 text-slate-400 hover:text-slate-700 rounded-md transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 flex items-center justify-between gap-3">
            <div>
              <div className="text-[11px] text-slate-500">解决方案经理</div>
              <div className="text-base font-semibold text-slate-900 mt-0.5">
                王晨
              </div>
            </div>
            <div className="text-right">
              <div className="inline-flex items-center gap-1 text-xs font-medium text-teal-700">
                <QrCode className="w-3.5 h-3.5" />
                企业微信
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                一对一方案对接
              </div>
            </div>
          </div>

          <div className="flex flex-col items-center">
            <div className="p-3 bg-white border border-slate-200 rounded-lg">
              <img
                src={WECOM_QR_SRC}
                alt="解决方案经理王晨企业微信二维码"
                className="w-48 h-48 object-contain block"
              />
            </div>
            <p className="text-xs text-slate-600 text-center leading-relaxed mt-3 px-2">
              请使用微信或企业微信扫描上方二维码，添加解决方案经理进一步沟通系统开通与定制需求
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/60 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-4 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors cursor-pointer"
          >
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};
