import React, { useEffect } from 'react';
import { History, X } from 'lucide-react';
import { ExaminationRecord } from '../../types/octray';
import { formatClinicalDateTime } from '../../services/pdfGenerator';
import { formatFileSize } from '../../services/studyUploadConverter';
import { PriorityIndicator, StudyPhaseIndicator } from '../common/StatusBadge';

interface StudyInfoDrawerProps {
  open: boolean;
  exam: ExaminationRecord;
  techniqueText: string;
  clinicalIndicationText: string;
  onClose: () => void;
}

export const StudyInfoDrawer: React.FC<StudyInfoDrawerProps> = ({
  open,
  exam,
  techniqueText,
  clinicalIndicationText,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const latestSubmitted = exam.latestSubmittedReport ?? null;

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-[#0F1722]/40 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="study-info-drawer-title"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-[#DCE2EA] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#DCE2EA] px-5 py-3.5 shrink-0">
          <div>
            <h2
              id="study-info-drawer-title"
              className="text-sm font-semibold text-[#17212D]"
            >
              Patient & Study Details
            </h2>
            <p className="text-[11px] text-[#64748B] font-mono tabular-nums">
              {exam.patientId} · {exam.accessionNumber}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close patient and study details"
            className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#F4F6F9] hover:text-[#17212D] transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto clinical-scroll p-5 space-y-5">
          {/* Status Summary */}
          <div className="flex items-center justify-between gap-4 rounded-lg border border-[#DCE2EA] bg-[#F8FAFC] px-4 py-3">
            <div>
              <p className="text-[11px] font-medium text-[#64748B]">
                Study Phase
              </p>
              <div className="mt-1">
                <StudyPhaseIndicator phase={exam.phase} />
              </div>
            </div>
            <div className="text-right">
              <p className="text-[11px] font-medium text-[#64748B]">Priority</p>
              <div className="mt-1 flex justify-end">
                <PriorityIndicator priority={exam.priority} />
              </div>
            </div>
          </div>

          {/* Patient Demographics */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#64748B]">
              Patient Information
            </h3>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
              <div className="col-span-2">
                <dt className="text-[#64748B]">Patient Name</dt>
                <dd className="font-semibold text-[#17212D] mt-0.5">
                  {exam.patientName}
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B]">MRN / Patient ID</dt>
                <dd className="font-mono font-medium text-[#17212D] mt-0.5 tabular-nums">
                  {exam.patientId}
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B]">Age / Sex</dt>
                <dd className="font-medium text-[#17212D] mt-0.5 tabular-nums">
                  {exam.age}Y · {exam.sex}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[#64748B]">Date of Birth</dt>
                <dd className="font-mono text-[#17212D] mt-0.5 tabular-nums">
                  {exam.dob}
                </dd>
              </div>
            </dl>
          </section>

          {/* Examination Metadata */}
          <section className="border-t border-[#DCE2EA] pt-4 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wide text-[#64748B]">
              Study Details
            </h3>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
              <div className="col-span-2">
                <dt className="text-[#64748B]">Examination Type</dt>
                <dd className="font-semibold text-[#17212D] mt-0.5">
                  {exam.examinationType}
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B]">Modality</dt>
                <dd className="font-mono font-medium text-[#17212D] mt-0.5">
                  {exam.modality}
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B]">Accession Number</dt>
                <dd className="font-mono text-[#17212D] mt-0.5 tabular-nums truncate">
                  {exam.accessionNumber}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[#64748B]">Examination Date & Time</dt>
                <dd className="font-mono text-[#17212D] mt-0.5 tabular-nums">
                  {formatClinicalDateTime(exam.examDateTime)}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[#64748B]">Latest Submitter</dt>
                <dd className="text-[#17212D] mt-0.5">
                  {latestSubmitted
                    ? `${latestSubmitted.submitterName} (v${latestSubmitted.version})`
                    : 'Not submitted yet'}
                </dd>
              </div>
              <div className="col-span-2">
                <dt className="text-[#64748B]">Study Volume</dt>
                <dd className="font-mono text-[#17212D] mt-0.5 truncate tabular-nums">
                  {exam.studyFile
                    ? `${exam.studyFile.originalName} (${formatFileSize(
                        exam.studyFile.sizeBytes
                      )})`
                    : '—'}
                </dd>
              </div>
            </dl>
          </section>

          {/* Clinical Indication & Technique */}
          <section className="border-t border-[#DCE2EA] pt-4 space-y-3">
            <div>
              <p className="text-xs font-medium text-[#64748B]">
                Clinical Indication
              </p>
              <p className="mt-1 rounded-md border border-[#DCE2EA] bg-[#F8FAFC] p-3 text-xs leading-relaxed text-[#17212D]">
                {clinicalIndicationText || '—'}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-[#64748B]">Technique</p>
              <p className="mt-1 rounded-md border border-[#DCE2EA] bg-[#F8FAFC] p-3 text-xs leading-relaxed text-[#17212D]">
                {techniqueText}
              </p>
            </div>
          </section>

          {/* Submitted Report Versions History */}
          <section className="border-t border-[#DCE2EA] pt-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#64748B]">
              <History className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                Submitted Versions ({exam.submittedReports?.length ?? 0})
              </span>
            </div>

            {(exam.submittedReports ?? []).length === 0 ? (
              <p className="text-xs text-[#64748B]">
                No report versions submitted yet.
              </p>
            ) : (
              <div className="space-y-2">
                {(exam.submittedReports ?? []).map((rep) => (
                  <div
                    key={rep.id}
                    className={`rounded-md border p-3 text-xs ${
                      rep.version === latestSubmitted?.version
                        ? 'border-[#0F766E] bg-[#F0FDFA]'
                        : 'border-[#DCE2EA] bg-[#F8FAFC]'
                    }`}
                  >
                    <div className="flex items-center justify-between font-semibold text-[#17212D]">
                      <span>Version v{rep.version}</span>
                      <span className="text-[#15803D]">Submitted</span>
                    </div>
                    <p className="mt-1 text-[#17212D] font-medium">
                      {rep.submitterName}
                    </p>
                    <p className="mt-0.5 text-[11px] font-mono text-[#64748B] tabular-nums">
                      {formatClinicalDateTime(rep.submittedAt)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
};
