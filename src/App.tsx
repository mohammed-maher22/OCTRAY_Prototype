import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Activity } from 'lucide-react';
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
  clearExamDraft,
  clearOctrayPreferences,
  getDefaultOctrayPreferences,
  loadOctrayPreferences,
  saveOctrayPreferences,
} from './utils/storage';
import {
  deleteExaminationAndStudyFiles,
  fetchReadyExaminations,
  subscribeToExaminationsRealtime,
} from './services/examinations';
import {
  Organization,
  supabase,
  UserProfile,
} from './lib/supabase';
import {
  AuthBanner,
  AuthScreen,
  AuthTab,
  InstitutionView,
} from './components/auth/AuthScreen';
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

type AuthStatus = 'loading' | 'unauthenticated' | 'recovery' | 'authenticated';

interface AuthViewConfig {
  tab: AuthTab;
  view: InstitutionView;
  prefilledEmail: string;
  recoveryEmail: string;
  banner: AuthBanner | null;
}

interface ParsedAuthUrl {
  authError: string | null;
  verified: boolean;
  email: string;
  isRecovery: boolean;
  hasAuthParams: boolean;
}

function parseInitialAuthUrl(): ParsedAuthUrl {
  const searchParams = new URLSearchParams(window.location.search);
  const rawHash = window.location.hash.startsWith('#')
    ? window.location.hash.slice(1)
    : window.location.hash;
  const hashParams = new URLSearchParams(rawHash);

  const errorDesc =
    searchParams.get('error_description') || hashParams.get('error_description');
  const errorCode = searchParams.get('error') || hashParams.get('error');
  const authError = errorDesc || errorCode || null;

  const verified = searchParams.get('verified') === '1';
  const email = searchParams.get('email') || '';
  const isRecovery =
    searchParams.get('type') === 'recovery' ||
    hashParams.get('type') === 'recovery';

  const hasAuthParams =
    Boolean(authError) ||
    verified ||
    Boolean(email) ||
    isRecovery ||
    searchParams.has('code') ||
    hashParams.has('access_token') ||
    hashParams.has('refresh_token');

  return {
    authError,
    verified,
    email,
    isRecovery,
    hasAuthParams,
  };
}

function cleanAuthUrl() {
  window.history.replaceState({}, document.title, window.location.pathname);
}

function getInitialExamIdFromUrl(): string | null {
  const params = new URLSearchParams(window.location.search);
  const val = params.get('exam');
  return val && val.trim() ? val.trim() : null;
}

function syncExamQueryParam(examId: string | null) {
  const url = new URL(window.location.href);
  if (examId) {
    url.searchParams.set('exam', examId);
  } else {
    url.searchParams.delete('exam');
  }
  const searchStr = url.searchParams.toString();
  const nextUrl = `${url.pathname}${searchStr ? `?${searchStr}` : ''}${url.hash}`;
  window.history.replaceState({}, document.title, nextUrl);
}

