import {
  DEFAULT_SETTINGS,
  DEFAULT_TEMPLATES,
  INITIAL_EXAMINATIONS,
  INITIAL_NOTIFICATIONS,
  INITIAL_SMART_PRESETS,
} from '../data/seedData';
import {
  AppNotification,
  ExaminationRecord,
  OctraySettings,
  ReportTemplate,
  SmartPreset,
} from '../types/octray';

const STORAGE_KEY = 'octray_workstation_state_v2';

export interface PersistedOctrayState {
  examinations: ExaminationRecord[];
  templates: ReportTemplate[];
  smartPresets: SmartPreset[];
  settings: OctraySettings;
  notifications: AppNotification[];
}

function normalizeTemplates(list: ReportTemplate[]): ReportTemplate[] {
  return list.map((tpl) => ({
    ...tpl,
    modality: tpl.modality ?? 'All',
    examinationType: tpl.examinationType ?? 'All',
  }));
}

export function loadOctrayState(): PersistedOctrayState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return getDefaultOctrayState();
    }
    const parsed = JSON.parse(raw) as Partial<PersistedOctrayState>;
    return {
      examinations:
        Array.isArray(parsed.examinations) && parsed.examinations.length > 0
          ? parsed.examinations
          : structuredClone(INITIAL_EXAMINATIONS),
      templates:
        Array.isArray(parsed.templates) && parsed.templates.length > 0
          ? normalizeTemplates(parsed.templates)
          : structuredClone(DEFAULT_TEMPLATES),
      smartPresets:
        Array.isArray(parsed.smartPresets) && parsed.smartPresets.length > 0
          ? parsed.smartPresets
          : structuredClone(INITIAL_SMART_PRESETS),
      settings: parsed.settings
        ? { ...DEFAULT_SETTINGS, ...parsed.settings }
        : structuredClone(DEFAULT_SETTINGS),
      notifications: Array.isArray(parsed.notifications)
        ? parsed.notifications
        : structuredClone(INITIAL_NOTIFICATIONS),
    };
  } catch {
    return getDefaultOctrayState();
  }
}

export function saveOctrayState(state: PersistedOctrayState): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function getDefaultOctrayState(): PersistedOctrayState {
  return {
    examinations: structuredClone(INITIAL_EXAMINATIONS),
    templates: structuredClone(DEFAULT_TEMPLATES),
    smartPresets: structuredClone(INITIAL_SMART_PRESETS),
    settings: structuredClone(DEFAULT_SETTINGS),
    notifications: structuredClone(INITIAL_NOTIFICATIONS),
  };
}

export function clearOctrayStorage(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem('octray_workstation_state_v1');
  } catch {
    // Ignore storage removal errors in restricted frames
  }
}
