import type { ReportContent } from '../lib/reportDoc';

export type StudyPhase = 'Requested' | 'In Progress' | 'Done';

export type PriorityLevel = 'STAT' | 'Urgent' | 'Routine';

export type ModalityType = 'CT' | 'MRI' | 'XR' | 'US';

export type ExaminationType = 'CT Abdomen Pelvis';

export interface DbStudyFileMeta {
  id: string;
  storagePath: string;
  originalName: string;
  sizeBytes: number;
}

export interface SubmittedReportRecord {
  id: string;
  version: number;
  content: ReportContent;
  submittedBy: string | null;
  submitterName: string;
  submittedAt: string;
}

export interface ExaminationRecord {
  id: string;
  orgId?: string;
  patientDbId?: string;
  patientName: string;
  patientId: string;
  dob: string;
  age: number;
  sex: 'M' | 'F' | 'Other';
  accessionNumber: string;
  examinationType: ExaminationType;
  modality: ModalityType;
  examDateTime: string;
  assignedRadiologist: string;
  clinicalIndication: string;
  studyDescription: string;
  institutionName: string;
  phase: StudyPhase;
  priority: PriorityLevel;
  uploadStatus?: 'uploading' | 'ready';
  startedAt?: string;
  completedAt?: string;
  studyFile?: DbStudyFileMeta | null;
  latestSubmittedReport?: SubmittedReportRecord | null;
  submittedReports?: SubmittedReportRecord[];
  lastSavedAt: string;
}

export interface OctraySettings {
  radiologistName: string;
  credentials: string;
  licenseId: string;
  role: string;
  email: string;
  institutionName: string;
  departmentName: string;
  workstationId: string;
  signatureLine: string;
  includeComparisonHeader: boolean;
  autosaveEnabled: boolean;
  notificationsEnabled: boolean;
  compactTableRows: boolean;
}

export interface AppNotification {
  id: string;
  title: string;
  detail: string;
  timestamp: string;
  read: boolean;
  examId?: string;
}

export type PrimaryScreen =
  | 'worklist'
  | 'workspace'
  | 'reports'
  | 'templates'
  | 'analytics'
  | 'settings';

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  tone: 'success' | 'info' | 'warning' | 'error';
}
