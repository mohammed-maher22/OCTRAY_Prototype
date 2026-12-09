import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Download,
  Eye,
  FileArchive,
  FileText,
  History,
  Image as ImageIcon,
  Loader2,
  MonitorPlay,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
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
} from '../../types/octray';
import {
  fetchExaminationDetail,
  fetchLatestReportSummary,
  LatestReportSummary,
  markExaminationInProgressIfRequested,
  submitExaminationReport,
} from '../../services/examinations';
import { formatFileSize } from '../../services/studyUploadConverter';
import {
  clearExamDraft,
  loadExamDraft,
  saveExamDraft,
} from '../../utils/storage';
import {
  generateSimulatedAiDraft,
  standardizeTerminologyText,
} from '../../services/simulatedAi';
import {
  downloadReportPdf,
  formatClinicalDateTime,
} from '../../services/pdfGenerator';
import {
  richHtmlToPlainText,
  stripAiPrefixPreservingFormatting,
} from '../../utils/richText';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { StudyPhaseIndicator } from '../common/StatusBadge';
import { ReportPreviewModal } from './ReportPreviewModal';
import { RichReportEditor } from '../workspace/RichReportEditor';

interface WorkspaceScreenProps {
  examId: string;
  userId: string;
  userName: string;
  templates: ReportTemplate[];
  smartPresets: SmartPreset[];
  settings: OctraySettings;
  onBackToWorklist: () => void;
  onExamUpdated: (updated: ExaminationRecord) => void;
  onExamsRefreshNeeded: () => Promise<void>;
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

function buildConflictMessage(
  latest: LatestReportSummary,
  baseVersion: number,
  draftSavedAt: string | null
): string | null {
  const newerVersion = latest.version > baseVersion;
  const newerTimestamp =
    Boolean(draftSavedAt) &&
    new Date(latest.submittedAt).getTime() >
      new Date(draftSavedAt as string).getTime();

  if (!newerVersion && !newerTimestamp) {
    return null;
  }

  return `A newer report (v${latest.version}) was submitted by ${latest.submitterName} on ${formatClinicalDateTime(
    latest.submittedAt
  )} after your local draft was saved.`;
}

export const WorkspaceScreen: React.FC<WorkspaceScreenProps> = ({
  examId,
  userId,
  userName,
  templates,
  smartPresets,
  settings,
  onBackToWorklist,
  onExamUpdated,
  onExamsRefreshNeeded,
  onSaveNewPreset,
  onNotify,
}) => {
  // Loaded DB examination state
  const [exam, setExam] = useState<ExaminationRecord | null>(null);
  const [loadingExam, setLoadingExam] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState<boolean>(false);

  // Independent visibility toggles for each of the 3 panels
  const [showInfoPanel, setShowInfoPanel] = useState(true);
  const [showViewerPanel, setShowViewerPanel] = useState(true);
  const [showReportPanel, setShowReportPanel] = useState(true);
  const [showVersionHistory, setShowVersionHistory] = useState(false);

  // Local editor & device draft state
  const [fields, setFields] = useState<ReportFields>({
    findings: '',
    impression: '',
    comparison: 'None Available',
    technique: '',
    clinicalIndication: '',
  });
  const [fieldOrigin, setFieldOrigin] = useState<AiFieldOrigin>({});
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    settings.defaultTemplateId
  );
  const [hasLocalDraft, setHasLocalDraft] = useState<boolean>(false);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [draftBaseVersion, setDraftBaseVersion] = useState<number>(0);
  const [saveState, setSaveState] = useState<'idle' | 'unsaved' | 'saving' | 'saved'>(
    'idle'
  );
  const [editorResetKey, setEditorResetKey] = useState<number>(0);
  const [newerVersionWarning, setNewerVersionWarning] = useState<string | null>(
    null
  );

  // AI Draft Simulation state
  const [aiProcessingStage, setAiProcessingStage] = useState<string | null>(null);
  const [pendingAiConfirm, setPendingAiConfirm] = useState<boolean>(false);

