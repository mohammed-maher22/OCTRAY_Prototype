import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  GripVertical,
  Loader2,
  Maximize2,
  Minimize2,
  RefreshCw,
} from 'lucide-react';
import {
  Group,
  Panel,
  Separator,
  useDefaultLayout,
  useGroupRef,
} from 'react-resizable-panels';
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
import {
  clearExamDraft,
  loadExamDraft,
  saveExamDraft,
} from '../../utils/storage';
import {
  downloadReportPdf,
  formatClinicalDateTime,
} from '../../services/pdfGenerator';
import {
  richHtmlToPlainText,
  stripAiPrefixPreservingFormatting,
} from '../../utils/richText';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { ReportPreviewModal } from './ReportPreviewModal';
import { ImagingViewer } from '../viewer/ImagingViewer';
import { WorkspaceTopBar } from '../workspace/WorkspaceTopBar';
import { StudyInfoDrawer } from '../workspace/StudyInfoDrawer';
import { ReportPane } from '../workspace/ReportPane';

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

const WORKSPACE_SPLIT_STORAGE_ID = 'octray-workspace-split';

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

  // Layout state (drawer, pane maximize, responsive <1024px tabs)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [maximizedPane, setMaximizedPane] = useState<'viewer' | 'report' | null>(
    null
  );
  const [mobileTab, setMobileTab] = useState<'images' | 'report'>('images');
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 1024px)').matches
      : true
  );

  const groupRef = useGroupRef();
  const preMaximizeLayoutRef = useRef<Record<string, number> | null>(null);
  const { defaultLayout, onLayoutChanged } = useDefaultLayout({
    id: WORKSPACE_SPLIT_STORAGE_ID,
    storage: window.localStorage,
    onlySaveAfterUserInteractions: true,
  });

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

  // Preview & Submit state
  const [previewOpen, setPreviewOpen] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const templatesRef = useRef(templates);
  templatesRef.current = templates;
  const defaultTemplateIdRef = useRef(settings.defaultTemplateId);
  defaultTemplateIdRef.current = settings.defaultTemplateId;
  const parentCallbacksRef = useRef({ onExamUpdated, onExamsRefreshNeeded });
  parentCallbacksRef.current = { onExamUpdated, onExamsRefreshNeeded };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const updateMatch = () => setIsDesktop(mq.matches);
    updateMatch();
    mq.addEventListener('change', updateMatch);
    return () => mq.removeEventListener('change', updateMatch);
  }, []);

  useEffect(() => {
    if (!isDesktop) return;
    if (maximizedPane === 'viewer') {
      groupRef.current?.setLayout({ viewer: 100, report: 0 });
    } else if (maximizedPane === 'report') {
      groupRef.current?.setLayout({ viewer: 0, report: 100 });
    } else if (preMaximizeLayoutRef.current) {
      groupRef.current?.setLayout(preMaximizeLayoutRef.current);
      preMaximizeLayoutRef.current = null;
    }
  }, [maximizedPane, isDesktop, groupRef]);

  const handleToggleMaximize = useCallback(
    (pane: 'viewer' | 'report') => {
      if (maximizedPane === pane) {
        setMaximizedPane(null);
      } else {
        if (!maximizedPane) {
          preMaximizeLayoutRef.current = groupRef.current?.getLayout() ?? {
            viewer: 55,
            report: 45,
          };
        }
        setMaximizedPane(pane);
      }
    },
    [maximizedPane, groupRef]
  );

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
            void parentCallbacksRef.current.onExamsRefreshNeeded();
          }
        } catch {
          // Keep workspace open even if phase transition update is blocked
        }
      }

      setExam(resolved);
      parentCallbacksRef.current.onExamUpdated(resolved);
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
  }, [examId, hydrateEditorFromRecord]);

  useEffect(() => {
    setDrawerOpen(false);
    setMaximizedPane(null);
    preMaximizeLayoutRef.current = null;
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

  const handleDownloadLatestPdf = useCallback(() => {
    if (!exam || !exam.latestSubmittedReport) return;
    try {
      const latest = exam.latestSubmittedReport;
      const pdfFields: ReportFields = {
        findings: latest.content.findings,
        impression: latest.content.impression,
        comparison: latest.content.comparison || 'None Available',
        technique: latest.content.technique,
        clinicalIndication:
          latest.content.clinicalIndication || exam.clinicalIndication,
      };
      const file = downloadReportPdf(exam, settings, activeTemplate, pdfFields);
      onNotify('PDF downloaded', file, 'success');
    } catch {
      onNotify('PDF download failed', 'Please retry.', 'error');
    }
  }, [exam, settings, activeTemplate, onNotify]);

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

  const readOnlyIndication = fields.clinicalIndication || exam.clinicalIndication;
  const readOnlyTechnique =
    fields.technique ||
    activeTemplate?.normalPresetFields.technique ||
    'Standard imaging protocol.';

  const latestSubmitted = exam.latestSubmittedReport ?? null;
  const nextVersionNumber = (latestSubmitted?.version ?? 0) + 1;

  const viewerNode = (
    <div className="flex h-full min-h-0 flex-col bg-slate-950">
      {isDesktop && (
        <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-[#17212D] px-3 py-1.5 shrink-0">
          <span className="truncate font-mono text-[11px] text-[#94A3B8]">
            {exam.studyFile?.originalName || 'study.nii.gz'}
          </span>
          <button
            type="button"
            onClick={() => handleToggleMaximize('viewer')}
            aria-label={
              maximizedPane === 'viewer'
                ? 'Restore imaging viewer pane'
                : 'Maximize imaging viewer pane'
            }
            title={
              maximizedPane === 'viewer'
                ? 'Restore split view'
                : 'Maximize viewer'
            }
            className="rounded-md p-1 text-[#94A3B8] hover:bg-[#243242] hover:text-white transition-colors shrink-0"
          >
            {maximizedPane === 'viewer' ? (
              <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      )}
      <div className="flex-1 min-h-0">
        <ImagingViewer storagePath={exam.studyFile?.storagePath} />
      </div>
    </div>
  );

  const reportNode = (
    <ReportPane
      exam={exam}
      templates={templates}
      smartPresets={smartPresets}
      settings={settings}
      selectedTemplateId={selectedTemplateId}
      fields={fields}
      fieldOrigin={fieldOrigin}
      editorResetKey={editorResetKey}
      hasLocalDraft={hasLocalDraft}
      saveState={saveState}
      newerVersionWarning={newerVersionWarning}
      isSubmitting={isSubmitting}
      isMaximized={isDesktop && maximizedPane === 'report'}
      showMaximizeButton={isDesktop}
      onToggleMaximize={() => handleToggleMaximize('report')}
      onSelectTemplateId={handleSelectTemplateId}
      onUpdateField={(key, value) => updateField(key, value)}
      onMarkSectionReviewed={markSectionReviewed}
      onSaveNewPreset={onSaveNewPreset}
      onDiscardDraft={handleDiscardDraft}
      onOpenPreview={() => setPreviewOpen(true)}
      onDownloadPdf={handleDownloadLatestPdf}
      onRequestSubmit={() => void handleRequestBottomSubmit()}
    />
  );

  return (
    <div className="flex h-[calc(100vh-56px)] flex-col overflow-hidden bg-[#F4F6F9]">
      {/* Compact Top Bar */}
      <WorkspaceTopBar
        exam={exam}
        drawerOpen={drawerOpen}
        onBackToWorklist={onBackToWorklist}
        onOpenDrawer={() => setDrawerOpen(true)}
      />

      {/* Main Split View (Desktop >= 1024px) or Tabbed View (< 1024px) */}
      {isDesktop ? (
        <Group
          orientation="horizontal"
          id={WORKSPACE_SPLIT_STORAGE_ID}
          defaultLayout={defaultLayout ?? { viewer: 55, report: 45 }}
          onLayoutChanged={onLayoutChanged}
          groupRef={groupRef}
          className="flex-1 min-h-0"
        >
          <Panel
            id="viewer"
            defaultSize="55%"
            minSize={maximizedPane ? '0%' : '28%'}
          >
            <div
              className={
                maximizedPane === 'report'
                  ? 'hidden'
                  : 'h-full min-h-0 flex flex-col overflow-hidden'
              }
            >
              {viewerNode}
            </div>
          </Panel>

          <Separator
            aria-label="Resize imaging viewer and report panes"
            className={
              maximizedPane
                ? 'hidden'
                : 'group relative flex w-1.5 shrink-0 cursor-col-resize items-center justify-center bg-[#DCE2EA] transition-colors hover:bg-[#0F766E] data-[separator=active]:bg-[#0F766E] focus:outline-none focus-visible:bg-[#0F766E]'
            }
          >
            <GripVertical
              className="h-4 w-3 text-[#64748B] transition-colors group-hover:text-white group-data-[separator=active]:text-white"
              aria-hidden="true"
            />
          </Separator>

          <Panel
            id="report"
            defaultSize="45%"
            minSize={maximizedPane ? '0%' : '30%'}
          >
            <div
              className={
                maximizedPane === 'viewer'
                  ? 'hidden'
                  : 'h-full min-h-0 flex flex-col overflow-hidden'
              }
            >
              {reportNode}
            </div>
          </Panel>
        </Group>
      ) : (
        <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
          <div
            className="flex items-center border-b border-[#DCE2EA] bg-white px-4 shrink-0"
            role="tablist"
            aria-label="Workspace view tabs"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'images'}
              onClick={() => setMobileTab('images')}
              className={`border-b-2 px-4 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                mobileTab === 'images'
                  ? 'border-[#0F766E] text-[#0F766E]'
                  : 'border-transparent text-[#64748B] hover:text-[#17212D]'
              }`}
            >
              Images
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileTab === 'report'}
              onClick={() => setMobileTab('report')}
              className={`border-b-2 px-4 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                mobileTab === 'report'
                  ? 'border-[#0F766E] text-[#0F766E]'
                  : 'border-transparent text-[#64748B] hover:text-[#17212D]'
              }`}
            >
              Report
            </button>
          </div>

          <div
            role="tabpanel"
            aria-hidden={mobileTab !== 'images'}
            className={
              mobileTab === 'images'
                ? 'flex-1 min-h-0 flex flex-col overflow-hidden'
                : 'hidden'
            }
          >
            {viewerNode}
          </div>

          <div
            role="tabpanel"
            aria-hidden={mobileTab !== 'report'}
            className={
              mobileTab === 'report'
                ? 'flex-1 min-h-0 flex flex-col overflow-hidden'
                : 'hidden'
            }
          >
            {reportNode}
          </div>
        </div>
      )}

      {/* Patient & Study Details Slide-Over Drawer */}
      <StudyInfoDrawer
        open={drawerOpen}
        exam={exam}
        techniqueText={readOnlyTechnique}
        clinicalIndicationText={readOnlyIndication}
        onClose={() => setDrawerOpen(false)}
      />

      {/* Submit Report Confirmation Dialog */}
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
