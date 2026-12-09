import React from 'react';
import {
  Activity,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  RotateCcw,
  Settings,
  Stethoscope,
} from 'lucide-react';
import { ExaminationRecord, PrimaryScreen } from '../../types/octray';

interface SidebarProps {
  activeScreen: PrimaryScreen;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onNavigate: (screen: PrimaryScreen) => void;
  activeExam: ExaminationRecord | null;
  requestedCount: number;
  onRequestResetPreferences: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeScreen,
  collapsed,
  onToggleCollapse,
  onNavigate,
  activeExam,
  requestedCount,
  onRequestResetPreferences,
}) => {
  const navItems: Array<{
    id: PrimaryScreen;
    label: string;
    icon: React.ReactNode;
    count?: number;
  }> = [
    {
      id: 'worklist',
      label: 'Worklist',
      icon: <ClipboardList className="w-4 h-4 shrink-0" aria-hidden="true" />,
      count: requestedCount > 0 ? requestedCount : undefined,
    },
    {
      id: 'reports',
      label: 'Reports',
      icon: <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'templates',
      label: 'Templates',
      icon: <FileSpreadsheet className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'analytics',
      label: 'Analytics',
      icon: <BarChart3 className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />,
    },
  ];

  return (
    <aside
      className={`flex flex-col bg-[#17212D] text-white border-r border-[#243242] shrink-0 transition-[width] duration-150 ${
        collapsed ? 'w-[64px]' : 'w-[228px]'
      }`}
      aria-label="Primary navigation"
    >
      {/* Brand Row */}
      <div className="flex h-14 items-center justify-between border-b border-[#243242] px-3.5">
        <button
          type="button"
          onClick={() => onNavigate('worklist')}
          className="flex items-center gap-2.5 text-left focus-visible:outline-white min-w-0"
          title="OCTRAY Worklist"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#0F766E] text-white">
            <Activity className="w-4 h-4" aria-hidden="true" />
          </div>
          {!collapsed && (
            <span className="text-[15px] font-bold tracking-tight text-white whitespace-nowrap">
              OCTRAY
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onToggleCollapse}
          className="rounded-md p-1.5 text-[#94A3B8] hover:bg-[#243242] hover:text-white transition-colors shrink-0"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={collapsed ? 'Expand navigation' : 'Collapse navigation'}
        >
          {collapsed ? (
            <ChevronRight className="w-4 h-4" />
          ) : (
            <ChevronLeft className="w-4 h-4" />
          )}
        </button>
      </div>

      {/* Primary Nav Links */}
      <nav className="flex-1 px-2.5 py-4 space-y-1">
        {navItems.map((item) => {
          const isActive =
            activeScreen === item.id ||
            (item.id === 'worklist' && activeScreen === 'workspace' && !activeExam);

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              title={collapsed ? item.label : undefined}
              className={`w-full flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#0F766E] text-white'
                  : 'text-[#CBD5E1] hover:bg-[#243242] hover:text-white'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                {item.icon}
                {!collapsed && <span className="truncate">{item.label}</span>}
              </span>
              {!collapsed && item.count !== undefined && (
                <span
                  className={`text-xs tabular-nums font-medium ${
                    isActive ? 'text-white/90' : 'text-[#94A3B8]'
                  }`}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}

        {/* Active Study Quick Return */}
        {activeExam && (
          <div className="pt-4 mt-4 border-t border-[#243242]">
            {!collapsed && (
              <p className="px-3 pb-1.5 text-[11px] font-medium text-[#94A3B8]">
                Active Examination
              </p>
            )}
            <button
              type="button"
              onClick={() => onNavigate('workspace')}
              title={
                collapsed
                  ? `${activeExam.patientName} · ${activeExam.modality}`
                  : undefined
              }
              className={`w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-left transition-colors ${
                activeScreen === 'workspace'
                  ? 'bg-[#243242] text-white border border-[#33465B]'
                  : 'text-[#CBD5E1] hover:bg-[#243242] hover:text-white'
              }`}
            >
              <Stethoscope className="w-4 h-4 shrink-0 text-[#5EEAD4]" aria-hidden="true" />
              {!collapsed && (
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-white truncate">
                    {activeExam.patientName}
                  </p>
                  <p className="text-[11px] text-[#94A3B8] truncate tabular-nums">
                    {activeExam.patientId} · {activeExam.modality}
                  </p>
                </div>
              )}
            </button>
          </div>
        )}
      </nav>

      {/* Bottom Utilities */}
      <div className="border-t border-[#243242] p-2.5">
        <button
          type="button"
          onClick={onRequestResetPreferences}
          title={collapsed ? 'Reset Preferences' : undefined}
          className="w-full flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-[#94A3B8] hover:bg-[#243242] hover:text-white transition-colors whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          {!collapsed && <span>Reset Preferences</span>}
        </button>
      </div>
    </aside>
  );
};
