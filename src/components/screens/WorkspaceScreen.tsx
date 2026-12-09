import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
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
  docToSections,
  unresolvedPlaceholders,
  type ReportContent,
} from '../../lib/reportDoc';
import {
  fetchTemplates,
  templateDoc,
  type ReportTemplate,
} from '../../services/templates';
import { ExaminationRecord } from '../../types/octray';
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
  templatesRevision?: number;
  onBackToWorklist: () => void;
  onExamUpdated: (updated: ExaminationRecord) => void;
  onExamsRefreshNeeded: () => Promise<void>;
  onNotify: (
    title: string,
    description?: string,
    tone?: 'success' | 'info' | 'warning' | 'error'
  ) => void;
}

const WORKSPACE_SPLIT_STORAGE_ID = 'octray-workspace-split';

const EMPTY_DOC: JSONContent = {
  type: 'doc',
  content: [{ type: 'paragraph' }],
};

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
  templatesRevision = 0,
  onBackToWorklist,
  onExamUpdated,
  onExamsRefreshNeeded,
  onNotify,
}) => {
  // Loaded DB examination & templates state
  const [exam, setExam] = useState<ExaminationRecord | null>(null);
  const [loadingExam, setLoadingExam] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState<boolean>(false);

  const [templates, setTemplates] = useState<ReportTemplate[]>([]);
  const [templatesLoading, setTemplatesLoading] = useState<boolean>(true);
  const [templatesError, setTemplatesError] = useState<string | null>(null);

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
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [editorInitialDoc, setEditorInitialDoc] = useState<JSONContent>(EMPTY_DOC);
  const [doc, setDoc] = useState<JSONContent>(EMPTY_DOC);
  const [editorResetCount, setEditorResetCount] = useState<number>(0);
  const [hasEditedDoc, setHasEditedDoc] = useState<boolean>(false);
  const [hasLocalDraft, setHasLocalDraft] = useState<boolean>(false);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [draftBaseVersion, setDraftBaseVersion] = useState<number>(0);
  const [saveState, setSaveState] = useState<'idle' | 'unsaved' | 'saving' | 'saved'>(
    'idle'
  );
  const [newerVersionWarning, setNewerVersionWarning] = useState<string | null>(
    null
  );
  const [unresolvedSubmitErrors, setUnresolvedSubmitErrors] = useState<string[]>(
    []
  );

  // Modals & confirmations
  const [pendingTemplateSwitchId, setPendingTemplateSwitchId] = useState<
    string | null
  >(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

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

  const hydrateEditorFromRecord = useCallback(
    (record: ExaminationRecord, templateList: ReportTemplate[]) => {
      const defaultTpl = templateList[0] ?? null;
      const existingDraft = loadExamDraft(userId, record.id);

      let initialDoc: JSONContent = EMPTY_DOC;
      let nextTemplateId = defaultTpl?.id ?? '';

      if (existingDraft) {
        initialDoc = existingDraft.content.doc;
        nextTemplateId = existingDraft.content.templateId || '';
        setHasLocalDraft(true);
        setHasEditedDoc(true);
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
        initialDoc = rep.content.doc;
        nextTemplateId = rep.content.templateId || '';
        setHasLocalDraft(false);
        setHasEditedDoc(false);
        setDraftSavedAt(null);
        setDraftBaseVersion(rep.version);
        setSaveState('idle');
        setNewerVersionWarning(null);
      } else {
        initialDoc = defaultTpl ? templateDoc(defaultTpl) : EMPTY_DOC;
        nextTemplateId = defaultTpl?.id ?? '';
        setHasLocalDraft(false);
        setHasEditedDoc(false);
        setDraftSavedAt(null);
        setDraftBaseVersion(0);
        setSaveState('idle');
        setNewerVersionWarning(null);
      }

      setSelectedTemplateId(nextTemplateId);
      setEditorInitialDoc(initialDoc);
      setDoc(initialDoc);
      setUnresolvedSubmitErrors([]);
      setEditorResetCount((k) => k + 1);
    },
    [userId]
  );

  const loadWorkspaceExam = useCallback(async () => {
    setLoadingExam(true);
    setLoadError(null);
    setNotFound(false);
    setTemplatesLoading(true);
    setTemplatesError(null);

    try {
      const [detail, tplResult] = await Promise.all([
        fetchExaminationDetail(examId),
        fetchTemplates()
          .then((list) => ({ list, error: null as string | null }))
          .catch((err: unknown) => ({
            list: [] as ReportTemplate[],
            error:
              err instanceof Error
                ? err.message
                : 'Unable to load report templates.',
          })),
      ]);

      setTemplates(tplResult.list);
      setTemplatesError(tplResult.error);
      setTemplatesLoading(false);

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
      hydrateEditorFromRecord(resolved, tplResult.list);
    } catch (err) {
      setTemplatesLoading(false);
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
    setPendingTemplateSwitchId(null);
    void loadWorkspaceExam();
  }, [examId, loadWorkspaceExam]);

  // Reload template list when templates are updated/deleted on TemplatesScreen
  useEffect(() => {
    if (templatesRevision === 0) return;
    let cancelled = false;
    setTemplatesLoading(true);
    setTemplatesError(null);
    void fetchTemplates()
      .then((list) => {
        if (!cancelled) {
          setTemplates(list);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setTemplatesError(
            err instanceof Error
              ? err.message
              : 'Unable to load report templates.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setTemplatesLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [templatesRevision]);

  const persistDraftNow = useCallback(
    (
      nextDoc: JSONContent,
      nextTemplateId: string,
      explicitToast = false
    ) => {
      if (!exam) return;
      const nowIso = new Date().toISOString();
      const baseVer =
        hasLocalDraft && draftBaseVersion > 0
          ? draftBaseVersion
          : exam.latestSubmittedReport?.version ?? 0;

      const content: ReportContent = {
        format: 'tiptap-v1',
        templateId: nextTemplateId,
        doc: nextDoc,
      };

      const ok = saveExamDraft(userId, exam.id, {
        content,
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
      persistDraftNow(doc, selectedTemplateId, false);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [exam, doc, selectedTemplateId, saveState, persistDraftNow]);

  const handleDocChange = useCallback(
    (nextDoc: JSONContent) => {
      setDoc(nextDoc);
      setHasEditedDoc(true);
      setSaveState('unsaved');
      if (unresolvedSubmitErrors.length > 0) {
        setUnresolvedSubmitErrors(
          Array.from(new Set(unresolvedPlaceholders(nextDoc)))
        );
      }
    },
    [unresolvedSubmitErrors.length]
  );

  const handleDiscardDraft = () => {
    if (!exam) return;
    clearExamDraft(userId, exam.id);
    hydrateEditorFromRecord(exam, templates);
    onNotify(
      'Draft discarded',
      exam.latestSubmittedReport
        ? `Restored submitted report v${exam.latestSubmittedReport.version}.`
        : 'Restored default structured template.',
      'info'
    );
  };

  const applyTemplateSwitch = useCallback(
    (newTemplateId: string) => {
      const tpl = templates.find((t) => t.id === newTemplateId);
      if (!tpl) return;
      const nextDoc = templateDoc(tpl);
      if (exam && hasLocalDraft) {
        clearExamDraft(userId, exam.id);
      }
      setSelectedTemplateId(tpl.id);
      setEditorInitialDoc(nextDoc);
      setDoc(nextDoc);
      setHasLocalDraft(false);
      setHasEditedDoc(false);
      setDraftSavedAt(null);
      setSaveState('idle');
      setUnresolvedSubmitErrors([]);
      setEditorResetCount((k) => k + 1);
      onNotify('Template loaded', `${tpl.name}`, 'info');
    },
    [templates, exam, hasLocalDraft, userId, onNotify]
  );

  const handleSelectTemplateId = (newTemplateId: string) => {
    if (newTemplateId === selectedTemplateId) return;
    if (hasEditedDoc || hasLocalDraft) {
      setPendingTemplateSwitchId(newTemplateId);
      return;
    }
    applyTemplateSwitch(newTemplateId);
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

  const handleRequestBottomSubmit = async () => {
    if (isSubmitting) return;

    const unresolved = Array.from(new Set(unresolvedPlaceholders(doc)));
    if (unresolved.length > 0) {
      setUnresolvedSubmitErrors(unresolved);
      onNotify(
        'Resolve template placeholders before submitting',
        unresolved.join(', '),
        'warning'
      );
      return;
    }

    const hasContent = docToSections(doc).some((s) => s.text.trim().length > 0);
    if (!hasContent) {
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
      const file = downloadReportPdf(
        exam,
        latest.submitterName,
        latest.content.doc
      );
      onNotify('PDF downloaded', file, 'success');
    } catch {
      onNotify('PDF download failed', 'Please retry.', 'error');
    }
  }, [exam, onNotify]);

  const handleSubmitReportToDb = useCallback(async (): Promise<boolean> => {
    if (!exam || isSubmitting) return false;

    const unresolved = Array.from(new Set(unresolvedPlaceholders(doc)));
    if (unresolved.length > 0) {
      setUnresolvedSubmitErrors(unresolved);
      onNotify(
        'Resolve template placeholders before submitting',
        unresolved.join(', '),
        'warning'
      );
      return false;
    }

    const hasContent = docToSections(doc).some((s) => s.text.trim().length > 0);
    if (!hasContent) {
      onNotify(
        'Report is empty',
        'Add clinical report text before submitting.',
        'warning'
      );
      return false;
    }

    setIsSubmitting(true);

    try {
      const payload: ReportContent = {
        format: 'tiptap-v1',
        templateId: selectedTemplateId,
        doc,
      };

      const newVersion = await submitExaminationReport(exam.id, payload);

      // Only clear local draft after DB submission succeeds
      clearExamDraft(userId, exam.id);

      const refreshed = await fetchExaminationDetail(exam.id);
      if (refreshed) {
        setExam(refreshed);
        parentCallbacksRef.current.onExamUpdated(refreshed);
        hydrateEditorFromRecord(refreshed, templates);
      } else {
        setEditorInitialDoc(doc);
        setHasLocalDraft(false);
        setHasEditedDoc(false);
        setDraftSavedAt(null);
        setDraftBaseVersion(newVersion);
        setSaveState('idle');
        setNewerVersionWarning(null);
        setUnresolvedSubmitErrors([]);
        setEditorResetCount((k) => k + 1);
      }

      onNotify(
        `Report v${newVersion} submitted`,
        `Submitted by ${userName}. Study phase updated to Done.`,
        'success'
      );

      await parentCallbacksRef.current.onExamsRefreshNeeded();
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
    doc,
    selectedTemplateId,
    userId,
    userName,
    templates,
    hydrateEditorFromRecord,
    onNotify,
  ]);

  const sections = useMemo(() => docToSections(doc), [doc]);

  const drawerTechniqueText = useMemo(() => {
    const match = sections.find((s) =>
      s.title.toLowerCase().includes('technique')
    );
    return match?.text.trim() || 'Standard imaging protocol.';
  }, [sections]);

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

  const latestSubmitted = exam.latestSubmittedReport ?? null;
  const nextVersionNumber = (latestSubmitted?.version ?? 0) + 1;
  const radiologistName =
    latestSubmitted && !hasLocalDraft && !hasEditedDoc
      ? latestSubmitted.submitterName
      : userName;
  const pendingTemplate = pendingTemplateSwitchId
    ? templates.find((t) => t.id === pendingTemplateSwitchId) ?? null
    : null;
  const editorKey = `${exam.id}-${editorResetCount}`;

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
      radiologistName={radiologistName}
      templates={templates}
      templatesLoading={templatesLoading}
      templatesError={templatesError}
      selectedTemplateId={selectedTemplateId}
      editorInitialDoc={editorInitialDoc}
      editorKey={editorKey}
      hasLocalDraft={hasLocalDraft}
      saveState={saveState}
      newerVersionWarning={newerVersionWarning}
      unresolvedBlockList={unresolvedSubmitErrors}
      isSubmitting={isSubmitting}
      isMaximized={isDesktop && maximizedPane === 'report'}
      showMaximizeButton={isDesktop}
      onToggleMaximize={() => handleToggleMaximize('report')}
      onSelectTemplateId={handleSelectTemplateId}
      onDocChange={handleDocChange}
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
        techniqueText={drawerTechniqueText}
        clinicalIndicationText={exam.clinicalIndication}
        onClose={() => setDrawerOpen(false)}
      />

      {/* Template Switch Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(pendingTemplateSwitchId)}
        title="Replace current report with selected template?"
        description="Your document has unsaved or local edits. Switching templates will replace the current report text with the new template."
        tone="warning"
        details={
          pendingTemplate
            ? [
                { label: 'New Template', value: pendingTemplate.name },
                ...(pendingTemplate.description
                  ? [{ label: 'Description', value: pendingTemplate.description }]
                  : []),
              ]
            : undefined
        }
        actions={[
          {
            label: 'Cancel',
            variant: 'secondary',
            onClick: () => setPendingTemplateSwitchId(null),
          },
          {
            label: 'Switch template',
            variant: 'danger',
            onClick: () => {
              if (pendingTemplateSwitchId) {
                applyTemplateSwitch(pendingTemplateSwitchId);
              }
              setPendingTemplateSwitchId(null);
            },
          },
        ]}
        onClose={() => setPendingTemplateSwitchId(null)}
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
        doc={doc}
        radiologistName={radiologistName}
        isSubmitting={isSubmitting}
        newerVersionWarning={newerVersionWarning}
        onClose={() => setPreviewOpen(false)}
        onCheckConflictBeforeSubmit={checkConflictBeforeSubmit}
        onSubmitReport={handleSubmitReportToDb}
        onNotify={onNotify}
      />
    </div>
  );
};
