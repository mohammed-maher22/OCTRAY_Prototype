export type StudyPhase = 'Requested' | 'In Progress' | 'Done';

export type PriorityLevel = 'STAT' | 'Urgent' | 'Routine';

export type ModalityType = 'CT' | 'MRI' | 'XR' | 'US';

export type ExaminationType = 'CT Abdomen Pelvis';

export type PhantomType =
  | 'chest-pa'
  | 'chest-lat'
  | 'ct-head'
  | 'mri-knee'
  | 'ct-abdomen'
  | 'mri-spine';

export interface StudySeries {
  id: string;
  name: string;
  description: string;
  sliceCount: number;
  phantomType: PhantomType;
  defaultWW: number;
  defaultWL: number;
  uploadedVolumeId?: string;
  sourceFormat?: 'DICOM' | 'NIFTI';
  sourceFileName?: string;
  dimensionsLabel?: string;
}

export type ReportSectionKey =
  | 'findings'
  | 'impression'
  | 'comparison'
  | 'technique'
  | 'clinicalIndication';

export interface ReportFields {
  findings: string;
  impression: string;
  comparison: string;
  technique: string;
  clinicalIndication: string;
}

export type FieldOriginStatus =
  | 'ai-unreviewed'
  | 'physician-reviewed'
  | 'manual';

export type AiFieldOrigin = Partial<Record<ReportSectionKey, FieldOriginStatus>>;

export interface ReportVersion {
  versionNumber: number;
  createdAt: string;
  createdBy: string;
  phase: StudyPhase;
  fields: ReportFields;
  approvedAt?: string;
  approvedBy?: string;
  note?: string;
}

export interface DbStudyFileMeta {
  id: string;
  storagePath: string;
  originalName: string;
  sizeBytes: number;
}

export interface SubmittedReportRecord {
  id: string;
  version: number;
  content: ReportFields & { templateId?: string };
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
  series: StudySeries[];
  templateId: string;
  currentFields: ReportFields;
  fieldOrigin: AiFieldOrigin;
  lastSavedAt: string;
  versions: ReportVersion[];
  activeVersionNumber: number;
}

export interface ReportTemplateSection {
  key: ReportSectionKey;
  label: string;
  required: boolean;
  enabled: boolean;
  placeholder: string;
}

export interface ReportTemplate {
  id: string;
  name: string;
  modality: ModalityType | 'All';
  examinationType: ExaminationType | 'All';
  isDefault: boolean;
  normalPresetFields: Partial<ReportFields>;
  sections: ReportTemplateSection[];
  updatedAt: string;
}

export type SmartPresetCategory =
  | 'Normal Findings'
  | 'Normal Impression'
  | 'Common Phrases';

export interface SmartPreset {
  id: string;
  name: string;
  category: SmartPresetCategory;
  content: string;
  createdAt: string;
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
  defaultTemplateId: string;
  includeComparisonHeader: boolean;
  showAiAttributionBanner: boolean;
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
