import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Download,
  Eye,
  FilePlus2,
  FileText,
  History,
  Image as ImageIcon,
  Lock,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import {
  AiFieldOrigin,
  ExaminationRecord,
  OctraySettings,
  ReportFields,
  ReportSectionKey,
  ReportTemplate,
  SmartPreset,
  StudyPhase,
  StudySegmentationState,
} from '../../types/octray';
import {
  generateSimulatedAiDraft,
  standardizeTerminologyText,
} from '../../services/simulatedAi';
import { downloadReportPdf, formatClinicalDateTime } from '../../services/pdfGenerator';
import {
  normalizeToRichHtml,
  richHtmlToPlainText,
  stripAiPrefixPreservingFormatting,
} from '../../utils/richText';
import { SimulatedDicomViewer } from '../viewer/SimulatedDicomViewer';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { ReportPreviewModal } from './ReportPreviewModal';
import { RichReportEditor } from '../workspace/RichReportEditor';

interface WorkspaceScreenProps {
  exam: ExaminationRecord;
  templates: ReportTemplate[];
  smartPresets: SmartPreset[];
  settings: OctraySettings;
  onBackToWorklist: () => void;
  onUpdateExam: (updated: ExaminationRecord) => void;
  onSaveNewPreset: (preset: Omit<SmartPreset, 'id' | 'createdAt'>) => void;
  onNotify: (
    title: string,
    description?: string,
    tone?: 'success' | 'info' | 'warning' | 'error'
  ) => void;
}

const ALL_REPORT_KEYS: ReportSectionKey[] = [
  'findings',
  'impression',
  'comparison',
  'technique',
  'clinicalIndication',
];

