import React, { useEffect, useRef, useState } from 'react';
import { Bell, Check, LogOut, Search, Settings, User } from 'lucide-react';
import {
  AppNotification,
  ExaminationRecord,
  OctraySettings,
  PrimaryScreen,
} from '../../types/octray';
import { Organization, UserProfile } from '../../lib/supabase';
import { formatClinicalDateTime } from '../../services/pdfGenerator';

interface TopHeaderProps {
  activeScreen: PrimaryScreen;
  activeExam: ExaminationRecord | null;
  settings: OctraySettings;
  profile: UserProfile;
  organization: Organization;
  notifications: AppNotification[];
  examinations: ExaminationRecord[];
  onNavigate: (screen: PrimaryScreen) => void;
  onOpenExam: (examId: string) => void;
  onMarkAllRead: () => void;
  onSignOut: () => void;
}

const SCREEN_LABELS: Record<PrimaryScreen, string> = {
  worklist: 'Worklist',
  workspace: 'Examination Workspace',
  reports: 'Reports',
  templates: 'Templates',
  analytics: 'Analytics',
  settings: 'Settings',
};

export const TopHeader: React.FC<TopHeaderProps> = ({
  activeScreen,
  activeExam,
  profile,
  organization,
  notifications,
  examinations,
  onNavigate,
  onOpenExam,
  onMarkAllRead,
  onSignOut,
}) => {
  const [notifOpen, setNotifOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const notifRef = useRef<HTMLDivElement>(null);
  const commandInputRef = useRef<HTMLInputElement>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setNotifOpen(false);
        setCommandOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (commandOpen) {
      setTimeout(() => commandInputRef.current?.focus(), 30);
    } else {
      setCommandQuery('');
    }
  }, [commandOpen]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredExams = examinations
    .filter((exam) => {
      const q = commandQuery.trim().toLowerCase();
      if (!q) return true;
      return (
        exam.patientName.toLowerCase().includes(q) ||
        exam.patientId.toLowerCase().includes(q) ||
        exam.examinationType.toLowerCase().includes(q) ||
        exam.accessionNumber.toLowerCase().includes(q)
      );
    })
    .slice(0, 6);

  return (
    <>
      <header className="flex h-14 items-center justify-between gap-6 border-b border-[#DCE2EA] bg-white px-5 shrink-0">
        {/* Left: Current section / study breadcrumb */}
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-sm font-semibold text-[#17212D] whitespace-nowrap">
            {SCREEN_LABELS[activeScreen]}
          </span>
          {activeScreen === 'workspace' && activeExam && (
            <>
              <span className="text-[#94A3B8]" aria-hidden="true">
                /
              </span>
              <span className="text-sm font-medium text-[#17212D] truncate">
                {activeExam.patientName}
              </span>
              <span className="hidden sm:inline text-xs text-[#64748B] font-mono tabular-nums whitespace-nowrap">
                {activeExam.patientId} · {activeExam.examinationType}
              </span>
            </>
          )}
        </div>

        {/* Right: Quick search, Notifications, User Profile, Settings */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setCommandOpen(true)}
            className="hidden sm:flex items-center gap-2 rounded-lg border border-[#DCE2EA] bg-[#F4F6F9] px-3 py-1.5 text-xs text-[#64748B] hover:border-[#94A3B8] hover:text-[#17212D] transition-colors whitespace-nowrap"
          >
            <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Jump to study or screen</span>
            <kbd className="ml-2 rounded border border-[#DCE2EA] bg-white px-1.5 py-0.5 text-[10px] font-mono text-[#64748B]">
              ⌘K
            </kbd>
          </button>

          {/* Notifications */}
          <div className="relative" ref={notifRef}>
            <button
              type="button"
              onClick={() => setNotifOpen((prev) => !prev)}
              className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-transparent text-[#64748B] hover:bg-[#F4F6F9] hover:text-[#17212D] transition-colors"
              aria-label={`Notifications (${unreadCount} unread)`}
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute right-1.5 top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#0F766E] px-1 text-[10px] font-semibold text-white tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <div className="absolute right-0 mt-2 w-80 rounded-lg border border-[#DCE2EA] bg-white shadow-xl z-40">
                <div className="flex items-center justify-between border-b border-[#DCE2EA] px-4 py-2.5">
                  <span className="text-xs font-semibold text-[#17212D]">
                    Worklist Notifications
                  </span>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={onMarkAllRead}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] hover:underline"
                    >
                      <Check className="w-3 h-3" />
                      Mark all read
                    </button>
                  )}
                </div>
                <div className="max-h-72 overflow-y-auto divide-y divide-[#DCE2EA]">
                  {notifications.length === 0 ? (
                    <p className="px-4 py-6 text-center text-xs text-[#64748B]">
                      No recent notifications.
                    </p>
                  ) : (
                    notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          setNotifOpen(false);
                          if (n.examId) onOpenExam(n.examId);
                        }}
                        className={`w-full text-left px-4 py-3 hover:bg-[#F4F6F9] transition-colors ${
                          n.read ? 'bg-white' : 'bg-[#F8FAFC]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#17212D]">
                            {n.title}
                          </span>
                          {!n.read && (
                            <span className="text-[10px] font-semibold text-[#0F766E]">
                              New
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-[#64748B] leading-snug">
                          {n.detail}
                        </p>
                        <p className="mt-1 text-[11px] text-[#94A3B8] tabular-nums">
                          {formatClinicalDateTime(n.timestamp)}
                        </p>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Settings shortcut */}
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className={`flex h-9 w-9 items-center justify-center rounded-lg border border-transparent transition-colors ${
              activeScreen === 'settings'
                ? 'bg-[#F4F6F9] text-[#0F766E]'
                : 'text-[#64748B] hover:bg-[#F4F6F9] hover:text-[#17212D]'
            }`}
            aria-label="Open Settings"
            title="Settings"
          >
            <Settings className="w-4 h-4" />
          </button>

          {/* User Profile */}
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="flex items-center gap-2.5 rounded-lg border border-[#DCE2EA] bg-[#F8FAFC] px-2.5 py-1.5 hover:bg-[#F4F6F9] transition-colors max-w-[240px]"
          >
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-[#17212D] text-white">
              <User className="w-3.5 h-3.5" aria-hidden="true" />
            </div>
            <div className="hidden md:block text-left leading-tight min-w-0">
              <p className="text-xs font-semibold text-[#17212D] truncate">
                {profile.full_name}
              </p>
              <p className="text-[11px] text-[#64748B] truncate">
                {organization.name}
              </p>
            </div>
          </button>

          {/* Sign out */}
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCE2EA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#64748B] hover:bg-[#FEF2F2] hover:border-[#FECACA] hover:text-[#B91C1C] transition-colors whitespace-nowrap"
            title="Sign out"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      {/* Command / Quick Jump Palette */}
      {commandOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-[#0F1722]/55 pt-20 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Quick navigation"
          onClick={() => setCommandOpen(false)}
        >
          <div
            className="w-full max-w-xl rounded-lg border border-[#DCE2EA] bg-white shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-[#DCE2EA] px-4 py-3">
              <Search className="w-4 h-4 text-[#64748B]" aria-hidden="true" />
              <input
                ref={commandInputRef}
                type="text"
                value={commandQuery}
                onChange={(e) => setCommandQuery(e.target.value)}
                placeholder="Search patient name, MRN, accession, or screen..."
                className="flex-1 bg-transparent text-sm text-[#17212D] placeholder:text-[#94A3B8] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setCommandOpen(false)}
                className="text-xs text-[#64748B] hover:text-[#17212D]"
              >
                ESC
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto divide-y divide-[#DCE2EA]">
              <div className="px-4 py-2 bg-[#F8FAFC] text-[11px] font-semibold text-[#64748B]">
                Screens
              </div>
              <div className="flex flex-wrap gap-2 px-4 py-2.5">
                {(['worklist', 'reports', 'templates', 'analytics', 'settings'] as PrimaryScreen[]).map(
                  (scr) => (
                    <button
                      key={scr}
                      type="button"
                      onClick={() => {
                        onNavigate(scr);
                        setCommandOpen(false);
                      }}
                      className="rounded-md border border-[#DCE2EA] bg-white px-3 py-1.5 text-xs font-medium text-[#17212D] hover:border-[#0F766E] hover:text-[#0F766E] transition-colors"
                    >
                      {SCREEN_LABELS[scr]}
                    </button>
                  )
                )}
              </div>

              <div className="px-4 py-2 bg-[#F8FAFC] text-[11px] font-semibold text-[#64748B]">
                Examinations
              </div>
              {filteredExams.length === 0 ? (
                <p className="px-4 py-4 text-xs text-[#64748B]">No matching studies found.</p>
              ) : (
                filteredExams.map((exam) => (
                  <button
                    key={exam.id}
                    type="button"
                    onClick={() => {
                      onOpenExam(exam.id);
                      setCommandOpen(false);
                    }}
                    className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-[#F4F6F9] transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#17212D] truncate">
                        {exam.patientName}{' '}
                        <span className="font-mono font-normal text-[#64748B] tabular-nums">
                          ({exam.patientId})
                        </span>
                      </p>
                      <p className="text-xs text-[#64748B] truncate">
                        {exam.examinationType} · {exam.accessionNumber}
                      </p>
                    </div>
                    <span className="text-xs font-medium text-[#0F766E] shrink-0">
                      Open
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
