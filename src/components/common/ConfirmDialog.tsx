import React, { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export interface ConfirmDialogAction {
  label: string;
  variant: 'primary' | 'secondary' | 'danger';
  onClick: () => void;
}

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  tone?: 'info' | 'warning' | 'danger' | 'success';
  details?: Array<{ label: string; value: string }>;
  actions: ConfirmDialogAction[];
  onClose: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  description,
  tone = 'info',
  details,
  actions,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const iconMap = {
    info: <Info className="w-5 h-5 text-[#2563EB]" aria-hidden="true" />,
    warning: <AlertTriangle className="w-5 h-5 text-[#B45309]" aria-hidden="true" />,
    danger: <AlertTriangle className="w-5 h-5 text-[#B91C1C]" aria-hidden="true" />,
    success: <CheckCircle2 className="w-5 h-5 text-[#15803D]" aria-hidden="true" />,
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1722]/60 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-lg rounded-lg border border-[#DCE2EA] bg-white shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#DCE2EA] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#F4F6F9] border border-[#DCE2EA]">
              {iconMap[tone]}
            </div>
            <h2 id="confirm-dialog-title" className="text-base font-semibold text-[#17212D]">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-[#64748B] hover:bg-[#F4F6F9] hover:text-[#17212D] transition-colors"
            aria-label="Close dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-4">
          <p className="text-sm leading-relaxed text-[#17212D]/90">{description}</p>

          {details && details.length > 0 && (
            <div className="rounded-lg border border-[#DCE2EA] bg-[#F4F6F9]/70 px-4 py-3 space-y-1.5">
              {details.map((item) => (
                <div key={item.label} className="flex items-baseline justify-between gap-4 text-xs">
                  <span className="text-[#64748B] shrink-0">{item.label}</span>
                  <span className="font-medium text-[#17212D] text-right tabular-nums">
                    {item.value}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#DCE2EA] bg-[#F8FAFC] px-5 py-3.5 rounded-b-lg">
          {actions.map((action) => {
            const cls =
              action.variant === 'primary'
                ? 'bg-[#0F766E] text-white hover:bg-[#115E59] border border-transparent'
                : action.variant === 'danger'
                ? 'bg-[#B91C1C] text-white hover:bg-[#991B1B] border border-transparent'
                : 'bg-white text-[#17212D] border border-[#DCE2EA] hover:bg-[#F4F6F9]';
            return (
              <button
                key={action.label}
                type="button"
                onClick={action.onClick}
                className={`px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${cls}`}
              >
                {action.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
