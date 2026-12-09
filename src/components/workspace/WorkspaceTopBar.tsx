import React from 'react';
import { ArrowLeft, Info } from 'lucide-react';
import { ExaminationRecord } from '../../types/octray';
import { PriorityIndicator } from '../common/StatusBadge';

interface WorkspaceTopBarProps {
  exam: ExaminationRecord;
  drawerOpen: boolean;
  onBackToWorklist: () => void;
  onOpenDrawer: () => void;
}

export const WorkspaceTopBar: React.FC<WorkspaceTopBarProps> = ({
  exam,
  drawerOpen,
  onBackToWorklist,
  onOpenDrawer,
}) => {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-[#DCE2EA] bg-white px-4 py-2 shrink-0 min-h-[48px]">
      <div className="flex items-center gap-3 min-w-0 flex-1">
        <button
          type="button"
          onClick={onBackToWorklist}
          aria-label="Back to Worklist"
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE2EA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#17212D] hover:bg-[#F4F6F9] transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Worklist</span>
        </button>

        <div className="h-4 w-px bg-[#DCE2EA] shrink-0" aria-hidden="true" />

        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span className="text-sm font-semibold text-[#17212D] whitespace-nowrap shrink-0">
            {exam.patientName}
          </span>

          <span className="font-mono text-xs text-[#64748B] tabular-nums whitespace-nowrap shrink-0">
            {exam.patientId}
          </span>

          <span
            className="hidden sm:inline text-[#CBD5E1] shrink-0"
            aria-hidden="true"
          >
            ·
          </span>

          <span className="hidden sm:inline text-xs text-[#64748B] tabular-nums whitespace-nowrap shrink-0">
            {exam.age}Y / {exam.sex}
          </span>

          <span className="shrink-0">
            <PriorityIndicator priority={exam.priority} />
          </span>

          {exam.clinicalIndication && (
            <>
              <span
                className="hidden md:inline text-[#CBD5E1] shrink-0"
                aria-hidden="true"
              >
                ·
              </span>
              <span
                title={exam.clinicalIndication}
                className="hidden md:block min-w-0 flex-1 truncate text-xs text-[#475569]"
              >
                {exam.clinicalIndication}
              </span>
            </>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onOpenDrawer}
        aria-label="Open patient and study details"
        aria-expanded={drawerOpen}
        title="Patient & study details"
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
          drawerOpen
            ? 'border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]'
            : 'border-[#DCE2EA] bg-white text-[#17212D] hover:bg-[#F4F6F9]'
        }`}
      >
        <Info className="w-3.5 h-3.5" aria-hidden="true" />
        <span className="hidden sm:inline">Study Info</span>
      </button>
    </div>
  );
};
