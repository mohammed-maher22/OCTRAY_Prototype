import React, { useMemo, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
  Eye,
  Loader2,
  Maximize2,
  Minimize2,
  RotateCcw,
  Send,
  Sparkles,
} from 'lucide-react';
import { ExaminationRecord } from '../../types/octray';
import type { ReportTemplate } from '../../services/templates';
import { formatClinicalDateTime } from '../../services/pdfGenerator';
import { ReportEditor } from './ReportEditor';

type ReportPaneTab = 'report' | 'ai-analysis';

interface ReportPaneProps {
  exam: ExaminationRecord;
  radiologistName: string;
  templates: ReportTemplate[];
  templatesLoading: boolean;
  templatesError: string | null;
  selectedTemplateId: string;
  editorInitialDoc: JSONContent;
  editorKey: string;
  hasLocalDraft: boolean;
  saveState: 'idle' | 'unsaved' | 'saving' | 'saved';
  newerVersionWarning: string | null;
  unresolvedBlockList: string[];
  isSubmitting: boolean;
  isMaximized?: boolean;
  showMaximizeButton?: boolean;
  onToggleMaximize?: () => void;
  onSelectTemplateId: (templateId: string) => void;
  onDocChange: (doc: JSONContent) => void;
  onDiscardDraft: () => void;
  onOpenPreview: () => void;
  onDownloadPdf: () => void;
  onRequestSubmit: () => void;
}