  // Preview & Submit state
  const [previewOpen, setPreviewOpen] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const templatesRef = useRef(templates);
  templatesRef.current = templates;
  const defaultTemplateIdRef = useRef(settings.defaultTemplateId);
  defaultTemplateIdRef.current = settings.defaultTemplateId;

  const getDefaultTemplate = useCallback(() => {
    const list = templatesRef.current;
    return (
      list.find((t) => t.id === defaultTemplateIdRef.current) ??
      list.find((t) => t.isDefault) ??
      list[0]
    );
  }, []);

  const activeTemplate = useMemo(
    () =>
      templates.find((t) => t.id === selectedTemplateId) ??
      templates.find((t) => t.isDefault) ??
      templates[0],
    [templates, selectedTemplateId]
  );

  const hydrateEditorFromRecord = useCallback(
    (record: ExaminationRecord) => {
      const defaultTpl = getDefaultTemplate();
      const existingDraft = loadExamDraft(userId, record.id);

      if (existingDraft) {
        setFields({
          ...existingDraft.fields,
          comparison: existingDraft.fields.comparison || 'None Available',
          clinicalIndication:
            existingDraft.fields.clinicalIndication || record.clinicalIndication,
          technique:
            existingDraft.fields.technique ||
            defaultTpl?.normalPresetFields.technique ||
            '',
        });
        setFieldOrigin(existingDraft.fieldOrigin);
        setSelectedTemplateId(
          existingDraft.templateId || defaultTpl?.id || 'tpl-standard-structured'
        );
        setHasLocalDraft(true);
        setDraftSavedAt(existingDraft.savedAt);
        setDraftBaseVersion(existingDraft.baseReportVersion);
        setSaveState('saved');

        if (record.latestSubmittedReport) {
          const msg = buildConflictMessage(
            {
              id: record.latestSubmittedReport.id,
              version: record.latestSubmittedReport.version,
              submittedBy: record.latestSubmittedReport.submittedBy,
              submitterName: record.latestSubmittedReport.submitterName,
              submittedAt: record.latestSubmittedReport.submittedAt,
            },
            existingDraft.baseReportVersion,
            existingDraft.savedAt
          );
          setNewerVersionWarning(msg);
        } else {
          setNewerVersionWarning(null);
        }
      } else if (record.latestSubmittedReport) {
        const rep = record.latestSubmittedReport;
        setFields({
          findings: rep.content.findings,
          impression: rep.content.impression,
          comparison: rep.content.comparison || 'None Available',
          technique:
            rep.content.technique ||
            defaultTpl?.normalPresetFields.technique ||
            '',
          clinicalIndication:
            rep.content.clinicalIndication || record.clinicalIndication,
        });
        setFieldOrigin({
          findings: 'physician-reviewed',
          impression: 'physician-reviewed',
          comparison: 'physician-reviewed',
          technique: 'physician-reviewed',
          clinicalIndication: 'physician-reviewed',
        });
        setSelectedTemplateId(
          rep.content.templateId || defaultTpl?.id || 'tpl-standard-structured'
        );
        setHasLocalDraft(false);
        setDraftSavedAt(null);
        setDraftBaseVersion(rep.version);
        setSaveState('idle');
        setNewerVersionWarning(null);
      } else {
        setFields({
          findings: defaultTpl?.normalPresetFields.findings || '',
          impression: defaultTpl?.normalPresetFields.impression || '',
          comparison:
            defaultTpl?.normalPresetFields.comparison || 'None Available',
          technique: defaultTpl?.normalPresetFields.technique || '',
          clinicalIndication: record.clinicalIndication,
        });
        setFieldOrigin({
          comparison: 'manual',
          clinicalIndication: 'manual',
        });
        setSelectedTemplateId(defaultTpl?.id || 'tpl-standard-structured');
        setHasLocalDraft(false);
        setDraftSavedAt(null);
        setDraftBaseVersion(0);
        setSaveState('idle');
        setNewerVersionWarning(null);
      }

      setEditorResetKey((k) => k + 1);
    },
    [userId, getDefaultTemplate]
  );

