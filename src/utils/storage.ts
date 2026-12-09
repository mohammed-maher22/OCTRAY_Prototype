import {
  DEFAULT_SETTINGS,
  DEFAULT_TEMPLATES,
  INITIAL_SMART_PRESETS,
} from '../data/seedData';
import {
  AiFieldOrigin,
  OctraySettings,
  ReportFields,
  ReportTemplate,
  SmartPreset,
} from '../types/octray';

const STORAGE_KEY = 'octray_workstation_prefs_v1';

export interface PersistedOctrayPreferences {
  templates: ReportTemplate[];
  smartPresets: SmartPreset[];
  settings: OctraySettings;
}

export interface LocalReportDraft {
  fields: ReportFields;
  fieldOrigin: AiFieldOrigin;
  templateId: string;
  savedAt: string;
  baseReportVersion: number;
}

function normalizeTemplates(list: ReportTemplate[]): ReportTemplate[] {
  return list.map((tpl) => ({
    ...tpl,
    modality: tpl.modality ?? 'All',
    examinationType: 'CT Abdomen Pelvis',
  }));
}

export function loadOctrayPreferences(): PersistedOctrayPreferences {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return getDefaultOctrayPreferences();
    }
    const parsed = JSON.parse(raw) as Partial<PersistedOctrayPreferences>;
    return {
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
    };
  } catch {
    return getDefaultOctrayPreferences();
  }
}

export function saveOctrayPreferences(
  prefs: PersistedOctrayPreferences
): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}

export function getDefaultOctrayPreferences(): PersistedOctrayPreferences {
  return {
    templates: structuredClone(DEFAULT_TEMPLATES),
    smartPresets: structuredClone(INITIAL_SMART_PRESETS),
    settings: structuredClone(DEFAULT_SETTINGS),
  };
}

export function clearOctrayPreferences(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem('octray_workstation_state_v2');
    window.localStorage.removeItem('octray_workstation_state_v1');
  } catch {
    // Ignore storage removal errors in restricted frames
  }
}

export function getDraftStorageKey(userId: string, examId: string): string {
  return `octray:draft:${userId}:${examId}`;
}

export function loadExamDraft(
  userId: string,
  examId: string
): LocalReportDraft | null {
  if (!userId || !examId) return null;
  try {
    const raw = window.localStorage.getItem(getDraftStorageKey(userId, examId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalReportDraft>;
    if (!parsed || !parsed.fields || typeof parsed.savedAt !== 'string') {
      return null;
    }
    return {
      fields: {
        findings: String(parsed.fields.findings ?? ''),
        impression: String(parsed.fields.impression ?? ''),
        comparison: String(parsed.fields.comparison ?? 'None Available'),
        technique: String(parsed.fields.technique ?? ''),
        clinicalIndication: String(parsed.fields.clinicalIndication ?? ''),
      },
      fieldOrigin:
        parsed.fieldOrigin && typeof parsed.fieldOrigin === 'object'
          ? parsed.fieldOrigin
          : {},
      templateId:
        typeof parsed.templateId === 'string' && parsed.templateId
          ? parsed.templateId
          : 'tpl-standard-structured',
      savedAt: parsed.savedAt,
      baseReportVersion:
        typeof parsed.baseReportVersion === 'number'
          ? parsed.baseReportVersion
          : 0,
    };
  } catch {
    return null;
  }
}

export function saveExamDraft(
  userId: string,
  examId: string,
  draft: LocalReportDraft
): boolean {
  if (!userId || !examId) return false;
  try {
    window.localStorage.setItem(
      getDraftStorageKey(userId, examId),
      JSON.stringify(draft)
    );
    return true;
  } catch {
    return false;
  }
}

export function clearExamDraft(userId: string, examId: string): void {
  if (!userId || !examId) return;
  try {
    window.localStorage.removeItem(getDraftStorageKey(userId, examId));
  } catch {
    // Ignore storage removal errors
  }
}