export const ReportPane: React.FC<ReportPaneProps> = ({
  exam,
  radiologistName,
  templates,
  templatesLoading,
  templatesError,
  selectedTemplateId,
  editorInitialDoc,
  editorKey,
  hasLocalDraft,
  saveState,
  newerVersionWarning,
  unresolvedBlockList,
  isSubmitting,
  isMaximized = false,
  showMaximizeButton = false,
  onToggleMaximize,
  onSelectTemplateId,
  onDocChange,
  onDiscardDraft,
  onOpenPreview,
  onDownloadPdf,
  onRequestSubmit,
}) => {
  const [activeTab, setActiveTab] = useState<ReportPaneTab>('report');

  const latestSubmitted = exam.latestSubmittedReport ?? null;
  const nextVersionNumber = (latestSubmitted?.version ?? 0) + 1;

  const activeTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) ?? null,
    [templates, selectedTemplateId]
  );

  const templateExists = Boolean(activeTemplate);
  const isTemplateUnavailable =
    !templatesLoading &&
    !templatesError &&
    !templateExists &&
    (Boolean(selectedTemplateId) || hasLocalDraft || Boolean(latestSubmitted));
  const selectValue = templateExists
    ? selectedTemplateId
    : isTemplateUnavailable
    ? selectedTemplateId || '__unavailable__'
    : '';

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      {/* Pane Header: Template Dropdown + Disabled AI Assist + Maximize/Restore */}
      <div className="flex items-center justify-between gap-2 border-b border-[#DCE2EA] bg-[#F8FAFC] px-4 py-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <label
            htmlFor="workspace-template-select"
            className="text-xs font-semibold text-[#17212D] whitespace-nowrap shrink-0"
          >
            Template
          </label>
          <select
            id="workspace-template-select"
            value={selectValue}
            onChange={(e) => onSelectTemplateId(e.target.value)}
            disabled={
              templatesLoading ||
              (templates.length === 0 && !isTemplateUnavailable)
            }
            title={
              activeTemplate?.description ||
              (isTemplateUnavailable ? 'Template no longer available' : undefined) ||
              templatesError ||
              undefined
            }
            aria-label="Select report template"
            className="min-w-0 max-w-[340px] flex-1 truncate rounded-md border border-[#DCE2EA] bg-white px-2.5 py-1 text-xs font-medium text-[#0F766E] focus:border-[#0F766E] focus:outline-none disabled:bg-[#F1F5F9] disabled:text-[#64748B]"
          >
            {templatesLoading && templates.length === 0 ? (
              <option value="">Loading templates...</option>
            ) : templates.length === 0 && !isTemplateUnavailable ? (
              <option value="">
                {templatesError ? 'Unable to load templates' : 'No templates available'}
              </option>
            ) : (
              <>
                {isTemplateUnavailable && (
                  <option
                    value={selectedTemplateId || '__unavailable__'}
                    disabled
                  >
                    Template no longer available
                  </option>
                )}
                {templates.map((tpl) => (
                  <option key={tpl.id} value={tpl.id} title={tpl.description}>
                    {tpl.description ? `${tpl.name} — ${tpl.description}` : tpl.name}
                  </option>
                ))}
              </>
            )}
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled
            title="Coming soon"
            aria-label="AI Assist (Coming soon)"
            className="inline-flex items-center gap-1.5 rounded-md border border-[#DCE2EA] bg-[#F1F5F9] px-3 py-1.5 text-xs font-medium text-[#94A3B8] cursor-not-allowed whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>AI Assist</span>
          </button>

          {showMaximizeButton && onToggleMaximize && (
            <button
              type="button"
              onClick={onToggleMaximize}
              aria-label={
                isMaximized ? 'Restore report pane' : 'Maximize report pane'
              }
              title={isMaximized ? 'Restore split view' : 'Maximize report pane'}
              className="rounded-md p-1.5 text-[#64748B] hover:bg-white hover:text-[#17212D] transition-colors shrink-0"
            >
              {isMaximized ? (
                <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Tabs: Report | AI Analysis */}
      <div
        className="flex items-center gap-1 border-b border-[#DCE2EA] bg-white px-4 shrink-0"
        role="tablist"
        aria-label="Report workspace tabs"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'report'}
          onClick={() => setActiveTab('report')}
          className={`border-b-2 px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'report'
              ? 'border-[#0F766E] text-[#0F766E]'
              : 'border-transparent text-[#64748B] hover:text-[#17212D]'
          }`}
        >
          Report
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'ai-analysis'}
          onClick={() => setActiveTab('ai-analysis')}
          className={`border-b-2 px-3 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'ai-analysis'
              ? 'border-[#0F766E] text-[#0F766E]'
              : 'border-transparent text-[#64748B] hover:text-[#17212D]'
          }`}
        >
          AI Analysis
        </button>
      </div>

      {/* Tab Content Area (Both tabs kept mounted so switching never loses editor state) */}
      <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
        {/* Tab 1: Read-Only DB Header + Warnings + Single Tiptap ReportEditor */}
        <div
          role="tabpanel"
          aria-hidden={activeTab !== 'report'}
          className={
            activeTab === 'report'
              ? 'flex flex-1 min-h-0 flex-col overflow-hidden'
              : 'hidden'
          }
        >
          {/* Read-only DB Header (outside editable document) */}
          <div className="border-b border-[#DCE2EA] bg-[#F8FAFC] px-4 py-2.5 shrink-0">
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-x-4 gap-y-1.5 text-xs">
              <div className="min-w-0">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                  Patient Name
                </span>
                <span className="block truncate font-semibold text-[#17212D]">
                  {exam.patientName}
                </span>
              </div>
              <div className="min-w-0">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                  Patient ID
                </span>
                <span className="block truncate font-mono font-medium text-[#17212D] tabular-nums">
                  {exam.patientId}
                </span>
              </div>
              <div className="min-w-0">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                  Age
                </span>
                <span className="block font-medium text-[#17212D] tabular-nums">
                  {exam.age}Y
                </span>
              </div>
              <div className="min-w-0">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                  Sex
                </span>
                <span className="block font-medium text-[#17212D]">
                  {exam.sex}
                </span>
              </div>
              <div className="col-span-2 sm:col-span-1 min-w-0">
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                  Radiologist
                </span>
                <span className="block truncate font-medium text-[#17212D]">
                  {radiologistName}
                </span>
              </div>
            </div>
          </div>

          {newerVersionWarning && (
            <div className="flex items-center gap-2 border-b border-[#FDE68A] bg-[#FFFBEB] px-4 py-2 text-xs text-[#B45309] shrink-0">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{newerVersionWarning}</span>
            </div>
          )}

          {unresolvedBlockList.length > 0 && (
            <div className="flex items-start gap-2 border-b border-[#FECACA] bg-[#FEF2F2] px-4 py-2 text-xs text-[#B91C1C] shrink-0">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <span className="font-semibold">
                  Submission blocked — resolve template placeholders first:
                </span>{' '}
                <span className="font-mono break-words">
                  {unresolvedBlockList.join(', ')}
                </span>
              </div>
            </div>
          )}

          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <ReportEditor
              key={editorKey}
              initialDoc={editorInitialDoc}
              onChange={onDocChange}
            />
          </div>
        </div>

        {/* Tab 2: AI Analysis Empty State */}
        <div
          role="tabpanel"
          aria-hidden={activeTab !== 'ai-analysis'}
          className={
            activeTab === 'ai-analysis'
              ? 'flex flex-1 min-h-0 overflow-y-auto clinical-scroll items-center justify-center p-6 text-center'
              : 'hidden'
          }
        >
          <div className="max-w-sm space-y-3">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg border border-[#DCE2EA] bg-[#F8FAFC] text-[#64748B]">
              <Sparkles className="w-5 h-5" aria-hidden="true" />
            </div>
            <h3 className="text-sm font-semibold text-[#17212D]">
              AI Analysis
            </h3>
            <p className="text-xs leading-relaxed text-[#64748B]">
              Automated processing steps, extracted imaging findings, and AI
              structured observations will appear here once AI Assist is enabled
              for this study.
            </p>
          </div>
        </div>
      </div>

      {/* Sticky Footer: Draft / Submitted Status + Preview, Download PDF, Submit report */}
      <div className="border-t border-[#DCE2EA] bg-[#F8FAFC] px-4 py-2.5 shrink-0">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Status Indicator + Discard Draft */}
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {saveState === 'saving' ? (
              <span className="text-xs font-medium text-[#64748B] whitespace-nowrap">
                Saving draft...
              </span>
            ) : saveState === 'unsaved' ? (
              <span className="text-xs font-medium text-[#B45309] whitespace-nowrap">
                Unsaved edits
              </span>
            ) : hasLocalDraft ? (
              <span className="text-xs font-medium text-[#0F766E] whitespace-nowrap">
                Draft saved on this device
              </span>
            ) : latestSubmitted ? (
              <span
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D] truncate"
                title={`Submitted v${latestSubmitted.version} by ${latestSubmitted.submitterName} on ${formatClinicalDateTime(
                  latestSubmitted.submittedAt
                )}`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  Submitted v{latestSubmitted.version} ·{' '}
                  {latestSubmitted.submitterName}
                </span>
              </span>
            ) : (
              <span className="text-xs text-[#64748B] whitespace-nowrap">
                No draft saved yet
              </span>
            )}

            {hasLocalDraft && (
              <button
                type="button"
                onClick={onDiscardDraft}
                disabled={isSubmitting}
                title="Discard local draft from this device"
                className="inline-flex items-center gap-1 rounded border border-[#FECACA] bg-[#FEF2F2] px-2 py-1 text-[11px] font-medium text-[#B91C1C] hover:bg-[#FEE2E2] disabled:opacity-50 whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Discard draft</span>
              </button>
            )}
          </div>

          {/* Primary & Secondary Report Actions */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenPreview}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE2EA] bg-white px-3 py-1.5 text-xs font-medium text-[#17212D] hover:bg-[#F4F6F9] transition-colors whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5 text-[#64748B]" aria-hidden="true" />
              <span>Preview</span>
            </button>

            <button
              type="button"
              onClick={onDownloadPdf}
              disabled={!latestSubmitted}
              title={
                latestSubmitted
                  ? `Download PDF (v${latestSubmitted.version})`
                  : 'Submit a report to enable official PDF download'
              }
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                latestSubmitted
                  ? 'border border-[#DCE2EA] bg-white text-[#17212D] hover:bg-[#F4F6F9]'
                  : 'border border-[#DCE2EA] bg-[#F1F5F9] text-[#94A3B8] cursor-not-allowed'
              }`}
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download PDF</span>
            </button>

            <button
              type="button"
              onClick={onRequestSubmit}
              disabled={isSubmitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#115E59] disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {isSubmitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>
                {isSubmitting
                  ? 'Submitting...'
                  : latestSubmitted
                  ? `Submit report (v${nextVersionNumber})`
                  : 'Submit report'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
