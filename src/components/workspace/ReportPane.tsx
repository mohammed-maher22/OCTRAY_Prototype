import React, { useState } from 'react';
import {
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
import {
  AiFieldOrigin,
  ExaminationRecord,
  OctraySettings,
  ReportFields,
  ReportSectionKey,
  ReportTemplate,
  SmartPreset,
} from '../../types/octray';
import { formatClinicalDateTime } from '../../services/pdfGenerator';
import { RichReportEditor } from './RichReportEditor';

type ReportPaneTab = 'report' | 'ai-analysis';

interface ReportPaneProps {
  exam: ExaminationRecord;
  templates: ReportTemplate[];
  smartPresets: SmartPreset[];
  settings: OctraySettings;
  selectedTemplateId: string;
  fields: ReportFields;
  fieldOrigin: AiFieldOrigin;
  editorResetKey: number;
  hasLocalDraft: boolean;
  saveState: 'idle' | 'unsaved' | 'saving' | 'saved';
  newerVersionWarning: string | null;
  isSubmitting: boolean;
  isMaximized?: boolean;
  showMaximizeButton?: boolean;
  onToggleMaximize?: () => void;
  onSelectTemplateId: (templateId: string) => void;
  onUpdateField: (key: ReportSectionKey, value: string) => void;
  onMarkSectionReviewed: (key: ReportSectionKey) => void;
  onSaveNewPreset: (preset: Omit<SmartPreset, 'id' | 'createdAt'>) => void;
  onDiscardDraft: () => void;
  onOpenPreview: () => void;
  onDownloadPdf: () => void;
  onRequestSubmit: () => void;
}

export const ReportPane: React.FC<ReportPaneProps> = ({
  exam,
  templates,
  smartPresets,
  settings,
  selectedTemplateId,
  fields,
  fieldOrigin,
  editorResetKey,
  hasLocalDraft,
  saveState,
  newerVersionWarning,
  isSubmitting,
  isMaximized = false,
  showMaximizeButton = false,
  onToggleMaximize,
  onSelectTemplateId,
  onUpdateField,
  onMarkSectionReviewed,
  onSaveNewPreset,
  onDiscardDraft,
  onOpenPreview,
  onDownloadPdf,
  onRequestSubmit,
}) => {
  const [activeTab, setActiveTab] = useState<ReportPaneTab>('report');

  const latestSubmitted = exam.latestSubmittedReport ?? null;
  const nextVersionNumber = (latestSubmitted?.version ?? 0) + 1;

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
            value={selectedTemplateId}
            onChange={(e) => onSelectTemplateId(e.target.value)}
            aria-label="Select report template"
            className="min-w-0 max-w-[260px] flex-1 truncate rounded-md border border-[#DCE2EA] bg-white px-2.5 py-1 text-xs font-medium text-[#0F766E] focus:border-[#0F766E] focus:outline-none"
          >
            {templates.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.name}
              </option>
            ))}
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

      {/* Independent Scrollable Body (Both tabs kept mounted so switching never loses editor state) */}
      <div className="flex-1 min-h-0 overflow-y-auto clinical-scroll">
        {/* Tab 1: Structured Report Editor */}
        <div
          role="tabpanel"
          aria-hidden={activeTab !== 'report'}
          className={activeTab === 'report' ? 'flex flex-col' : 'hidden'}
        >
          {newerVersionWarning && (
            <div className="flex items-center gap-2 border-b border-[#FDE68A] bg-[#FFFBEB] px-4 py-2 text-xs text-[#B45309]">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{newerVersionWarning}</span>
            </div>
          )}

          <div className="p-4 space-y-4">
            <RichReportEditor
              key={`${exam.id}-findings-${editorResetKey}`}
              id="field-findings"
              label="Findings"
              value={fields.findings}
              placeholder="Systematic anatomical observations. All AI-generated content requires review."
              readOnly={false}
              origin={fieldOrigin.findings}
              showAiBanner={settings.showAiAttributionBanner}
              presets={smartPresets}
              allowedPresetCategories={['Normal Findings', 'Common Phrases']}
              defaultSaveCategory="Normal Findings"
              minRows={6}
              onChange={(html) => onUpdateField('findings', html)}
              onMarkReviewed={() => onMarkSectionReviewed('findings')}
              onSaveNewPreset={onSaveNewPreset}
            />

            <RichReportEditor
              key={`${exam.id}-impression-${editorResetKey}`}
              id="field-impression"
              label="Impression"
              value={fields.impression}
              placeholder="Concise numbered summary of key imaging observations."
              readOnly={false}
              origin={fieldOrigin.impression}
              showAiBanner={settings.showAiAttributionBanner}
              presets={smartPresets}
              allowedPresetCategories={['Normal Impression', 'Common Phrases']}
              defaultSaveCategory="Normal Impression"
              minRows={4}
              onChange={(html) => onUpdateField('impression', html)}
              onMarkReviewed={() => onMarkSectionReviewed('impression')}
              onSaveNewPreset={onSaveNewPreset}
            />

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="field-comparison"
                  className="text-xs font-semibold text-[#17212D]"
                >
                  Comparison
                  <span className="ml-1 text-[#B91C1C]" aria-label="required">
                    *
                  </span>
                </label>
                {fieldOrigin.comparison === 'physician-reviewed' && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#15803D]">
                    <CheckCircle2 className="w-3 h-3" aria-hidden="true" />
                    <span>Reviewed</span>
                  </span>
                )}
              </div>
              <textarea
                id="field-comparison"
                value={fields.comparison}
                onChange={(e) => onUpdateField('comparison', e.target.value)}
                placeholder="Prior relevant imaging studies and dates, or None Available."
                rows={2}
                className="w-full rounded-lg border border-[#DCE2EA] bg-white px-3 py-2 text-[13.5px] leading-relaxed text-[#17212D] transition-colors focus:border-[#0F766E] focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Tab 2: AI Analysis Empty State */}
        <div
          role="tabpanel"
          aria-hidden={activeTab !== 'ai-analysis'}
          className={
            activeTab === 'ai-analysis'
              ? 'flex min-h-full items-center justify-center p-6 text-center'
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
