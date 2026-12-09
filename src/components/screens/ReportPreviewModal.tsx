import React, { useEffect, useMemo, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import {
  AlertCircle,
  AlertTriangle,
  Download,
  FileText,
  Loader2,
  Send,
  X,
} from 'lucide-react';
import { docToSections, unresolvedPlaceholders } from '../../lib/reportDoc';
import { ExaminationRecord } from '../../types/octray';
import {
  buildStructuredReportData,
  downloadReportPdf,
  formatClinicalDateTime,
  getPdfFilename,
} from '../../services/pdfGenerator';
import { ConfirmDialog } from '../common/ConfirmDialog';

interface ReportPreviewModalProps {
  open: boolean;
  exam: ExaminationRecord;
  doc: JSONContent;
  radiologistName: string;
  readOnlyPreview?: boolean;
  isSubmitting?: boolean;
  newerVersionWarning?: string | null;
  onClose: () => void;
  onCheckConflictBeforeSubmit?: () => Promise<string | null>;
  onSubmitReport?: () => Promise<boolean>;
  onNotify: (
    title: string,
    description?: string,
    tone?: 'success' | 'info' | 'warning' | 'error'
  ) => void;
}

export const ReportPreviewModal: React.FC<ReportPreviewModalProps> = ({
  open,
  exam,
  doc,
  radiologistName,
  readOnlyPreview = false,
  isSubmitting = false,
  newerVersionWarning = null,
  onClose,
  onCheckConflictBeforeSubmit,
  onSubmitReport,
  onNotify,
}) => {
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [checkingConflict, setCheckingConflict] = useState(false);
  const [dialogConflictWarning, setDialogConflictWarning] = useState<string | null>(
    newerVersionWarning
  );

  useEffect(() => {
    setDialogConflictWarning(newerVersionWarning);
  }, [newerVersionWarning]);

  const structuredReport = useMemo(
    () => buildStructuredReportData(exam, radiologistName, doc),
    [exam, radiologistName, doc]
  );

  const sections = useMemo(() => docToSections(doc), [doc]);

  const unresolvedList = useMemo(
    () => Array.from(new Set(unresolvedPlaceholders(doc))),
    [doc]
  );

  const hasContent = useMemo(
    () => sections.some((s) => s.text.trim().length > 0),
    [sections]
  );

  const canSubmit =
    !readOnlyPreview &&
    Boolean(onSubmitReport) &&
    !isSubmitting &&
    !checkingConflict &&
    unresolvedList.length === 0 &&
    hasContent;

  const submittedReport = exam.latestSubmittedReport ?? null;
  const canDownloadSubmittedPdf = Boolean(submittedReport);

  useEffect(() => {
    if (!open) {
      setConfirmSubmitOpen(false);
      setCheckingConflict(false);
    }
  }, [open]);

  if (!open) return null;

  const handleDownloadPdf = () => {
    if (!submittedReport) {
      onNotify(
        'No submitted report yet',
        'Submit the report to the database before downloading an official PDF.',
        'warning'
      );
      return;
    }

    try {
      const filename = downloadReportPdf(
        exam,
        submittedReport.submitterName,
        submittedReport.content.doc
      );
      onNotify('PDF downloaded', filename, 'success');
    } catch {
      onNotify(
        'PDF generation failed',
        'Unable to generate the PDF document. Please review report content and retry.',
        'error'
      );
    }
  };

  const handleRequestSubmitClick = async () => {
    if (!canSubmit) return;
    if (onCheckConflictBeforeSubmit) {
      setCheckingConflict(true);
      try {
        const warning = await onCheckConflictBeforeSubmit();
        setDialogConflictWarning(warning);
      } catch {
        setDialogConflictWarning(newerVersionWarning);
      } finally {
        setCheckingConflict(false);
      }
    } else {
      setDialogConflictWarning(newerVersionWarning);
    }
    setConfirmSubmitOpen(true);
  };

  const handleConfirmSubmit = async () => {
    if (!onSubmitReport || isSubmitting) return;
    const ok = await onSubmitReport();
    if (ok) {
      setConfirmSubmitOpen(false);
      onClose();
    }
  };

  const nextVersionNumber = (submittedReport?.version ?? 0) + 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1722]/65 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-preview-title"
    >
      <div className="flex h-[90vh] w-full max-w-4xl flex-col rounded-lg border border-[#DCE2EA] bg-[#F4F6F9] shadow-2xl overflow-hidden">
        {/* Top Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE2EA] bg-white px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="w-5 h-5 text-[#0F766E] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <h2
                id="report-preview-title"
                className="text-base font-semibold text-[#17212D] truncate"
              >
                Report Preview
              </h2>
              {submittedReport && (
                <p className="text-[11px] text-[#64748B] truncate">
                  Latest submitted: v{submittedReport.version} by{' '}
                  {submittedReport.submitterName} ·{' '}
                  {formatClinicalDateTime(submittedReport.submittedAt)}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {!readOnlyPreview && onSubmitReport && (
              <button
                type="button"
                onClick={() => void handleRequestSubmitClick()}
                disabled={!canSubmit}
                title={
                  canSubmit
                    ? 'Submit report to database'
                    : unresolvedList.length > 0
                    ? 'Resolve all template placeholders before submitting'
                    : 'Enter report content to submit'
                }
                className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  canSubmit
                    ? 'bg-[#0F766E] text-white hover:bg-[#115E59]'
                    : 'bg-[#E2E8F0] text-[#64748B] cursor-not-allowed'
                }`}
              >
                {checkingConflict || isSubmitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>
                  {isSubmitting
                    ? 'Submitting...'
                    : submittedReport
                    ? `Submit report (v${nextVersionNumber})`
                    : 'Submit report'}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={!canDownloadSubmittedPdf}
              title={
                canDownloadSubmittedPdf
                  ? `Download ${getPdfFilename(exam)}`
                  : 'Submit report to enable official PDF export'
              }
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                canDownloadSubmittedPdf
                  ? 'bg-[#17212D] text-white hover:bg-[#1F2D3D]'
                  : 'border border-[#DCE2EA] bg-[#F8FAFC] text-[#94A3B8] cursor-not-allowed'
              }`}
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download PDF</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-lg p-2 text-[#64748B] hover:bg-[#F4F6F9] hover:text-[#17212D] disabled:opacity-40"
              aria-label="Close report preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Inline Approval Readiness & Conflict Notices */}
        {!readOnlyPreview &&
          (unresolvedList.length > 0 || !hasContent || newerVersionWarning) && (
            <div className="border-b border-[#DCE2EA] bg-white px-5 py-2.5 space-y-1.5 shrink-0">
              {newerVersionWarning && (
                <div className="flex items-center gap-2 text-xs text-[#B45309]">
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{newerVersionWarning}</span>
                </div>
              )}

              {unresolvedList.length > 0 && (
                <div className="flex items-start gap-2 text-xs text-[#B91C1C]">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <span className="font-semibold">
                      Resolve placeholders before submitting:
                    </span>{' '}
                    <span className="font-mono">{unresolvedList.join(', ')}</span>
                  </div>
                </div>
              )}

              {!hasContent && (
                <div className="flex items-center gap-2 text-xs text-[#B91C1C]">
                  <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Report body is empty. Add clinical text before submitting.</span>
                </div>
              )}
            </div>
          )}

        {/* Clean Single-Column Report Preview Canvas */}
        <div className="flex-1 overflow-y-auto clinical-scroll p-6 flex justify-center">
          <div className="w-full max-w-[794px] bg-white border border-[#DCE2EA] shadow-sm rounded-sm p-10 space-y-6 self-start">
            {/* Report Header */}
            <div className="flex items-center justify-between border-b-2 border-[#17212D] pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded bg-[#17212D] text-white font-bold text-xs">
                  O
                </div>
                <span className="text-sm font-bold tracking-tight text-[#17212D]">
                  OCTRAY
                </span>
              </div>
              {submittedReport && (
                <span className="font-mono text-xs text-[#64748B] tabular-nums">
                  Version v{submittedReport.version}
                </span>
              )}
            </div>

            {/* Patient & Study Metadata Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2 rounded-md border border-[#DCE2EA] bg-[#F8FAFC] p-4 text-xs">
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-[#64748B]">Patient Name</span>
                <span className="font-semibold text-[#17212D]">
                  {structuredReport.patientName}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-[#64748B]">Examination</span>
                <span className="font-medium text-[#17212D] text-right">
                  {structuredReport.examinationType}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-[#64748B]">Patient ID</span>
                <span className="font-mono text-[#17212D] tabular-nums">
                  {structuredReport.patientId}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-[#64748B]">Accession No.</span>
                <span className="font-mono text-[#17212D] tabular-nums">
                  {structuredReport.accessionNumber}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-[#64748B]">DOB / Age / Sex</span>
                <span className="text-[#17212D] tabular-nums">
                  {structuredReport.dob} ({structuredReport.ageSex})
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-[#64748B]">Exam Date/Time</span>
                <span className="font-mono text-[#17212D] tabular-nums">
                  {structuredReport.examDateFormatted}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-[#64748B]">Radiologist</span>
                <span className="text-[#17212D]">
                  {structuredReport.radiologistName}
                </span>
              </div>
            </div>

            {/* Structured Sections from docToSections(doc) */}
            <div className="space-y-2">
              {structuredReport.sections.length === 0 ? (
                <p className="text-xs italic text-[#94A3B8]">No report content entered.</p>
              ) : (
                structuredReport.sections.map((section, idx) => {
                  const isMajorHeading = section.level <= 2;
                  const lines = section.text ? section.text.split('\n') : [];

                  return (
                    <div
                      key={`${section.title}-${idx}`}
                      className={`space-y-1.5 ${
                        idx > 0 && isMajorHeading ? 'pt-4' : idx > 0 ? 'pt-2' : ''
                      }`}
                    >
                      {section.title &&
                        (isMajorHeading ? (
                          <h3 className="border-b border-[#DCE2EA] pb-1 text-xs font-bold tracking-wide text-[#0F766E] uppercase">
                            {section.title}
                          </h3>
                        ) : (
                          <h4 className="text-xs font-bold text-[#17212D]">
                            {section.title}
                          </h4>
                        ))}
                      {lines.length > 0 && (
                        <div className="space-y-1">
                          {lines.map((line, lineIdx) => {
                            if (!line.trim()) {
                              return (
                                <div
                                  key={lineIdx}
                                  className="h-3"
                                  aria-hidden="true"
                                />
                              );
                            }

                            if (line.startsWith('• ')) {
                              const body = line.slice(2);
                              const labelMatch = body.match(
                                /^([^\n:.;?!]{1,60}:)(?:\s+(.*)|$)$/
                              );
                              return (
                                <div
                                  key={lineIdx}
                                  className="flex items-start gap-2 pl-2 text-[13.5px] leading-relaxed text-[#17212D]"
                                >
                                  <span
                                    className="shrink-0 select-none"
                                    aria-hidden="true"
                                  >
                                    •
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    {labelMatch ? (
                                      <>
                                        <strong className="font-semibold text-[#17212D]">
                                          {labelMatch[1]}
                                        </strong>
                                        {labelMatch[2] ? ` ${labelMatch[2]}` : ''}
                                      </>
                                    ) : (
                                      body
                                    )}
                                  </div>
                                </div>
                              );
                            }

                            const numMatch = line.match(/^(\d+\.)\s+(.*)$/);
                            if (numMatch) {
                              return (
                                <div
                                  key={lineIdx}
                                  className="flex items-start gap-2 pl-2 text-[13.5px] leading-relaxed text-[#17212D]"
                                >
                                  <span className="shrink-0 select-none font-medium">
                                    {numMatch[1]}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    {numMatch[2]}
                                  </div>
                                </div>
                              );
                            }

                            return (
                              <p
                                key={lineIdx}
                                className="text-[13.5px] leading-relaxed text-[#17212D]"
                              >
                                {line}
                              </p>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Clean Footer */}
            <div className="flex items-center justify-end border-t border-[#DCE2EA] pt-3 text-[11px] text-[#64748B] font-mono tabular-nums">
              <span>Page 1 of 1</span>
            </div>
          </div>
        </div>
      </div>

      {/* Explicit Submit Confirmation Dialog */}
      <ConfirmDialog
        open={confirmSubmitOpen}
        title={
          dialogConflictWarning
            ? 'Newer report version exists — submit anyway?'
            : submittedReport
            ? `Submit report version v${nextVersionNumber}?`
            : 'Submit clinical report?'
        }
        description={
          dialogConflictWarning
            ? `${dialogConflictWarning} Submitting now will save your edits as version v${nextVersionNumber} and clear your local device draft.`
            : 'Once submitted, this report will be saved to the database, the study phase will be set to Done, and your local draft will be cleared.'
        }
        tone={dialogConflictWarning ? 'warning' : 'success'}
        details={[
          { label: 'Patient', value: `${exam.patientName} (${exam.patientId})` },
          { label: 'Examination', value: exam.examinationType },
          { label: 'New Version', value: `v${nextVersionNumber}` },
          { label: 'Submitting Radiologist', value: radiologistName },
        ]}
        actions={[
          {
            label: 'Cancel',
            variant: 'secondary',
            onClick: () => {
              if (!isSubmitting) setConfirmSubmitOpen(false);
            },
          },
          {
            label: isSubmitting ? 'Submitting...' : 'Confirm & Submit Report',
            variant: 'primary',
            onClick: () => void handleConfirmSubmit(),
          },
        ]}
        onClose={() => {
          if (!isSubmitting) setConfirmSubmitOpen(false);
        }}
      />
    </div>
  );
};