  const loadWorkspaceExam = useCallback(async () => {
    setLoadingExam(true);
    setLoadError(null);
    setNotFound(false);

    try {
      const detail = await fetchExaminationDetail(examId);
      if (!detail) {
        setExam(null);
        setNotFound(true);
        return;
      }

      let resolved = detail;
      if (detail.phase === 'Requested') {
        try {
          const transitioned = await markExaminationInProgressIfRequested(examId);
          if (transitioned) {
            resolved = {
              ...detail,
              phase: 'In Progress',
              startedAt: detail.startedAt || detail.examDateTime,
            };
            void onExamsRefreshNeeded();
          }
        } catch {
          // Keep workspace open even if phase transition update is blocked
        }
      }

      setExam(resolved);
      onExamUpdated(resolved);
      hydrateEditorFromRecord(resolved);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Unable to load examination from database.'
      );
    } finally {
      setLoadingExam(false);
    }
  }, [examId, hydrateEditorFromRecord, onExamUpdated, onExamsRefreshNeeded]);

  useEffect(() => {
    setAiProcessingStage(null);
    setPreviewOpen(false);
    setConfirmSubmitOpen(false);
    void loadWorkspaceExam();
  }, [examId, loadWorkspaceExam]);

  const persistDraftNow = useCallback(
    (
      nextFields: ReportFields,
      nextOrigin: AiFieldOrigin,
      nextTemplateId: string,
      explicitToast = false
    ) => {
      if (!exam) return;
      const nowIso = new Date().toISOString();
      const baseVer =
        hasLocalDraft && draftBaseVersion > 0
          ? draftBaseVersion
          : exam.latestSubmittedReport?.version ?? 0;

      const ok = saveExamDraft(userId, exam.id, {
        fields: nextFields,
        fieldOrigin: nextOrigin,
        templateId: nextTemplateId,
        savedAt: nowIso,
        baseReportVersion: baseVer,
      });

      if (ok) {
        setHasLocalDraft(true);
        setDraftSavedAt(nowIso);
        setDraftBaseVersion(baseVer);
        setSaveState('saved');
        if (explicitToast) {
          onNotify(
            'Draft saved on this device',
            `Saved at ${formatClinicalDateTime(nowIso)}`,
            'success'
          );
        }
      } else if (explicitToast) {
        onNotify(
          'Unable to save local draft',
          'Browser storage may be unavailable or full.',
          'error'
        );
      }
    },
    [exam, userId, hasLocalDraft, draftBaseVersion, onNotify]
  );

  // Debounced autosave to localStorage under octray:draft:<userId>:<examId>
  useEffect(() => {
    if (!exam || saveState !== 'unsaved') return;
    const timer = window.setTimeout(() => {
      setSaveState('saving');
      persistDraftNow(fields, fieldOrigin, selectedTemplateId, false);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [exam, fields, fieldOrigin, selectedTemplateId, saveState, persistDraftNow]);

  const handleDiscardDraft = () => {
    if (!exam) return;
    clearExamDraft(userId, exam.id);
    hydrateEditorFromRecord(exam);
    onNotify(
      'Draft discarded',
      exam.latestSubmittedReport
        ? `Restored submitted report v${exam.latestSubmittedReport.version}.`
        : 'Restored default structured template.',
      'info'
    );
  };

  const updateField = (
    key: ReportSectionKey,
    value: string,
    originOverride?: AiFieldOrigin[ReportSectionKey]
  ) => {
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
    const nextOrigin: AiFieldOrigin = {
      ...fieldOrigin,
      [key]: 'physician-reviewed',
    };
    setFields(nextFields);
    setFieldOrigin(nextOrigin);
    persistDraftNow(nextFields, nextOrigin, selectedTemplateId, false);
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
    persistDraftNow(nextFields, nextOrigin, selectedTemplateId, false);
    onNotify(
      'All AI draft sections reviewed',
      'Ready for report submission.',
      'success'
    );
  };

  // Simulated AI Generate (never overwrites Comparison or Clinical Indication)
  const runSimulatedAiGeneration = () => {
    if (!exam) return;
    setAiProcessingStage(
      '1/3 Inspecting study metadata and clinical indication...'
    );

    window.setTimeout(() => {
      setAiProcessingStage(
        '2/3 Mapping structured findings to reporting template...'
      );
    }, 450);

    window.setTimeout(() => {
      setAiProcessingStage(
        '3/3 Preparing simulated AI demonstration draft...'
      );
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
        persistDraftNow(nextFields, nextOrigin, selectedTemplateId, false);
        onNotify(
          'AI draft generated',
          'Findings and impression require radiologist review.',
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
    if (aiProcessingStage) return;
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
      'Clinical phrasing normalized in local draft.',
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
    persistDraftNow(nextFields, fieldOrigin, newTemplateId, false);
    onNotify(
      'Template selected',
      `${tpl.name} applied without overwriting edits.`,
      'info'
    );
  };

  const checkConflictBeforeSubmit = useCallback(async (): Promise<string | null> => {
    if (!exam) return null;
    try {
      const latest = await fetchLatestReportSummary(exam.id);
      if (!latest) {
        setNewerVersionWarning(null);
        return null;
      }
      const msg = buildConflictMessage(latest, draftBaseVersion, draftSavedAt);
      setNewerVersionWarning(msg);
      return msg;
    } catch {
      return newerVersionWarning;
    }
  }, [exam, draftBaseVersion, draftSavedAt, newerVersionWarning]);

  const missingRequiredFields = useMemo(() => {
    const requiredKeys: Array<{ key: keyof ReportFields; label: string }> = [
      { key: 'findings', label: 'Findings' },
      { key: 'impression', label: 'Impression' },
      { key: 'comparison', label: 'Comparison' },
      { key: 'technique', label: 'Technique' },
      { key: 'clinicalIndication', label: 'Clinical Indication' },
    ];
    return requiredKeys
      .filter((s) => !richHtmlToPlainText(fields[s.key] || '').trim())
      .map((s) => s.label);
  }, [fields]);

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

  const handleRequestBottomSubmit = async () => {
    if (isSubmitting) return;
    if (missingRequiredFields.length > 0 || unreviewedAiSections.length > 0) {
      setPreviewOpen(true);
      return;
    }
    await checkConflictBeforeSubmit();
    setConfirmSubmitOpen(true);
  };

  const handleSubmitReportToDb = useCallback(async (): Promise<boolean> => {
    if (!exam || isSubmitting) return false;
    setIsSubmitting(true);

    try {
      const cleanedFields: ReportFields = {
        findings: stripAiPrefixPreservingFormatting(fields.findings),
        impression: stripAiPrefixPreservingFormatting(fields.impression),
        comparison: stripAiPrefixPreservingFormatting(
          fields.comparison || 'None Available'
        ),
        technique: stripAiPrefixPreservingFormatting(fields.technique),
        clinicalIndication: stripAiPrefixPreservingFormatting(
          fields.clinicalIndication || exam.clinicalIndication
        ),
      };

      const newVersion = await submitExaminationReport(exam.id, {
        ...cleanedFields,
        templateId: selectedTemplateId,
      });

      // Only clear local draft after DB submission succeeds
      clearExamDraft(userId, exam.id);

      const refreshed = await fetchExaminationDetail(exam.id);
      if (refreshed) {
        setExam(refreshed);
        onExamUpdated(refreshed);
        hydrateEditorFromRecord(refreshed);
      } else {
        setFields(cleanedFields);
        setFieldOrigin({
          findings: 'physician-reviewed',
          impression: 'physician-reviewed',
          comparison: 'physician-reviewed',
          technique: 'physician-reviewed',
          clinicalIndication: 'physician-reviewed',
        });
        setHasLocalDraft(false);
        setDraftSavedAt(null);
        setDraftBaseVersion(newVersion);
        setSaveState('idle');
        setNewerVersionWarning(null);
        setEditorResetKey((k) => k + 1);
      }

      onNotify(
        `Report v${newVersion} submitted`,
        `Submitted by ${userName}. Study phase updated to Done.`,
        'success'
      );

      await onExamsRefreshNeeded();
      return true;
    } catch (err) {
      // Keep local draft intact on failure
      const msg =
        err instanceof Error ? err.message : 'Unable to submit report.';
      onNotify('Report submission failed', msg, 'error');
      return false;
    } finally {
      setIsSubmitting(false);
    }
  }, [
    exam,
    isSubmitting,
    fields,
    selectedTemplateId,
    userId,
    userName,
    onExamUpdated,
    hydrateEditorFromRecord,
    onNotify,
    onExamsRefreshNeeded,
  ]);

  if (loadingExam) {
    return (
      <div className="flex h-[calc(100vh-56px)] flex-col items-center justify-center bg-[#F4F6F9] p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <Loader2
            className="w-7 h-7 animate-spin text-[#0F766E]"
            aria-hidden="true"
          />
          <p className="text-sm font-semibold text-[#17212D]">
            Loading examination workspace...
          </p>
          <p className="text-xs text-[#64748B]">
            Fetching patient demographics, study metadata, and reports.
          </p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex h-[calc(100vh-56px)] flex-col items-center justify-center bg-[#F4F6F9] p-6">
        <div className="w-full max-w-md rounded-lg border border-[#FECACA] bg-white p-6 text-center space-y-4 shadow-sm">
          <AlertCircle
            className="w-8 h-8 text-[#B91C1C] mx-auto"
            aria-hidden="true"
          />
          <div>
            <h2 className="text-base font-semibold text-[#17212D]">
              Unable to load examination
            </h2>
            <p className="mt-1 text-xs text-[#64748B]">{loadError}</p>
          </div>
          <div className="flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onBackToWorklist}
              className="rounded-lg border border-[#DCE2EA] bg-white px-4 py-2 text-xs font-medium text-[#17212D] hover:bg-[#F4F6F9]"
            >
              Back to Worklist
            </button>
            <button
              type="button"
              onClick={() => void loadWorkspaceExam()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59]"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (notFound || !exam) {
    return (
      <div className="flex h-[calc(100vh-56px)] flex-col items-center justify-center bg-[#F4F6F9] p-6">
        <div className="w-full max-w-md rounded-lg border border-[#DCE2EA] bg-white p-6 text-center space-y-4 shadow-sm">
          <AlertCircle
            className="w-8 h-8 text-[#64748B] mx-auto"
            aria-hidden="true"
          />
          <div>
            <h2 className="text-base font-semibold text-[#17212D]">
              Examination not found
            </h2>
            <p className="mt-1 text-xs text-[#64748B]">
              This examination may have been deleted, is still uploading, or
              belongs to another institution.
            </p>
          </div>
          <button
            type="button"
            onClick={onBackToWorklist}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59]"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to Worklist</span>
          </button>
        </div>
      </div>
    );
  }

  const openPanelCount =
    Number(showInfoPanel) + Number(showViewerPanel) + Number(showReportPanel);

  const infoPanelWidthClass =
    openPanelCount === 3 ? 'w-full lg:w-[270px] shrink-0' : 'flex-1 min-w-0';

  const readOnlyIndication = fields.clinicalIndication || exam.clinicalIndication;
  const readOnlyTechnique =
    fields.technique ||
    activeTemplate?.normalPresetFields.technique ||
    'Standard imaging protocol.';

  const latestSubmitted = exam.latestSubmittedReport ?? null;
  const nextVersionNumber = (latestSubmitted?.version ?? 0) + 1;

  return (
    <div className="flex h-[calc(100vh-56px)] flex-col overflow-hidden bg-[#F4F6F9]">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCE2EA] bg-white px-4 py-2 shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBackToWorklist}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE2EA] bg-white px-3 py-1.5 text-xs font-medium text-[#17212D] hover:bg-[#F4F6F9] transition-colors whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Worklist</span>
          </button>

          <StudyPhaseIndicator phase={exam.phase} />
        </div>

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

        {/* A. Left Panel — Patient & Study Information */}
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
                <dd className="font-semibold text-[#17212D] mt-0.5">
                  {exam.patientName}
                </dd>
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
                <dd className="font-mono text-[#17212D] mt-0.5 tabular-nums">
                  {exam.dob}
                </dd>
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
                <dt className="text-[#64748B]">Latest Submitter</dt>
                <dd className="text-[#17212D] mt-0.5">
                  {latestSubmitted ? latestSubmitted.submitterName : 'Not submitted yet'}
                </dd>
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

            {/* Submitted Report Versions History */}
            <div className="border-t border-[#DCE2EA] pt-3">
              <button
                type="button"
                onClick={() => setShowVersionHistory((p) => !p)}
                className="flex w-full items-center justify-between text-xs font-semibold text-[#17212D]"
              >
                <span className="inline-flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-[#64748B]" aria-hidden="true" />
                  <span>
                    Submitted Versions ({exam.submittedReports?.length ?? 0})
                  </span>
                </span>
                <ChevronRight
                  className={`w-3.5 h-3.5 text-[#64748B] transition-transform ${
                    showVersionHistory ? 'rotate-90' : ''
                  }`}
                />
              </button>
              {showVersionHistory && (
                <div className="mt-2.5 space-y-2">
                  {(exam.submittedReports ?? []).length === 0 ? (
                    <p className="text-[11px] text-[#64748B]">
                      No report versions submitted yet.
                    </p>
                  ) : (
                    (exam.submittedReports ?? []).map((rep) => (
                      <div
                        key={rep.id}
                        className={`rounded-md border p-2.5 text-[11px] ${
                          rep.version === latestSubmitted?.version
                            ? 'border-[#0F766E] bg-[#F0FDFA]'
                            : 'border-[#DCE2EA] bg-[#F8FAFC]'
                        }`}
                      >
                        <div className="flex items-center justify-between font-semibold text-[#17212D]">
                          <span>Version v{rep.version}</span>
                          <span className="text-[#15803D]">Submitted</span>
                        </div>
                        <p className="mt-0.5 text-[#17212D] font-medium">
                          {rep.submitterName}
                        </p>
                        <p className="mt-0.5 text-[#64748B] tabular-nums">
                          {formatClinicalDateTime(rep.submittedAt)}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </aside>
        )}

        {/* B. Center Panel — Study File Placeholder ("Viewer coming soon") */}
        {showViewerPanel && (
          <section
            className="flex-1 min-w-0 min-h-[380px] p-3 bg-[#E9EEF4] flex flex-col transition-all duration-200 overflow-hidden"
            aria-label="Imaging Viewer"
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

            <div className="flex-1 min-h-0 flex flex-col items-center justify-center rounded-lg border border-[#243242] bg-[#0F1722] p-6 text-center text-white">
              <div className="w-full max-w-md space-y-5">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg border border-[#243242] bg-[#17212D] text-[#5EEAD4]">
                  <MonitorPlay className="w-6 h-6" aria-hidden="true" />
                </div>

                <div className="space-y-1.5">
                  <h3 className="text-base font-semibold tracking-tight text-white">
                    Viewer coming soon
                  </h3>
                  <p className="text-xs text-[#94A3B8]">
                    Interactive NIfTI multiplanar rendering is being integrated for
                    stored institution studies.
                  </p>
                </div>

                <div className="rounded-lg border border-[#243242] bg-[#17212D]/90 p-4 text-left space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#CBD5E1]">
                    <FileArchive
                      className="w-4 h-4 text-[#5EEAD4] shrink-0"
                      aria-hidden="true"
                    />
                    <span>Stored Study Volume</span>
                  </div>
                  <div className="flex items-baseline justify-between gap-4 border-t border-[#243242] pt-2.5 text-xs">
                    <span className="text-[#94A3B8] shrink-0">Original file</span>
                    <span className="font-mono text-white truncate">
                      {exam.studyFile?.originalName || 'study.nii.gz'}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-4 text-xs">
                    <span className="text-[#94A3B8] shrink-0">Compressed size</span>
                    <span className="font-mono text-[#5EEAD4] tabular-nums">
                      {exam.studyFile
                        ? formatFileSize(exam.studyFile.sizeBytes)
                        : '—'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* C. Right Panel — Structured Reporting Workspace */}
        {showReportPanel && (
          <section
            className="flex-1 min-w-0 flex flex-col border-t lg:border-t-0 lg:border-l border-[#DCE2EA] bg-white min-h-0 transition-all duration-200 overflow-hidden"
            aria-label="Structured Report Editor"
          >
            {/* Upper Toolbar */}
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
                  aria-label="Select report template"
                  className="max-w-[210px] truncate rounded border border-transparent hover:border-[#DCE2EA] focus:border-[#0F766E] bg-transparent px-1.5 py-0.5 text-xs font-medium text-[#0F766E] focus:bg-white focus:outline-none"
                >
                  {templates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {saveState === 'saving' ? (
                  <span className="text-[11px] text-[#64748B] whitespace-nowrap">
                    Saving draft...
                  </span>
                ) : saveState === 'unsaved' ? (
                  <span className="text-[11px] text-[#B45309] whitespace-nowrap">
                    Unsaved edits
                  </span>
                ) : hasLocalDraft ? (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#0F766E] whitespace-nowrap">
                    <span>Draft saved on this device</span>
                  </span>
                ) : null}

                {hasLocalDraft && (
                  <button
                    type="button"
                    onClick={handleDiscardDraft}
                    disabled={isSubmitting}
                    className="inline-flex items-center gap-1 rounded border border-[#FECACA] bg-[#FEF2F2] px-2 py-1 text-[11px] font-medium text-[#B91C1C] hover:bg-[#FEE2E2] disabled:opacity-50 whitespace-nowrap"
                    title="Discard local draft from this device"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Discard draft</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    persistDraftNow(fields, fieldOrigin, selectedTemplateId, true)
                  }
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-1 rounded border border-[#DCE2EA] bg-white px-2.5 py-1 text-[11px] font-medium text-[#17212D] hover:bg-[#F4F6F9] disabled:opacity-50 whitespace-nowrap"
                  title="Save draft on this device"
                >
                  <Save className="w-3 h-3 text-[#64748B]" aria-hidden="true" />
                  <span>Save</span>
                </button>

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

            {/* Latest Submitted Version Banner (Editing remains enabled to submit new versions) */}
            {latestSubmitted && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#BBF7D0] bg-[#F0FDF4] px-4 py-2 text-xs text-[#15803D] shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="font-medium truncate">
                    Submitted v{latestSubmitted.version} by{' '}
                    {latestSubmitted.submitterName} ·{' '}
                    {formatClinicalDateTime(latestSubmitted.submittedAt)}
                    {hasLocalDraft
                      ? ` · Editing draft for v${nextVersionNumber}`
                      : ' · Edit anytime to start a new version'}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    try {
                      const pdfFields: ReportFields = {
                        findings: latestSubmitted.content.findings,
                        impression: latestSubmitted.content.impression,
                        comparison:
                          latestSubmitted.content.comparison || 'None Available',
                        technique: latestSubmitted.content.technique,
                        clinicalIndication:
                          latestSubmitted.content.clinicalIndication ||
                          exam.clinicalIndication,
                      };
                      const file = downloadReportPdf(
                        exam,
                        settings,
                        activeTemplate,
                        pdfFields
                      );
                      onNotify('PDF downloaded', file, 'success');
                    } catch {
                      onNotify('PDF download failed', 'Please retry.', 'error');
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded border border-[#15803D] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#15803D] hover:bg-[#DCFCE7] whitespace-nowrap shrink-0"
                >
                  <Download className="w-3 h-3" aria-hidden="true" />
                  <span>PDF (v{latestSubmitted.version})</span>
                </button>
              </div>
            )}

            {/* Newer Report Conflict Warning Banner */}
            {newerVersionWarning && (
              <div className="flex items-center gap-2 border-b border-[#FDE68A] bg-[#FFFBEB] px-4 py-2 text-xs text-[#B45309] shrink-0">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{newerVersionWarning}</span>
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

            {/* Scrollable Structured Report Fields */}
            <div className="flex-1 overflow-y-auto clinical-scroll p-4 space-y-4">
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
                onChange={(html) => updateField('findings', html)}
                onMarkReviewed={() => markSectionReviewed('findings')}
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
                onChange={(html) => updateField('impression', html)}
                onMarkReviewed={() => markSectionReviewed('impression')}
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
                  onChange={(e) => updateField('comparison', e.target.value)}
                  placeholder="Prior relevant imaging studies and dates, or None Available."
                  rows={2}
                  className="w-full rounded-lg border border-[#DCE2EA] bg-white px-3 py-2 text-[13.5px] leading-relaxed text-[#17212D] transition-colors focus:border-[#0F766E] focus:outline-none"
                />
              </div>
            </div>

            {/* Bottom Action Bar */}
            <div className="border-t border-[#DCE2EA] bg-white px-4 py-3 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={requestAiGenerate}
                    disabled={Boolean(aiProcessingStage) || isSubmitting}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Generate</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleStandardizeTerminology}
                    disabled={Boolean(aiProcessingStage) || isSubmitting}
                    className="rounded-lg border border-[#DCE2EA] bg-white px-3.5 py-2 text-xs font-medium text-[#17212D] hover:bg-[#F4F6F9] disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    Standardize
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => void handleRequestBottomSubmit()}
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59] disabled:opacity-50 transition-colors whitespace-nowrap"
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
              onNotify(
                'Kept current draft',
                'No existing edits were overwritten.',
                'info'
              );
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

      {/* Submit Report Confirmation Dialog (from bottom action bar) */}
      <ConfirmDialog
        open={confirmSubmitOpen}
        title={
          newerVersionWarning
            ? 'Newer report version exists — submit anyway?'
            : latestSubmitted
            ? `Submit report version v${nextVersionNumber}?`
            : 'Submit clinical report?'
        }
        description={
          newerVersionWarning
            ? `${newerVersionWarning} Submitting now will save your edits as version v${nextVersionNumber} and clear your local device draft.`
            : 'Once submitted, this report will be saved to the database, the study phase will be set to Done, and your local draft will be cleared.'
        }
        tone={newerVersionWarning ? 'warning' : 'success'}
        details={[
          { label: 'Patient', value: `${exam.patientName} (${exam.patientId})` },
          { label: 'Examination', value: exam.examinationType },
          { label: 'New Version', value: `v${nextVersionNumber}` },
          { label: 'Submitting Radiologist', value: userName },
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
            onClick: async () => {
              const ok = await handleSubmitReportToDb();
              if (ok) {
                setConfirmSubmitOpen(false);
              }
            },
          },
        ]}
        onClose={() => {
          if (!isSubmitting) setConfirmSubmitOpen(false);
        }}
      />

      {/* Report Preview & Submit Modal */}
      <ReportPreviewModal
        open={previewOpen}
        exam={exam}
        settings={settings}
        template={activeTemplate}
        draftFields={fields}
        fieldOrigin={fieldOrigin}
        isSubmitting={isSubmitting}
        newerVersionWarning={newerVersionWarning}
        onClose={() => setPreviewOpen(false)}
        onMarkAllReviewed={markAllReviewed}
        onCheckConflictBeforeSubmit={checkConflictBeforeSubmit}
        onSubmitReport={handleSubmitReportToDb}
        onNotify={onNotify}
      />
    </div>
  );
};
