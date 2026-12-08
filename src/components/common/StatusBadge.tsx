import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileEdit,
} from 'lucide-react';
import { PriorityLevel, StudyPhase } from '../../types/octray';

interface StudyPhaseIndicatorProps {
  phase: StudyPhase;
}

export const StudyPhaseIndicator: React.FC<StudyPhaseIndicatorProps> = ({ phase }) => {
  switch (phase) {
    case 'Requested':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0 text-[#64748B]" aria-hidden="true" />
          <span>Requested</span>
        </span>
      );
    case 'In Progress':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B45309] whitespace-nowrap">
          <FileEdit className="w-3.5 h-3.5 shrink-0 text-[#B45309]" aria-hidden="true" />
          <span>In Progress</span>
        </span>
      );
    case 'Done':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D] whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[#15803D]" aria-hidden="true" />
          <span>Done</span>
        </span>
      );
  }
};

interface PriorityIndicatorProps {
  priority: PriorityLevel;
}

export const PriorityIndicator: React.FC<PriorityIndicatorProps> = ({ priority }) => {
  if (priority === 'STAT') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B91C1C] whitespace-nowrap">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[#B91C1C]" aria-hidden="true" />
        <span>STAT</span>
      </span>
    );
  }
  if (priority === 'Urgent') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#B45309] whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0 text-[#B45309]" aria-hidden="true" />
        <span>Urgent</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center text-xs font-medium text-[#64748B] whitespace-nowrap">
      Routine
    </span>
  );
};
