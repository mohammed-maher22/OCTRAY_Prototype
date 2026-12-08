import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AppNotification,
  ExaminationRecord,
  OctraySettings,
  PrimaryScreen,
  ReportTemplate,
  SmartPreset,
  ToastMessage,
} from './types/octray';
import {
  clearOctrayStorage,
  getDefaultOctrayState,
  loadOctrayState,
  saveOctrayState,
} from './utils/storage';
import { deleteUploadedVolume } from './services/imagingUploadParser';
import { Sidebar } from './components/layout/Sidebar';
import { TopHeader } from './components/layout/TopHeader';
import { ToastContainer } from './components/common/ToastContainer';
import { ConfirmDialog } from './components/common/ConfirmDialog';
import { WorklistScreen } from './components/screens/WorklistScreen';
import { WorkspaceScreen } from './components/screens/WorkspaceScreen';
import { ReportsScreen } from './components/screens/ReportsScreen';
import { TemplatesScreen } from './components/screens/TemplatesScreen';
import { AnalyticsScreen } from './components/screens/AnalyticsScreen';
import { SettingsScreen } from './components/screens/SettingsScreen';

export default function App() {
  const [initialState] = useState(() => loadOctrayState());

  const [examinations, setExaminations] = useState<ExaminationRecord[]>(
    initialState.examinations
  );
  const [templates, setTemplates] = useState<ReportTemplate[]>(
    initialState.templates
  );
  const [smartPresets, setSmartPresets] = useState<SmartPreset[]>(
    initialState.smartPresets
  );
  const [settings, setSettings] = useState<OctraySettings>(initialState.settings);
  const [notifications, setNotifications] = useState<AppNotification[]>(
    initialState.notifications
  );

  const [activeScreen, setActiveScreen] = useState<PrimaryScreen>('worklist');
  const [activeExamId, setActiveExamId] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState<boolean>(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Persist demo state to localStorage whenever core data updates
  useEffect(() => {
    saveOctrayState({
      examinations,
      templates,
      smartPresets,
      settings,
      notifications,
    });
  }, [examinations, templates, smartPresets, settings, notifications]);

  const activeExam = useMemo(
    () => examinations.find((e) => e.id === activeExamId) ?? null,
    [examinations, activeExamId]
  );

  const requestedCount = useMemo(
    () => examinations.filter((e) => e.phase === 'Requested').length,
    [examinations]
  );

  const notify = useCallback(
    (
      title: string,
      description?: string,
      tone: ToastMessage['tone'] = 'info'
    ) => {
      if (!settings.notificationsEnabled && tone !== 'error') return;
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, description, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    [settings.notificationsEnabled]
  );

  const handleDismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Opening an examination transitions Requested -> In Progress and records first startedAt timestamp
  const handleOpenExam = useCallback((examId: string) => {
    const nowIso = new Date().toISOString();
    setExaminations((prev) =>
      prev.map((exam) => {
        if (exam.id !== examId) return exam;
        if (exam.phase === 'Requested') {
          const startedAt = exam.startedAt || nowIso;
          return {
            ...exam,
            phase: 'In Progress',
            startedAt,
            lastSavedAt: nowIso,
            versions: exam.versions.map((v) =>
              v.versionNumber === exam.activeVersionNumber
                ? { ...v, phase: 'In Progress' }
                : v
            ),
          };
        }
        return exam;
      })
    );
    setActiveExamId(examId);
    setActiveScreen('workspace');
    setNotifications((prev) =>
      prev.map((n) => (n.examId === examId ? { ...n, read: true } : n))
    );
  }, []);

  const handleNavigate = useCallback(
    (screen: PrimaryScreen) => {
      if (screen === 'workspace' && !activeExamId && examinations[0]) {
        handleOpenExam(examinations[0].id);
        return;
      }
      setActiveScreen(screen);
    },
    [activeExamId, examinations, handleOpenExam]
  );

  const handleUpdateExam = useCallback((updated: ExaminationRecord) => {
    setExaminations((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item))
    );
  }, []);

  const handleCreateDemoExam = useCallback(
    (newExam: ExaminationRecord) => {
      setExaminations((prev) => [newExam, ...prev]);
      setNotifications((prev) => [
        {
          id: `notif-${Date.now()}`,
          title: 'New demo study requested',
          detail: `${newExam.examinationType} · ${newExam.patientName} (${newExam.patientId})`,
          timestamp: newExam.examDateTime,
          read: false,
          examId: newExam.id,
        },
        ...prev,
      ]);
      notify(
        'Demo examination added',
        `${newExam.patientName} (${newExam.patientId}) added to worklist.`,
        'success'
      );
    },
    [notify]
  );

  const handleDeleteDemoExam = useCallback(
    (examId: string) => {
      const target = examinations.find((e) => e.id === examId);
      target?.series.forEach((s) => deleteUploadedVolume(s.uploadedVolumeId));
      setExaminations((prev) => prev.filter((e) => e.id !== examId));
      if (activeExamId === examId) {
        setActiveExamId(null);
        if (activeScreen === 'workspace') {
          setActiveScreen('worklist');
        }
      }
      notify('Demo examination deleted', undefined, 'info');
    },
    [examinations, activeExamId, activeScreen, notify]
  );

  const handleSaveTemplate = useCallback((template: ReportTemplate) => {
    setTemplates((prev) => {
      const exists = prev.some((t) => t.id === template.id);
      if (exists) {
        return prev.map((t) => (t.id === template.id ? template : t));
      }
      return [...prev, template];
    });
  }, []);

  const handleDeleteTemplate = useCallback(
    (templateId: string) => {
      setTemplates((prev) => {
        const target = prev.find((t) => t.id === templateId);
        if (!target) return prev;
        if (
          prev.length <= 1 ||
          (target.isDefault && prev.filter((t) => t.isDefault).length <= 1)
        ) {
          return prev;
        }
        const remaining = prev.filter((t) => t.id !== templateId);
        const fallbackId = remaining[0]?.id ?? 'tpl-standard-structured';
        setExaminations((prevExams) =>
          prevExams.map((ex) =>
            ex.templateId === templateId ? { ...ex, templateId: fallbackId } : ex
          )
        );
        if (settings.defaultTemplateId === templateId) {
          setSettings((s) => ({ ...s, defaultTemplateId: fallbackId }));
        }
        return remaining;
      });
    },
    [settings.defaultTemplateId]
  );

  const handleSaveNewPreset = useCallback(
    (presetInput: Omit<SmartPreset, 'id' | 'createdAt'>) => {
      const created: SmartPreset = {
        ...presetInput,
        id: `preset-${Date.now()}`,
        createdAt: new Date().toISOString(),
      };
      setSmartPresets((prev) => [created, ...prev]);
      notify(
        'Preset saved',
        `"${created.name}" added to ${created.category}.`,
        'success'
      );
    },
    [notify]
  );

  const handleMarkAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const handleResetDemoData = useCallback(() => {
    examinations.forEach((ex) =>
      ex.series.forEach((s) => deleteUploadedVolume(s.uploadedVolumeId))
    );
    clearOctrayStorage();
    const fresh = getDefaultOctrayState();
    setExaminations(fresh.examinations);
    setTemplates(fresh.templates);
    setSmartPresets(fresh.smartPresets);
    setSettings(fresh.settings);
    setNotifications(fresh.notifications);
    setActiveExamId(null);
    setActiveScreen('worklist');
    setResetConfirmOpen(false);
    notify(
      'Demo data reset',
      'All examinations, reports, templates, presets, and preferences restored to initial state.',
      'info'
    );
  }, [examinations, notify]);

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#F4F6F9] text-[#17212D]">
      <Sidebar
        activeScreen={activeScreen}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        onNavigate={handleNavigate}
        activeExam={activeExam}
        requestedCount={requestedCount}
        onRequestResetDemo={() => setResetConfirmOpen(true)}
      />

      <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
        <TopHeader
          activeScreen={activeScreen}
          activeExam={activeExam}
          settings={settings}
          notifications={notifications}
          examinations={examinations}
          onNavigate={handleNavigate}
          onOpenExam={handleOpenExam}
          onMarkAllRead={handleMarkAllNotificationsRead}
        />

        <main className="flex-1 min-h-0 overflow-y-auto clinical-scroll">
          {activeScreen === 'worklist' && (
            <WorklistScreen
              examinations={examinations}
              settings={settings}
              onOpenExam={handleOpenExam}
              onCreateDemoExam={handleCreateDemoExam}
              onDeleteDemoExam={handleDeleteDemoExam}
            />
          )}

          {activeScreen === 'workspace' && activeExam && (
            <WorkspaceScreen
              exam={activeExam}
              templates={templates}
              smartPresets={smartPresets}
              settings={settings}
              onBackToWorklist={() => setActiveScreen('worklist')}
              onUpdateExam={handleUpdateExam}
              onSaveNewPreset={handleSaveNewPreset}
              onNotify={notify}
            />
          )}

          {activeScreen === 'reports' && (
            <ReportsScreen
              examinations={examinations}
              templates={templates}
              settings={settings}
              onOpenExamWorkspace={handleOpenExam}
              onUpdateExam={handleUpdateExam}
              onNotify={notify}
            />
          )}

          {activeScreen === 'templates' && (
            <TemplatesScreen
              templates={templates}
              onSaveTemplate={handleSaveTemplate}
              onDeleteTemplate={handleDeleteTemplate}
              onNotify={notify}
            />
          )}

          {activeScreen === 'analytics' && (
            <AnalyticsScreen examinations={examinations} />
          )}

          {activeScreen === 'settings' && (
            <SettingsScreen
              settings={settings}
              templates={templates}
              onSaveSettings={setSettings}
              onRequestResetDemo={() => setResetConfirmOpen(true)}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      <ToastContainer toasts={toasts} onDismiss={handleDismissToast} />

      <ConfirmDialog
        open={resetConfirmOpen}
        title="Reset all OCTRAY demo data?"
        description="This restores the initial fictional examination worklist, clears any local draft edits, and resets templates, presets, and preferences to defaults."
        tone="warning"
        actions={[
          {
            label: 'Cancel',
            variant: 'secondary',
            onClick: () => setResetConfirmOpen(false),
          },
          {
            label: 'Reset Demo Data',
            variant: 'danger',
            onClick: handleResetDemoData,
          },
        ]}
        onClose={() => setResetConfirmOpen(false)}
      />
    </div>
  );
}
