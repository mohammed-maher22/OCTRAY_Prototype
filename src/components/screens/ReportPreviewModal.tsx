import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Download,
  FilePlus2,
  FileText,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  AiFieldOrigin,
  ExaminationRecord,
  OctraySettings,
  ReportFields,
  ReportTemplate,
} from '../../types/octray';
import {
  buildStructuredReportData,
  downloadReportPdf,
  getPdfFilename,
} from '../../services/pdfGenerator';
import { richHtmlToPlainText } from '../../utils/richText';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { RichTextDisplay } from '../common/RichTextDisplay';

interface ReportPreviewModalProps {
  open: boolean;
  exam: ExaminationRecord;
  settings: OctraySettings;
  template?: ReportTemplate;
  draftFields: ReportFields;
  fieldOrigin: AiFieldOrigin;
  onClose: () => void;
  onMarkAllReviewed: () => void;
  onApproveAndFinalize: () => void;
  onCreateNewVersion: () => void;
  onNotify: (
    title: string,
    description?: string,
    tone?: 'success' | 'info' | 'warning' | 'error'
  ) => void;
}

export const ReportPreviewModal: React.FC<ReportPreviewModalProps> = ({
  open,
  exam,
  settings,
  template,
  draftFields,
  fieldOrigin,
  onClose,
  onMarkAllReviewed,
  onApproveAndFinalize,
  onCreateNewVersion,
  onNotify,
}) => {
  const [confirmApproveOpen, setConfirmApproveOpen] = useState(false);

  const isDone = exam.phase === 'Done';

  const structuredReport = useMemo(
    () => buildStructuredReportData(exam, settings, template, draftFields),
    [exam, settings, template, draftFields]
  );

  // Check missing required fields across the 5 clinical sections
  const missingRequiredFields = useMemo(() => {
    const requiredKeys: Array<{ key: keyof ReportFields; label: string }> = [
      { key: 'findings', label: 'Findings' },
      { key: 'impression', label: 'Impression' },
      { key: 'comparison', label: 'Comparison' },
      { key: 'technique', label: 'Technique' },
      { key: 'clinicalIndication', label: 'Clinical Indication' },
    ];
    return requiredKeys
      .filter((s) => !richHtmlToPlainText(draftFields[s.key] || '').trim())
      .map((s) => s.label);
  }, [draftFields]);

  const unreviewedAiSections = useMemo(() => {
    const labels: Record<string, string> = {
      findings: 'Findings',
      impression: 'Impression',
      comparison: 'Comparison',
      technique: 'Technique',
      clinicalIndication: 'Clinical Indication',
    };
    return Object.entries(fieldOrigin)
      .filter(([, origin]) => origin === 'ai-unreviewed')
      .map(([key]) => labels[key] || key);
  }, [fieldOrigin]);

  const canApprove =
    !isDone &&
    missingRequiredFields.length === 0 &&
    unreviewedAiSections.length === 0;

  useEffect(() => {
    if (!open) {
      setConfirmApproveOpen(false);
    }
  }, [open]);

  if (!open) return null;

  const handleDownloadPdf = () => {
    try {
      const filename = downloadReportPdf(exam, settings, template, draftFields);
      onNotify('PDF downloaded', filename, 'success');
    } catch {
      onNotify(
        'PDF generation failed',
        'Unable to generate the PDF document. Please review report fields and retry.',
        'error'
      );
    }
  };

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
            <h2
              id="report-preview-title"
              className="text-base font-semibold text-[#17212D] truncate"
            >
              Report Preview
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {!isDone ? (
              <button
                type="button"
                onClick={() => setConfirmApproveOpen(true)}
                disabled={!canApprove}
                title={
                  canApprove
                    ? 'Approve and finalize report'
                    : 'Complete all required sections and review AI content to approve'
                }
                className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  canApprove
                    ? 'bg-[#0F766E] text-white hover:bg-[#115E59]'
                    : 'bg-[#E2E8F0] text-[#64748B] cursor-not-allowed'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Approve and Finalize</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onCreateNewVersion();
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE2EA] bg-white px-3.5 py-2 text-xs font-medium text-[#17212D] hover:bg-[#F4F6F9] transition-colors whitespace-nowrap"
              >
                <FilePlus2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Create Addendum</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={!isDone}
              title={
                isDone
                  ? `Download ${getPdfFilename(exam)}`
                  : 'Approve and finalize report to enable official PDF export'
              }
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                isDone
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
              className="rounded-lg p-2 text-[#64748B] hover:bg-[#F4F6F9] hover:text-[#17212D]"
              aria-label="Close report preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Inline Approval Readiness Notices */}
        {!isDone && (missingRequiredFields.length > 0 || unreviewedAiSections.length > 0) && (
          <div className="border-b border-[#DCE2EA] bg-white px-5 py-2.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
            {missingRequiredFields.length > 0 && (
              <div className="flex items-center gap-2 text-xs text-[#B91C1C]">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  Missing required sections:{' '}
                  <strong>{missingRequiredFields.join(', ')}</strong>
                </span>
              </div>
            )}

            {unreviewedAiSections.length > 0 && (
              <div className="flex items-center gap-3 text-xs text-[#2563EB]">
                <span>
                  Unreviewed AI sections:{' '}
                  <strong>{unreviewedAiSections.join(', ')}</strong>
                </span>
                <button
                  type="button"
                  onClick={onMarkAllReviewed}
                  className="rounded border border-[#2563EB] bg-[#EFF6FF] px-2.5 py-1 text-[11px] font-semibold text-[#2563EB] hover:bg-[#DBEAFE] transition-colors whitespace-nowrap"
                >
                  Confirm sections reviewed
                </button>
              </div>
            )}
          </div>
        )}

        {/* Clean Single-Column Report Preview Canvas */}
        <div className="flex-1 overflow-y-auto clinical-scroll p-6 flex justify-center">
          <div className="w-full max-w-[794px] bg-white border border-[#DCE2EA] shadow-sm rounded-sm p-10 space-y-6 self-start">
            {/* Report Header: OCTRAY Logo & Wordmark Only */}
            <div className="flex items-center border-b-2 border-[#17212D] pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded bg-[#17212D] text-white font-bold text-xs">
                  O
                </div>
                <span className="text-sm font-bold tracking-tight text-[#17212D]">
                  OCTRAY
                </span>
              </div>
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
                <span className="font-semibold text-[#64748B]">Referring MD</span>
                <span className="text-[#17212D]">
                  {structuredReport.referringPhysician}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-semibold text-[#64748B]">Radiologist</span>
                <span className="text-[#17212D]">
                  {structuredReport.assignedRadiologist}
                </span>
              </div>
            </div>

            {/* Structured Report Sections (Rich formatting preserved) */}
            <div className="space-y-5">
              {structuredReport.sections.map((section) => (
                <div key={section.key} className="space-y-1.5">
                  <h4 className="border-b border-[#DCE2EA] pb-1 text-xs font-bold tracking-wide text-[#0F766E] uppercase">
                    {section.label}
                  </h4>
                  <RichTextDisplay value={section.content} />
                </div>
              ))}
            </div>

            {/* Clean Footer */}
            <div className="flex items-center justify-end border-t border-[#DCE2EA] pt-3 text-[11px] text-[#64748B] font-mono tabular-nums">
              <span>Page 1 of 1</span>
            </div>
          </div>
        </div>
      </div>

      {/* Explicit Finalization Confirmation Dialog */}
      <ConfirmDialog
        open={confirmApproveOpen}
        title="Approve and finalize clinical report?"
        description="Once finalized, the report will be marked Done, reporting time will be locked, and official A4 PDF export will be enabled."
        tone="success"
        details={[
          { label: 'Patient', value: `${exam.patientName} (${exam.patientId})` },
          { label: 'Examination', value: exam.examinationType },
          { label: 'Approving Radiologist', value: settings.radiologistName },
        ]}
        actions={[
          {
            label: 'Cancel',
            variant: 'secondary',
            onClick: () => setConfirmApproveOpen(false),
          },
          {
            label: 'Confirm Approval & Finalize',
            variant: 'primary',
            onClick: () => {
              setConfirmApproveOpen(false);
              onApproveAndFinalize();
            },
          },
        ]}
        onClose={() => setConfirmApproveOpen(false)}
      />
    </div>
  );
};