export default function App() {
  const [initialPrefs] = useState(() => loadOctrayPreferences());

  // Authentication & user context state
  const [authStatus, setAuthStatus] = useState<AuthStatus>('loading');
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [organization, setOrganization] = useState<Organization | null>(null);
  const [authViewConfig, setAuthViewConfig] = useState<AuthViewConfig>({
    tab: 'institution',
    view: 'login',
    prefilledEmail: '',
    recoveryEmail: '',
    banner: null,
  });

  const initialUrlRef = useRef<ParsedAuthUrl | null>(null);
  if (!initialUrlRef.current) {
    initialUrlRef.current = parseInitialAuthUrl();
  }
  const pendingUrlExamIdRef = useRef<string | null>(
    initialUrlRef.current.hasAuthParams ? null : getInitialExamIdFromUrl()
  );
  const isBootstrappingRef = useRef<boolean>(true);
  const authStatusRef = useRef<AuthStatus>('loading');
  authStatusRef.current = authStatus;

  const [examinations, setExaminations] = useState<ExaminationRecord[]>([]);
  const [examsLoading, setExamsLoading] = useState<boolean>(false);
  const [examsError, setExamsError] = useState<string | null>(null);

  const [templates, setTemplates] = useState<ReportTemplate[]>(
    initialPrefs.templates
  );
  const [smartPresets, setSmartPresets] = useState<SmartPreset[]>(
    initialPrefs.smartPresets
  );
  const [settings, setSettings] = useState<OctraySettings>(initialPrefs.settings);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const [activeScreen, setActiveScreen] = useState<PrimaryScreen>('worklist');
  const [activeExamId, setActiveExamId] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState<boolean>(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Persist workstation preferences (templates, smart presets, settings)
  useEffect(() => {
    saveOctrayPreferences({
      templates,
      smartPresets,
      settings,
    });
  }, [templates, smartPresets, settings]);

  const rejectSession = useCallback(async (banner: AuthBanner) => {
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      // Ignore local sign-out failure
    }
    setProfile(null);
    setOrganization(null);
    setAuthStatus('unauthenticated');
    setAuthViewConfig((prev) => ({
      ...prev,
      tab: 'institution',
      view: 'login',
      banner,
    }));
  }, []);

  const loadUserContext = useCallback(
    async (session: Session): Promise<boolean> => {
      try {
        const { data: profileData, error: profileError } = await supabase
          .from('profiles')
          .select(
            'id, org_id, full_name, email, role, login_id, specialty, is_active'
          )
          .eq('id', session.user.id)
          .maybeSingle();

        if (profileError || !profileData) {
          await rejectSession({
            tone: 'error',
            text:
              profileError?.message ||
              'No user profile was found for this account. Please contact your institution administrator.',
          });
          return false;
        }

        const loadedProfile = profileData as UserProfile;

        if (!loadedProfile.is_active) {
          await rejectSession({
            tone: 'error',
            text: 'Your account is inactive. Please contact your institution administrator.',
          });
          return false;
        }

        const { data: orgData, error: orgError } = await supabase
          .from('organizations')
          .select('id, name')
          .eq('id', loadedProfile.org_id)
          .maybeSingle();

        if (orgError) {
          await rejectSession({
            tone: 'error',
            text:
              orgError.message ||
              'Unable to load organization details for your account.',
          });
          return false;
        }

        const resolvedOrg: Organization = orgData
          ? (orgData as Organization)
          : {
              id: loadedProfile.org_id,
              name:
                typeof session.user.user_metadata?.institution_name === 'string' &&
                session.user.user_metadata.institution_name.trim()
                  ? session.user.user_metadata.institution_name.trim()
                  : 'Institution',
            };

        setProfile(loadedProfile);
        setOrganization(resolvedOrg);
        setAuthStatus('authenticated');
        setAuthViewConfig((prev) => ({ ...prev, banner: null }));
        return true;
      } catch (err) {
        await rejectSession({
          tone: 'error',
          text:
            err instanceof Error
              ? err.message
              : 'Failed to verify your user profile.',
        });
        return false;
      }
    },
    [rejectSession]
  );

  // Initial auth bootstrap & URL callback handling (error, verified=1, recovery, session)
  useEffect(() => {
    let mounted = true;
    const urlInfo = initialUrlRef.current!;

    const bootstrapAuth = async () => {
      isBootstrappingRef.current = true;
      try {
        // 1. Check for URL auth error first
        if (urlInfo.authError) {
          await supabase.auth.getSession();
          if (!mounted) return;
          try {
            await supabase.auth.signOut({ scope: 'local' });
          } catch {
            // Ignore
          }
          cleanAuthUrl();
          setProfile(null);
          setOrganization(null);
          setAuthStatus('unauthenticated');
          setAuthViewConfig({
            tab: 'institution',
            view: 'login',
            prefilledEmail: urlInfo.email,
            recoveryEmail: '',
            banner: {
              tone: 'error',
              text: urlInfo.authError,
            },
          });
          return;
        }

        // 2. Email verification callback (?verified=1&email=...)
        if (urlInfo.verified) {
          await supabase.auth.getSession();
          if (!mounted) return;
          try {
            await supabase.auth.signOut({ scope: 'local' });
          } catch {
            // Ignore
          }
          cleanAuthUrl();
          setProfile(null);
          setOrganization(null);
          setAuthStatus('unauthenticated');
          setAuthViewConfig({
            tab: 'institution',
            view: 'login',
            prefilledEmail: urlInfo.email,
            recoveryEmail: '',
            banner: {
              tone: 'success',
              text: 'Email verified successfully. Sign in with your institution credentials.',
            },
          });
          return;
        }

        // 3. Password recovery callback
        if (urlInfo.isRecovery) {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          if (!mounted) return;
          cleanAuthUrl();
          setProfile(null);
          setOrganization(null);
          if (session) {
            setAuthStatus('recovery');
            setAuthViewConfig({
              tab: 'institution',
              view: 'set-new-password',
              prefilledEmail: '',
              recoveryEmail: session.user.email ?? '',
              banner: null,
            });
          } else {
            setAuthStatus('unauthenticated');
            setAuthViewConfig({
              tab: 'institution',
              view: 'login',
              prefilledEmail: '',
              recoveryEmail: '',
              banner: {
                tone: 'error',
                text: 'Password reset link is invalid or has expired. Please request a new one.',
              },
            });
          }
          return;
        }

        // 4. Standard startup session check
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (!mounted) return;

        if (urlInfo.hasAuthParams) {
          cleanAuthUrl();
        }

        if (session) {
          await loadUserContext(session);
        } else {
          setProfile(null);
          setOrganization(null);
          setAuthStatus('unauthenticated');
        }
      } finally {
        if (mounted) {
          isBootstrappingRef.current = false;
        }
      }
    };

    void bootstrapAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (isBootstrappingRef.current) return;

      if (event === 'PASSWORD_RECOVERY' && session) {
        cleanAuthUrl();
        setProfile(null);
        setOrganization(null);
        setAuthStatus('recovery');
        setAuthViewConfig({
          tab: 'institution',
          view: 'set-new-password',
          prefilledEmail: '',
          recoveryEmail: session.user.email ?? '',
          banner: null,
        });
        return;
      }

      if (
        (event === 'SIGNED_IN' ||
          event === 'TOKEN_REFRESHED' ||
          event === 'USER_UPDATED') &&
        session
      ) {
        if (authStatusRef.current === 'recovery') {
          return;
        }
        void loadUserContext(session);
        return;
      }

      if (event === 'SIGNED_OUT') {
        setProfile(null);
        setOrganization(null);
        setAuthStatus('unauthenticated');
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadUserContext]);

  const handleSignOut = useCallback(async () => {
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      // Ignore error and clear local state anyway
    }
    syncExamQueryParam(null);
    setProfile(null);
    setOrganization(null);
    setExaminations([]);
    setExamsError(null);
    setActiveExamId(null);
    setActiveScreen('worklist');
    setAuthStatus('unauthenticated');
    setAuthViewConfig({
      tab: 'institution',
      view: 'login',
      prefilledEmail: '',
      recoveryEmail: '',
      banner: {
        tone: 'info',
        text: 'You have been signed out.',
      },
    });
  }, []);

  const handleRecoveryCompleted = useCallback((email?: string) => {
    setProfile(null);
    setOrganization(null);
    setAuthStatus('unauthenticated');
    setAuthViewConfig({
      tab: 'institution',
      view: 'login',
      prefilledEmail: email || '',
      recoveryEmail: '',
      banner: {
        tone: 'success',
        text: 'Password updated successfully. Please sign in with your new password.',
      },
    });
  }, []);

  // Reflect authenticated user & institution in workstation settings used across views/PDFs
  const effectiveSettings = useMemo<OctraySettings>(() => {
    if (!profile || !organization) return settings;
    return {
      ...settings,
      radiologistName: profile.full_name,
      institutionName: organization.name,
    };
  }, [settings, profile, organization]);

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

  const refreshExaminations = useCallback(async (showSpinner = false) => {
    if (showSpinner) {
      setExamsLoading(true);
    }
    setExamsError(null);
    try {
      const list = await fetchReadyExaminations();
      setExaminations(list);
    } catch (err) {
      setExamsError(
        err instanceof Error
          ? err.message
          : 'Failed to load examinations from database.'
      );
    } finally {
      if (showSpinner) {
        setExamsLoading(false);
      }
    }
  }, []);

  // Load ready examinations and subscribe to Realtime changes once authenticated
  useEffect(() => {
    if (authStatus !== 'authenticated' || !profile?.org_id) {
      return;
    }

    if (pendingUrlExamIdRef.current) {
      const targetId = pendingUrlExamIdRef.current;
      pendingUrlExamIdRef.current = null;
      setActiveExamId(targetId);
      setActiveScreen('workspace');
    }

    void refreshExaminations(true);

    const unsubscribe = subscribeToExaminationsRealtime(profile.org_id, () => {
      void refreshExaminations(false);
    });

    return () => {
      unsubscribe();
    };
  }, [authStatus, profile?.org_id, refreshExaminations]);

  // Opening an examination navigates to workspace and updates ?exam= URL param
  const handleOpenExam = useCallback((examId: string) => {
    setActiveExamId(examId);
    setActiveScreen('workspace');
    syncExamQueryParam(examId);
    setNotifications((prev) =>
      prev.map((n) => (n.examId === examId ? { ...n, read: true } : n))
    );
  }, []);

  const handleBackToWorklist = useCallback(() => {
    setActiveScreen('worklist');
    syncExamQueryParam(null);
  }, []);

  const handleNavigate = useCallback(
    (screen: PrimaryScreen) => {
      if (screen === 'workspace') {
        if (activeExamId) {
          setActiveScreen('workspace');
          syncExamQueryParam(activeExamId);
          return;
        }
        if (examinations[0]) {
          handleOpenExam(examinations[0].id);
          return;
        }
        return;
      }
      setActiveScreen(screen);
      syncExamQueryParam(null);
    },
    [activeExamId, examinations, handleOpenExam]
  );

  const handleUpdateExamInState = useCallback((updated: ExaminationRecord) => {
    setExaminations((prev) => {
      const exists = prev.some((item) => item.id === updated.id);
      if (exists) {
        return prev.map((item) => (item.id === updated.id ? updated : item));
      }
      return [updated, ...prev];
    });
  }, []);

  const handleDeleteExamination = useCallback(
    async (examId: string) => {
      await deleteExaminationAndStudyFiles(examId);
      if (profile?.id) {
        clearExamDraft(profile.id, examId);
      }
      if (activeExamId === examId) {
        setActiveExamId(null);
        if (activeScreen === 'workspace') {
          setActiveScreen('worklist');
          syncExamQueryParam(null);
        }
      }
      await refreshExaminations(false);
      notify('Examination deleted', undefined, 'info');
    },
    [profile?.id, activeExamId, activeScreen, refreshExaminations, notify]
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

  const handleResetPreferences = useCallback(() => {
    clearOctrayPreferences();
    const fresh = getDefaultOctrayPreferences();
    setTemplates(fresh.templates);
    setSmartPresets(fresh.smartPresets);
    setSettings(fresh.settings);
    setResetConfirmOpen(false);
    notify(
      'Preferences reset',
      'Local templates, smart presets, and workstation settings restored to defaults.',
      'info'
    );
  }, [notify]);

  if (authStatus === 'loading') {
    return (
      <div className="min-h-screen w-full bg-[#F4F6F9] flex flex-col items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-[#0F766E] text-white shadow-sm">
            <Activity className="w-5 h-5 animate-pulse" aria-hidden="true" />
          </div>
          <p className="text-sm font-semibold text-[#17212D]">
            Verifying OCTRAY session...
          </p>
        </div>
      </div>
    );
  }

  if (authStatus !== 'authenticated' || !profile || !organization) {
    return (
      <AuthScreen
        initialTab={authViewConfig.tab}
        initialView={authViewConfig.view}
        prefilledEmail={authViewConfig.prefilledEmail}
        recoveryEmail={authViewConfig.recoveryEmail}
        externalBanner={authViewConfig.banner}
        onClearExternalBanner={() =>
          setAuthViewConfig((prev) => ({ ...prev, banner: null }))
        }
        onRecoveryCompleted={handleRecoveryCompleted}
      />
    );
  }

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#F4F6F9] text-[#17212D]">
      <Sidebar
        activeScreen={activeScreen}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        onNavigate={handleNavigate}
        activeExam={activeExam}
        requestedCount={requestedCount}
        onRequestResetPreferences={() => setResetConfirmOpen(true)}
      />

      <div className="flex flex-1 min-w-0 flex-col overflow-hidden">
        <TopHeader
          activeScreen={activeScreen}
          activeExam={activeExam}
          settings={effectiveSettings}
          profile={profile}
          organization={organization}
          notifications={notifications}
          examinations={examinations}
          onNavigate={handleNavigate}
          onOpenExam={handleOpenExam}
          onMarkAllRead={handleMarkAllNotificationsRead}
          onSignOut={() => void handleSignOut()}
        />

        <main className="flex-1 min-h-0 overflow-y-auto clinical-scroll">
          {activeScreen === 'worklist' && (
            <WorklistScreen
              examinations={examinations}
              loading={examsLoading}
              error={examsError}
              settings={effectiveSettings}
              onRetryLoad={() => void refreshExaminations(true)}
              onOpenExam={handleOpenExam}
              onExaminationCreated={() => refreshExaminations(false)}
              onDeleteExamination={handleDeleteExamination}
              onNotify={notify}
            />
          )}

          {activeScreen === 'workspace' && activeExamId && (
            <WorkspaceScreen
              examId={activeExamId}
              userId={profile.id}
              userName={profile.full_name}
              templates={templates}
              smartPresets={smartPresets}
              settings={effectiveSettings}
              onBackToWorklist={handleBackToWorklist}
              onExamUpdated={handleUpdateExamInState}
              onExamsRefreshNeeded={() => refreshExaminations(false)}
              onSaveNewPreset={handleSaveNewPreset}
              onNotify={notify}
            />
          )}

          {activeScreen === 'reports' && (
            <ReportsScreen
              examinations={examinations}
              templates={templates}
              settings={effectiveSettings}
              onOpenExamWorkspace={handleOpenExam}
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
              settings={effectiveSettings}
              templates={templates}
              profile={profile}
              organization={organization}
              onSaveSettings={setSettings}
              onRequestResetPreferences={() => setResetConfirmOpen(true)}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      <ToastContainer toasts={toasts} onDismiss={handleDismissToast} />

      <ConfirmDialog
        open={resetConfirmOpen}
        title="Reset local workstation preferences?"
        description="This restores report templates, smart presets, and workstation preferences to defaults on this device. Database examinations and submitted reports are not affected."
        tone="warning"
        actions={[
          {
            label: 'Cancel',
            variant: 'secondary',
            onClick: () => setResetConfirmOpen(false),
          },
          {
            label: 'Reset Preferences',
            variant: 'danger',
            onClick: handleResetPreferences,
          },
        ]}
        onClose={() => setResetConfirmOpen(false)}
      />
    </div>
  );
}
