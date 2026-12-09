import type { ReportContent } from '../lib/reportDoc';
import { isTiptapReportContent, legacyFieldsToDoc } from '../lib/legacyReport';
import { DEFAULT_SETTINGS } from '../data/seedData';
import { OctraySettings } from '../types/octray';

const STORAGE_KEY = 'octray_workstation_prefs_v1';

export interface PersistedOctrayPreferences {
  settings: OctraySettings;
}

export interface LocalReportDraft {
  content: ReportContent;
  savedAt: string;
  baseReportVersion: number;
}

export function loadOctrayPreferences(): PersistedOctrayPreferences {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return getDefaultOctrayPreferences();
    }
    const parsed = JSON.parse(raw) as Partial<PersistedOctrayPreferences>;
    return {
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
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed.savedAt !== 'string') {
      return null;
    }

    const baseReportVersion =
      typeof parsed.baseReportVersion === 'number' ? parsed.baseReportVersion : 0;

    // 1. Direct tiptap-v1 shape: { format: 'tiptap-v1', templateId, doc, savedAt, baseReportVersion }
    if (isTiptapReportContent(parsed)) {
      return {
        content: {
          format: 'tiptap-v1',
          templateId: typeof parsed.templateId === 'string' ? parsed.templateId : '',
          doc: parsed.doc,
        },
        savedAt: parsed.savedAt,
        baseReportVersion,
      };
    }

    // 2. Wrapped tiptap-v1 shape: { content: { format: 'tiptap-v1', templateId, doc }, savedAt, baseReportVersion }
    if (isTiptapReportContent(parsed.content)) {
      return {
        content: {
          format: 'tiptap-v1',
          templateId:
            typeof parsed.content.templateId === 'string'
              ? parsed.content.templateId
              : '',
          doc: parsed.content.doc,
        },
        savedAt: parsed.savedAt,
        baseReportVersion,
      };
    }

    // 3. Legacy field-based draft: { fields: { technique, comparison, findings, impression }, templateId, savedAt, baseReportVersion }
    if (parsed.fields && typeof parsed.fields === 'object') {
      const templateId =
        typeof parsed.templateId === 'string' ? parsed.templateId : '';
      return {
        content: {
          format: 'tiptap-v1',
          templateId,
          doc: legacyFieldsToDoc(parsed.fields as Record<string, unknown>),
        },
        savedAt: parsed.savedAt,
        baseReportVersion,
      };
    }

    return null;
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
    const payload = {
      format: draft.content.format,
      templateId: draft.content.templateId,
      doc: draft.content.doc,
      savedAt: draft.savedAt,
      baseReportVersion: draft.baseReportVersion,
    };
    window.localStorage.setItem(
      getDraftStorageKey(userId, examId),
      JSON.stringify(payload)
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