export const WorkspaceScreen: React.FC<WorkspaceScreenProps> = ({
  exam,
  templates,
  smartPresets,
  settings,
  onBackToWorklist,
  onUpdateExam,
  onSaveNewPreset,
  onNotify,
}) => {
  // Independent visibility toggles for each of the 3 panels + Segmentation side panel
  const [showInfoPanel, setShowInfoPanel] = useState(true);
  const [showViewerPanel, setShowViewerPanel] = useState(true);
  const [showReportPanel, setShowReportPanel] = useState(true);
  const [segmentationOpen, setSegmentationOpen] = useState(false);
  const [showVersionHistory, setShowVersionHistory] = useState(false);

  // Local editor state synced to exam (preserved across panel close/reopen)
  const [fields, setFields] = useState<ReportFields>(exam.currentFields);
  const [fieldOrigin, setFieldOrigin] = useState<AiFieldOrigin>(exam.fieldOrigin);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(exam.templateId);
  const [lastSavedAt, setLastSavedAt] = useState<string>(exam.lastSavedAt);
  const [saveState, setSaveState] = useState<'saved' | 'unsaved' | 'saving'>('saved');

  // AI Draft Simulation state
  const [aiProcessingStage, setAiProcessingStage] = useState<string | null>(null);
  const [pendingAiConfirm, setPendingAiConfirm] = useState<boolean>(false);

  // Preview modal
  const [previewOpen, setPreviewOpen] = useState(false);

  const isDone = exam.phase === 'Done';

  const activeTemplate = useMemo(
    () =>
      templates.find((t) => t.id === selectedTemplateId) ??
      templates.find((t) => t.isDefault) ??
      templates[0],
    [templates, selectedTemplateId]
  );

  // Sync local workspace state when switching to a different examination
  useEffect(() => {
    setFields({
      ...exam.currentFields,
      comparison: exam.currentFields.comparison || 'None Available',
    });
    setFieldOrigin(exam.fieldOrigin);
    setSelectedTemplateId(exam.templateId);
    setLastSavedAt(exam.lastSavedAt);
    setSaveState('saved');
    setAiProcessingStage(null);
  }, [exam.id]);

  // Persist helper (never resets startedAt or phase once In Progress / Done)
  const commitSave = useCallback(
    (
      nextFields: ReportFields,
      nextOrigin: AiFieldOrigin,
      nextTemplateId: string,
      explicitToast = false
    ) => {
      const nowIso = new Date().toISOString();
      const nextPhase: StudyPhase = exam.phase === 'Done' ? 'Done' : 'In Progress';
      const nextStartedAt = exam.startedAt || nowIso;

      const updatedVersions = exam.versions.map((v) =>
        v.versionNumber === exam.activeVersionNumber && v.phase !== 'Done'
          ? {
              ...v,
              fields: nextFields,
              phase: nextPhase,
            }
          : v
      );

      onUpdateExam({
        ...exam,
        phase: nextPhase,
        startedAt: nextStartedAt,
        templateId: nextTemplateId,
        currentFields: nextFields,
        fieldOrigin: nextOrigin,
        lastSavedAt: nowIso,
        versions: updatedVersions,
      });

      setLastSavedAt(nowIso);
      setSaveState('saved');
      if (explicitToast) {
        onNotify('Draft saved', `Saved at ${formatClinicalDateTime(nowIso)}`, 'success');
      }
    },
    [exam, onUpdateExam, onNotify]
  );

  // Debounced autosave (1.2s after edit)
  useEffect(() => {
    if (isDone || !settings.autosaveEnabled || saveState !== 'unsaved') return;
    const timer = window.setTimeout(() => {
      setSaveState('saving');
      commitSave(fields, fieldOrigin, selectedTemplateId, false);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [
    fields,
    fieldOrigin,
    selectedTemplateId,
    saveState,
    isDone,
    settings.autosaveEnabled,
    commitSave,
  ]);

  const updateField = (
    key: ReportSectionKey,
    value: string,
    originOverride?: AiFieldOrigin[ReportSectionKey]
  ) => {
    if (isDone) return;
    const nextFields = { ...fields, [key]: value };
    const nextOrigin: AiFieldOrigin = {
      ...fieldOrigin,
      [key]:
        originOverride ??
        (fieldOrigin[key] === 'ai-unreviewed'
          ? 'physician-reviewed'
          : fieldOrigin[key] ?? 'manual'),
    };
    setFields(nextFields);
    setFieldOrigin(nextOrigin);
    setSaveState('unsaved');
  };

  const markSectionReviewed = (key: ReportSectionKey) => {
    const cleaned = stripAiPrefixPreservingFormatting(fields[key]);
    const nextFields = { ...fields, [key]: cleaned };
    const nextOrigin: AiFieldOrigin = { ...fieldOrigin, [key]: 'physician-reviewed' };
    setFields(nextFields);
    setFieldOrigin(nextOrigin);
    commitSave(nextFields, nextOrigin, selectedTemplateId, false);
    const labelMap: Record<ReportSectionKey, string> = {
      findings: 'Findings',
      impression: 'Impression',
      comparison: 'Comparison',
      technique: 'Technique',
      clinicalIndication: 'Clinical Indication',
    };
    onNotify(
      'Section marked reviewed',
      `${labelMap[key]} confirmed by radiologist.`,
      'info'
    );
  };

  const markAllReviewed = () => {
    const nextFields = { ...fields };
    const nextOrigin: AiFieldOrigin = { ...fieldOrigin };
    for (const k of ALL_REPORT_KEYS) {
      if (nextOrigin[k] === 'ai-unreviewed') {
        nextFields[k] = stripAiPrefixPreservingFormatting(nextFields[k]);
        nextOrigin[k] = 'physician-reviewed';
      }
    }
    setFields(nextFields);
    setFieldOrigin(nextOrigin);
    commitSave(nextFields, nextOrigin, selectedTemplateId, false);
    onNotify('All AI draft sections reviewed', 'Ready for final approval.', 'success');
  };

  // Simulated AI Generate (never overwrites Comparison or Clinical Indication)
  const runSimulatedAiGeneration = () => {
    if (isDone) return;
    setAiProcessingStage('1/3 Inspecting study metadata and clinical indication...');

    window.setTimeout(() => {
      setAiProcessingStage('2/3 Mapping structured findings to reporting template...');
    }, 450);

    window.setTimeout(() => {
      setAiProcessingStage('3/3 Preparing simulated AI demonstration draft...');
    }, 900);

    window.setTimeout(() => {
      try {
        const generated = generateSimulatedAiDraft(exam);
        const nextFields: ReportFields = {
          ...fields,
          technique: fields.technique.trim()
            ? fields.technique
            : generated.technique ?? fields.technique,
          findings: generated.findings ?? fields.findings,
          impression: generated.impression ?? fields.impression,
          comparison: fields.comparison || 'None Available',
          clinicalIndication: fields.clinicalIndication,
        };
        const nextOrigin: AiFieldOrigin = {
          ...fieldOrigin,
          findings: 'ai-unreviewed',
          impression: 'ai-unreviewed',
        };
        setFields(nextFields);
        setFieldOrigin(nextOrigin);
        setAiProcessingStage(null);
        commitSave(nextFields, nextOrigin, selectedTemplateId, false);
        onNotify(
          'AI draft generated',
          'Simulated findings and impression require radiologist review.',
          'info'
        );
      } catch {
        setAiProcessingStage(null);
        onNotify(
          'Simulated AI draft unavailable',
          'Continue with manual reporting.',
          'warning'
        );
      }
    }, 1350);
  };

  const requestAiGenerate = () => {
    if (isDone || aiProcessingStage) return;
    const hasExistingEdits =
      Boolean(richHtmlToPlainText(fields.findings).trim()) ||
      Boolean(richHtmlToPlainText(fields.impression).trim());
    if (hasExistingEdits) {
      setPendingAiConfirm(true);
    } else {
      runSimulatedAiGeneration();
    }
  };

  const handleStandardizeTerminology = () => {
    if (isDone) return;
    const nextFields: ReportFields = {
      ...fields,
      findings: standardizeTerminologyText(fields.findings),
      impression: standardizeTerminologyText(fields.impression),
    };
    const nextOrigin: AiFieldOrigin = {
      ...fieldOrigin,
      findings: richHtmlToPlainText(fields.findings).trim()
        ? 'ai-unreviewed'
        : fieldOrigin.findings,
      impression: richHtmlToPlainText(fields.impression).trim()
        ? 'ai-unreviewed'
        : fieldOrigin.impression,
    };
    setFields(nextFields);
    setFieldOrigin(nextOrigin);
    setSaveState('unsaved');
    onNotify(
      'Terminology standardized',
      'Clinical phrasing normalized (demo simulation).',
      'info'
    );
  };

  // Switching template directly from upper toolbar (never overwrites existing edits)
  const handleSelectTemplateId = (newTemplateId: string) => {
    setSelectedTemplateId(newTemplateId);
    const tpl = templates.find((t) => t.id === newTemplateId);
    if (!tpl) return;
    const nextFields: ReportFields = {
      findings: richHtmlToPlainText(fields.findings).trim()
        ? fields.findings
        : tpl.normalPresetFields.findings || '',
      impression: richHtmlToPlainText(fields.impression).trim()
        ? fields.impression
        : tpl.normalPresetFields.impression || '',
      comparison: fields.comparison.trim()
        ? fields.comparison
        : tpl.normalPresetFields.comparison || 'None Available',
      technique: fields.technique.trim()
        ? fields.technique
        : tpl.normalPresetFields.technique || '',
      clinicalIndication: fields.clinicalIndication,
    };
    setFields(nextFields);
    commitSave(nextFields, fieldOrigin, newTemplateId, false);
    onNotify('Template selected', `${tpl.name} applied without overwriting edits.`, 'info');
  };

  // Finalization & Versioning
  const handleApproveAndFinalize = () => {
    const nowIso = new Date().toISOString();
    const cleanedFields: ReportFields = { ...fields };
    const nextOrigin: AiFieldOrigin = { ...fieldOrigin };
    for (const k of ALL_REPORT_KEYS) {
      cleanedFields[k] = stripAiPrefixPreservingFormatting(cleanedFields[k]);
      nextOrigin[k] = 'physician-reviewed';
    }

    const updatedVersions = exam.versions.map((v) =>
      v.versionNumber === exam.activeVersionNumber
        ? {
            ...v,
            phase: 'Done' as const,
            fields: cleanedFields,
            approvedAt: nowIso,
            approvedBy: settings.radiologistName,
            note:
              exam.activeVersionNumber > 1
                ? 'Signed addendum report version.'
                : 'Signed clinical report.',
          }
        : v
    );

    const finalizedExam: ExaminationRecord = {
      ...exam,
      phase: 'Done',
      startedAt: exam.startedAt || nowIso,
      completedAt: nowIso,
      templateId: selectedTemplateId,
      currentFields: cleanedFields,
      fieldOrigin: nextOrigin,
      lastSavedAt: nowIso,
      versions: updatedVersions,
    };

    setFields(cleanedFields);
    setFieldOrigin(nextOrigin);
    setLastSavedAt(nowIso);
    setSaveState('saved');
    onUpdateExam(finalizedExam);
    onNotify(
      'Report approved and finalized',
      'Study phase updated to Done. Official PDF export enabled.',
      'success'
    );
  };

  const handleCreateNewVersion = () => {
    const nextVerNum =
      Math.max(...exam.versions.map((v) => v.versionNumber), 0) + 1;
    const nowIso = new Date().toISOString();
    const newVersion = {
      versionNumber: nextVerNum,
      createdAt: nowIso,
      createdBy: settings.radiologistName,
      phase: 'In Progress' as const,
      fields: structuredClone(exam.currentFields),
      note: 'Addendum / revision created after finalization.',
    };

    const updatedExam: ExaminationRecord = {
      ...exam,
      phase: 'In Progress',
      completedAt: undefined,
      activeVersionNumber: nextVerNum,
      versions: [...exam.versions, newVersion],
      lastSavedAt: nowIso,
    };

    setFields(newVersion.fields);
    setSaveState('saved');
    onUpdateExam(updatedExam);
    onNotify(
      `Created addendum v${nextVerNum}`,
      'Report reopened for revision.',
      'info'
    );
  };

  const handleUpdateSegmentation = useCallback(
    (nextSegmentation: StudySegmentationState) => {
      onUpdateExam({
        ...exam,
        segmentation: nextSegmentation,
      });
    },
    [exam, onUpdateExam]
  );

  const handleTransferSegmentationToReport = useCallback(
    (
      htmlBlock: string,
      includedCount: number,
      nextSegmentation: StudySegmentationState
    ) => {
      if (isDone) return;
      const existingRich = normalizeToRichHtml(fields.findings);
      const hasExisting = Boolean(richHtmlToPlainText(existingRich).trim());
      const nextFindings = hasExisting
        ? `${existingRich}${htmlBlock}`
        : htmlBlock;

      const nextFields: ReportFields = {
        ...fields,
        findings: nextFindings,
      };
      const nextOrigin: AiFieldOrigin = {
        ...fieldOrigin,
        findings: 'physician-reviewed',
      };
      const nowIso = new Date().toISOString();
      const nextPhase: StudyPhase = exam.phase === 'Done' ? 'Done' : 'In Progress';

      setFields(nextFields);
      setFieldOrigin(nextOrigin);
      setLastSavedAt(nowIso);
      setSaveState('saved');

      onUpdateExam({
        ...exam,
        phase: nextPhase,
        startedAt: exam.startedAt || nowIso,
        templateId: selectedTemplateId,
        currentFields: nextFields,
        fieldOrigin: nextOrigin,
        lastSavedAt: nowIso,
        segmentation: nextSegmentation,
        versions: exam.versions.map((v) =>
          v.versionNumber === exam.activeVersionNumber && v.phase !== 'Done'
            ? { ...v, fields: nextFields, phase: nextPhase }
            : v
        ),
      });

      onNotify(
        'Approved measurements inserted',
        `Appended ${includedCount} approved structure(s) to Findings without overwriting existing content.`,
        'success'
      );
    },
    [
      isDone,
      fields,
      fieldOrigin,
      exam,
      selectedTemplateId,
      onUpdateExam,
      onNotify,
    ]
  );

  const openPanelCount =
    Number(showInfoPanel) + Number(showViewerPanel) + Number(showReportPanel);

  const infoPanelWidthClass =
    openPanelCount === 3 ? 'w-full lg:w-[270px] shrink-0' : 'flex-1 min-w-0';

  const viewerPanelFlexClass =
    segmentationOpen && showReportPanel ? 'flex-[1.65] min-w-0' : 'flex-1 min-w-0';

  const readOnlyIndication = fields.clinicalIndication || exam.clinicalIndication;
  const readOnlyTechnique =
    fields.technique || exam.currentFields.technique || 'Standard imaging protocol.';

  return (
    <div className="flex h-[calc(100vh-56px)] flex-col overflow-hidden bg-[#F4F6F9]">
      {/* Top Toolbar (No patient info or report phase/status; clean panel controls only) */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE2EA] bg-white px-4 py-2 shrink-0">
        <button
          type="button"
          onClick={onBackToWorklist}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE2EA] bg-white px-3 py-1.5 text-xs font-medium text-[#17212D] hover:bg-[#F4F6F9] transition-colors whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Worklist</span>
        </button>

        {/* Independent Panel Visibility Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-[#64748B] mr-1 hidden sm:inline">
            Workspace panels:
          </span>
          <button
            type="button"
            onClick={() => setShowInfoPanel((p) => !p)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              showInfoPanel
                ? 'border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]'
                : 'border-[#DCE2EA] bg-white text-[#64748B] hover:text-[#17212D]'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Patient & Study Info</span>
          </button>

          <button
            type="button"
            onClick={() => setShowViewerPanel((p) => !p)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              showViewerPanel
                ? 'border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]'
                : 'border-[#DCE2EA] bg-white text-[#64748B] hover:text-[#17212D]'
            }`}
          >
            <ImageIcon className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Imaging Viewer</span>
          </button>

          <button
            type="button"
            onClick={() => setShowReportPanel((p) => !p)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              showReportPanel
                ? 'border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]'
                : 'border-[#DCE2EA] bg-white text-[#64748B] hover:text-[#17212D]'
            }`}
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Structured Report</span>
          </button>
        </div>
      </div>

      {/* Main Three-Part Clinical Workstation */}
      <div className="flex flex-1 min-h-0 flex-col lg:flex-row overflow-hidden">
        {openPanelCount === 0 && (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <p className="text-sm font-semibold text-[#17212D]">
              All workspace panels are closed
            </p>
            <p className="mt-1 text-xs text-[#64748B]">
              Reopen any panel below or from the workspace toolbar above.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setShowInfoPanel(true)}
                className="rounded-lg border border-[#DCE2EA] bg-white px-3 py-2 text-xs font-medium text-[#17212D] hover:bg-[#F8FAFC]"
              >
                Open Patient & Study Info
              </button>
              <button
                type="button"
                onClick={() => setShowViewerPanel(true)}
                className="rounded-lg border border-[#DCE2EA] bg-white px-3 py-2 text-xs font-medium text-[#17212D] hover:bg-[#F8FAFC]"
              >
                Open Imaging Viewer
              </button>
              <button
                type="button"
                onClick={() => setShowReportPanel(true)}
                className="rounded-lg bg-[#0F766E] px-3 py-2 text-xs font-medium text-white hover:bg-[#115E59]"
              >
                Open Structured Report
              </button>
            </div>
          </div>
        )}

        {/* A. Left Panel — Patient & Study Information (Includes read-only Clinical Indication & Technique) */}
        {showInfoPanel && (
          <aside
            className={`${infoPanelWidthClass} border-b lg:border-b-0 lg:border-r border-[#DCE2EA] bg-white overflow-y-auto clinical-scroll p-4 space-y-5 transition-all duration-200`}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wide text-[#64748B]">
                Patient & Study Information
              </h2>
              <button
                type="button"
                onClick={() => setShowInfoPanel(false)}
                className="rounded p-1 text-[#64748B] hover:bg-[#F4F6F9] hover:text-[#17212D]"
                aria-label="Close Patient & Study Information panel"
                title="Close panel"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <dl className="space-y-2.5 text-xs">
              <div>
                <dt className="text-[#64748B]">Patient Name</dt>
                <dd className="font-semibold text-[#17212D] mt-0.5">{exam.patientName}</dd>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <dt className="text-[#64748B]">Patient ID</dt>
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
              </div>
              <div>
                <dt className="text-[#64748B]">Date of Birth</dt>
                <dd className="font-mono text-[#17212D] mt-0.5 tabular-nums">{exam.dob}</dd>
              </div>

              <div className="border-t border-[#DCE2EA] pt-2.5">
                <dt className="text-[#64748B]">Examination Type</dt>
                <dd className="font-semibold text-[#17212D] mt-0.5">
                  {exam.examinationType}
                </dd>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <dt className="text-[#64748B]">Modality</dt>
                  <dd className="font-mono font-medium text-[#17212D] mt-0.5">
                    {exam.modality}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#64748B]">Accession</dt>
                  <dd className="font-mono text-[#17212D] mt-0.5 tabular-nums truncate">
                    {exam.accessionNumber}
                  </dd>
                </div>
              </div>
              <div>
                <dt className="text-[#64748B]">Examination Date & Time</dt>
                <dd className="font-mono text-[#17212D] mt-0.5 tabular-nums">
                  {formatClinicalDateTime(exam.examDateTime)}
                </dd>
              </div>
              <div>
                <dt className="text-[#64748B]">Referring Physician</dt>
                <dd className="text-[#17212D] mt-0.5">{exam.referringPhysician}</dd>
              </div>
              <div>
                <dt className="text-[#64748B]">Assigned Radiologist</dt>
                <dd className="text-[#17212D] mt-0.5">{exam.assignedRadiologist}</dd>
              </div>

              {/* Read-only Clinical Indication */}
              <div className="border-t border-[#DCE2EA] pt-2.5">
                <dt className="text-[#64748B] font-medium">Clinical Indication</dt>
                <dd className="mt-1 rounded-md border border-[#DCE2EA] bg-[#F8FAFC] p-2.5 text-xs leading-relaxed text-[#17212D]">
                  {readOnlyIndication}
                </dd>
              </div>

              {/* Read-only Technique */}
              <div>
                <dt className="text-[#64748B] font-medium">Technique</dt>
                <dd className="mt-1 rounded-md border border-[#DCE2EA] bg-[#F8FAFC] p-2.5 text-xs leading-relaxed text-[#17212D]">
                  {readOnlyTechnique}
                </dd>
              </div>
            </dl>

            {/* Report Versions History */}
            <div className="border-t border-[#DCE2EA] pt-3">
              <button
                type="button"
                onClick={() => setShowVersionHistory((p) => !p)}
                className="flex w-full items-center justify-between text-xs font-semibold text-[#17212D]"
              >
                <span className="inline-flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-[#64748B]" aria-hidden="true" />
                  <span>Report Versions ({exam.versions.length})</span>
                </span>
                <ChevronRight
                  className={`w-3.5 h-3.5 text-[#64748B] transition-transform ${
                    showVersionHistory ? 'rotate-90' : ''
                  }`}
                />
              </button>
              {showVersionHistory && (
                <div className="mt-2.5 space-y-2">
                  {exam.versions.map((ver) => (
                    <div
                      key={ver.versionNumber}
                      className={`rounded-md border p-2.5 text-[11px] ${
                        ver.versionNumber === exam.activeVersionNumber
                          ? 'border-[#0F766E] bg-[#F0FDFA]'
                          : 'border-[#DCE2EA] bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="flex items-center justify-between font-semibold text-[#17212D]">
                        <span>Version v{ver.versionNumber}</span>
                        <span
                          className={
                            ver.phase === 'Done' ? 'text-[#15803D]' : 'text-[#B45309]'
                          }
                        >
                          {ver.phase}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[#64748B] tabular-nums">
                        {formatClinicalDateTime(ver.approvedAt || ver.createdAt)}
                      </p>
                      {ver.note && <p className="mt-0.5 text-[#64748B]">{ver.note}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        )}

        {/* B. Center Panel — Simulated DICOM Imaging Viewer */}
        {showViewerPanel && (
          <section
            className={`${viewerPanelFlexClass} min-h-[380px] p-3 bg-[#E9EEF4] flex flex-col transition-all duration-200 overflow-hidden`}
            aria-label="Simulated DICOM Imaging Viewer"
          >
            <div className="flex items-center justify-between mb-2 px-1 shrink-0">
              <span className="text-xs font-semibold text-[#17212D]">
                Imaging Viewer
              </span>
              <button
                type="button"
                onClick={() => setShowViewerPanel(false)}
                className="rounded p-1 text-[#64748B] hover:bg-white hover:text-[#17212D]"
                aria-label="Close Imaging Viewer panel"
                title="Close panel"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="flex-1 min-h-0">
              <SimulatedDicomViewer
                exam={exam}
                segmentationOpen={segmentationOpen}
                onToggleSegmentationPanel={(open) =>
                  setSegmentationOpen((prev) =>
                    typeof open === 'boolean' ? open : !prev
                  )
                }
                onUpdateSegmentation={handleUpdateSegmentation}
                onTransferSegmentationToReport={handleTransferSegmentationToReport}
                isReportLocked={isDone}
                onNotify={onNotify}
              />
            </div>
          </section>
        )}

        {/* C. Right Panel — Structured Reporting Workspace (Findings, Impression, Comparison) */}
        {showReportPanel && (
          <section
            className="flex-1 min-w-0 flex flex-col border-t lg:border-t-0 lg:border-l border-[#DCE2EA] bg-white min-h-0 transition-all duration-200 overflow-hidden"
            aria-label="Structured Report Editor"
          >
            {/* Upper Toolbar: Template selector + Save status + Save Draft + Preview + Close */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#DCE2EA] px-4 py-2.5 bg-[#F8FAFC] shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-semibold text-[#17212D] whitespace-nowrap">
                  Structured Report
                </span>
                <span className="text-[#CBD5E1]" aria-hidden="true">
                  ·
                </span>
                <select
                  value={selectedTemplateId}
                  onChange={(e) => handleSelectTemplateId(e.target.value)}
                  disabled={isDone}
                  aria-label="Select report template"
                  className="max-w-[220px] truncate rounded border border-transparent hover:border-[#DCE2EA] focus:border-[#0F766E] bg-transparent px-1.5 py-0.5 text-xs font-medium text-[#0F766E] focus:bg-white focus:outline-none disabled:text-[#64748B]"
                >
                  {templates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[11px] text-[#64748B] tabular-nums whitespace-nowrap">
                  {saveState === 'saving'
                    ? 'Saving...'
                    : saveState === 'unsaved'
                    ? 'Unsaved edits'
                    : `Saved ${new Date(lastSavedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`}
                </span>

                {!isDone && (
                  <button
                    type="button"
                    onClick={() =>
                      commitSave(fields, fieldOrigin, selectedTemplateId, true)
                    }
                    className="inline-flex items-center gap-1 rounded border border-[#DCE2EA] bg-white px-2.5 py-1 text-[11px] font-medium text-[#17212D] hover:bg-[#F4F6F9] whitespace-nowrap"
                    title="Save draft"
                  >
                    <Save className="w-3 h-3 text-[#64748B]" aria-hidden="true" />
                    <span>Save</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setPreviewOpen(true)}
                  className="inline-flex items-center gap-1 rounded border border-[#DCE2EA] bg-white px-2.5 py-1 text-[11px] font-medium text-[#17212D] hover:bg-[#F4F6F9] whitespace-nowrap"
                >
                  <Eye className="w-3 h-3 text-[#64748B]" aria-hidden="true" />
                  <span>Preview</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowReportPanel(false)}
                  className="rounded p-1 text-[#64748B] hover:bg-white hover:text-[#17212D]"
                  aria-label="Close Structured Report panel"
                  title="Close panel"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Done Lock Banner */}
            {isDone && (
              <div className="flex items-center justify-between gap-3 border-b border-[#BBF7D0] bg-[#F0FDF4] px-4 py-2.5 text-xs text-[#15803D] shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="font-medium truncate">
                    Finalized & Locked · Approved {formatClinicalDateTime(exam.completedAt)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCreateNewVersion}
                  className="inline-flex items-center gap-1 rounded border border-[#15803D] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#15803D] hover:bg-[#DCFCE7] whitespace-nowrap shrink-0"
                >
                  <FilePlus2 className="w-3 h-3" aria-hidden="true" />
                  <span>Create Addendum</span>
                </button>
              </div>
            )}

            {/* AI Processing Progress Indicator */}
            {aiProcessingStage && (
              <div className="border-b border-[#BFDBFE] bg-[#EFF6FF] px-4 py-2 text-xs text-[#1E40AF] flex items-center gap-2 shrink-0">
                <RefreshCw
                  className="w-3.5 h-3.5 animate-spin shrink-0"
                  aria-hidden="true"
                />
                <span>{aiProcessingStage}</span>
              </div>
            )}

            {/* Scrollable Structured Report Fields (Fixed order: Findings, Impression, Comparison) */}
            <div className="flex-1 overflow-y-auto clinical-scroll p-4 space-y-4">
              {/* 1. Findings (Rich Formatting + Smart Presets) */}
              <RichReportEditor
                key={`${exam.id}-findings`}
                id="field-findings"
                label="Findings"
                value={fields.findings}
                placeholder="Systematic anatomical observations. All AI-generated content requires review."
                readOnly={isDone}
                origin={fieldOrigin.findings}
                showAiBanner={settings.showAiAttributionBanner}
                presets={smartPresets}
                allowedPresetCategories={['Normal Findings', 'Common Phrases']}
                defaultSaveCategory="Normal Findings"
                minRows={6}
                onChange={(html) => updateField('findings', html)}
                onMarkReviewed={() => markSectionReviewed('findings')}
                onSaveNewPreset={onSaveNewPreset}
              />

              {/* 2. Impression (Rich Formatting + Smart Presets) */}
              <RichReportEditor
                key={`${exam.id}-impression`}
                id="field-impression"
                label="Impression"
                value={fields.impression}
                placeholder="Concise numbered summary of key imaging observations."
                readOnly={isDone}
                origin={fieldOrigin.impression}
                showAiBanner={settings.showAiAttributionBanner}
                presets={smartPresets}
                allowedPresetCategories={['Normal Impression', 'Common Phrases']}
                defaultSaveCategory="Normal Impression"
                minRows={4}
                onChange={(html) => updateField('impression', html)}
                onMarkReviewed={() => markSectionReviewed('impression')}
                onSaveNewPreset={onSaveNewPreset}
              />

              {/* 3. Comparison (Editable, defaults to "None Available") */}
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
                  readOnly={isDone}
                  onChange={(e) => updateField('comparison', e.target.value)}
                  placeholder="Prior relevant imaging studies and dates, or None Available."
                  rows={2}
                  className={`w-full rounded-lg border px-3 py-2 text-[13.5px] leading-relaxed transition-colors focus:outline-none ${
                    isDone
                      ? 'border-[#DCE2EA] bg-[#F8FAFC] text-[#475569]'
                      : 'border-[#DCE2EA] bg-white text-[#17212D] focus:border-[#0F766E]'
                  }`}
                />
              </div>
            </div>

            {/* Bottom Action Bar: Generate, Standardize, Approve & Finalize (or Download PDF when Done) */}
            <div className="border-t border-[#DCE2EA] bg-white px-4 py-3 shrink-0">
              {isDone ? (
                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        const file = downloadReportPdf(
                          exam,
                          settings,
                          activeTemplate,
                          fields
                        );
                        onNotify('PDF downloaded', file, 'success');
                      } catch {
                        onNotify('PDF download failed', 'Please retry.', 'error');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59] transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Download PDF</span>
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={requestAiGenerate}
                      disabled={Boolean(aiProcessingStage)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Generate</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleStandardizeTerminology}
                      disabled={Boolean(aiProcessingStage)}
                      className="rounded-lg border border-[#DCE2EA] bg-white px-3.5 py-2 text-xs font-medium text-[#17212D] hover:bg-[#F4F6F9] disabled:opacity-50 transition-colors whitespace-nowrap"
                    >
                      Standardize
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPreviewOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59] transition-colors whitespace-nowrap"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Approve & Finalize</span>
                  </button>
                </div>
              )}
            </div>
          </section>
        )}
      </div>

      {/* Confirmation Dialog when AI Generate would overwrite existing physician text */}
      <ConfirmDialog
        open={pendingAiConfirm}
        title="Replace existing report content?"
        description="This report already contains entered text in Findings or Impression. Your Comparison edits will not be modified."
        tone="warning"
        actions={[
          {
            label: 'Cancel',
            variant: 'secondary',
            onClick: () => setPendingAiConfirm(false),
          },
          {
            label: 'Keep Current Draft',
            variant: 'secondary',
            onClick: () => {
              setPendingAiConfirm(false);
              onNotify('Kept current draft', 'No existing edits were overwritten.', 'info');
            },
          },
          {
            label: 'Replace Current Draft',
            variant: 'primary',
            onClick: () => {
              setPendingAiConfirm(false);
              runSimulatedAiGeneration();
            },
          },
        ]}
        onClose={() => setPendingAiConfirm(false)}
      />

      {/* Screen 3: Report Preview & Approval Modal */}
      <ReportPreviewModal
        open={previewOpen}
        exam={exam}
        settings={settings}
        template={activeTemplate}
        draftFields={fields}
        fieldOrigin={fieldOrigin}
        onClose={() => setPreviewOpen(false)}
        onMarkAllReviewed={markAllReviewed}
        onApproveAndFinalize={handleApproveAndFinalize}
        onCreateNewVersion={handleCreateNewVersion}
        onNotify={onNotify}
      />
    </div>
  );
};
