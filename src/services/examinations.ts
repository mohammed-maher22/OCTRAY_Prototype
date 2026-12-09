import * as tus from 'tus-js-client';
import { SUPABASE_PUBLISHABLE_KEY, supabase } from '../lib/supabase';
import {
  DbStudyFileMeta,
  ExaminationRecord,
  PriorityLevel,
  ReportFields,
  StudyPhase,
  SubmittedReportRecord,
} from '../types/octray';
import { MAX_STUDY_UPLOAD_BYTES } from './studyUploadConverter';

export const STUDY_BUCKET = 'studies';
export const TUS_RESUMABLE_ENDPOINT =
  'https://gqwnrdtyolvmivluaynz.storage.supabase.co/storage/v1/upload/resumable';
export const TUS_CHUNK_SIZE_BYTES = 6 * 1024 * 1024; // Exactly 6 MB

interface DbPatientRow {
  id: string;
  org_id: string;
  mrn: string;
  full_name: string;
  dob: string;
  sex: 'M' | 'F' | 'Other';
}

interface DbExaminationRow {
  id: string;
  org_id: string;
  patient_id: string;
  accession_number: string;
  exam_type: string;
  priority: PriorityLevel;
  clinical_indication: string;
  phase: StudyPhase;
  upload_status: 'uploading' | 'ready';
  created_at: string;
  patients: DbPatientRow | DbPatientRow[] | null;
}

interface DbStudyFileRow {
  id: string;
  org_id: string;
  exam_id: string;
  storage_path: string;
  original_name: string;
  size_bytes: number;
}

interface DbReportRow {
  id: string;
  org_id: string;
  exam_id: string;
  version: number;
  content: unknown;
  submitted_by: string | null;
  submitted_at: string;
}

interface CreateExaminationRpcRow {
  exam_id: string;
  mrn: string;
  accession_number: string;
  org_id: string;
}

export interface CreateExaminationPayload {
  fullName: string;
  dob: string;
  sex: 'M' | 'F' | 'Other';
  priority: PriorityLevel;
  clinicalIndication: string;
  uploadBlob: Blob;
  originalName: string;
}

export interface UploadProgressInfo {
  stage: 'creating' | 'uploading' | 'registering' | 'finalizing';
  percentage: number;
  bytesSent?: number;
  bytesTotal?: number;
}

export interface LatestReportSummary {
  id: string;
  version: number;
  submittedBy: string | null;
  submitterName: string;
  submittedAt: string;
}

function computeAgeFromDob(dob: string): number {
  if (!dob) return 0;
  const birth = new Date(dob);
  if (Number.isNaN(birth.getTime())) return 0;
  const now = new Date();
  let age = now.getFullYear() - birth.getFullYear();
  const mDiff = now.getMonth() - birth.getMonth();
  if (mDiff < 0 || (mDiff === 0 && now.getDate() < birth.getDate())) {
    age -= 1;
  }
  return Math.max(0, age);
}

function normalizePatient(
  raw: DbPatientRow | DbPatientRow[] | null
): DbPatientRow | null {
  if (!raw) return null;
  return Array.isArray(raw) ? raw[0] ?? null : raw;
}

export function extractReportContentFields(
  rawContent: unknown,
  fallbackIndication: string
): ReportFields & { templateId?: string } {
  if (rawContent && typeof rawContent === 'object') {
    const rec = rawContent as Record<string, unknown>;
    return {
      findings: typeof rec.findings === 'string' ? rec.findings : '',
      impression: typeof rec.impression === 'string' ? rec.impression : '',
      comparison:
        typeof rec.comparison === 'string' && rec.comparison.trim()
          ? rec.comparison
          : 'None Available',
      technique: typeof rec.technique === 'string' ? rec.technique : '',
      clinicalIndication:
        typeof rec.clinicalIndication === 'string' && rec.clinicalIndication.trim()
          ? rec.clinicalIndication
          : fallbackIndication,
      templateId:
        typeof rec.templateId === 'string' ? rec.templateId : undefined,
    };
  }
  return {
    findings: '',
    impression: '',
    comparison: 'None Available',
    technique: '',
    clinicalIndication: fallbackIndication,
  };
}

async function fetchSubmitterNames(
  submitterIds: string[]
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const unique = Array.from(new Set(submitterIds.filter(Boolean)));
  if (unique.length === 0) return map;

  const { data } = await supabase
    .from('profiles')
    .select('id, full_name')
    .in('id', unique);

  if (Array.isArray(data)) {
    for (const row of data as Array<{ id: string; full_name: string }>) {
      if (row.id && row.full_name) {
        map.set(row.id, row.full_name);
      }
    }
  }
  return map;
}

function mapExamToRecord(
  row: DbExaminationRow,
  studyFileRow: DbStudyFileRow | undefined,
  reportRows: DbReportRow[],
  submitterNames: Map<string, string>
): ExaminationRecord | null {
  const patient = normalizePatient(row.patients);
  if (!patient) return null;

  const sortedReports = [...reportRows].sort((a, b) => b.version - a.version);
  const submittedReports: SubmittedReportRecord[] = sortedReports.map((rep) => {
    const submitterName =
      (rep.submitted_by ? submitterNames.get(rep.submitted_by) : undefined) ||
      'Radiologist';
    return {
      id: rep.id,
      version: rep.version,
      content: extractReportContentFields(rep.content, row.clinical_indication),
      submittedBy: rep.submitted_by,
      submitterName,
      submittedAt: rep.submitted_at,
    };
  });

  const latestReport = submittedReports[0] ?? null;

  const studyFile: DbStudyFileMeta | null = studyFileRow
    ? {
        id: studyFileRow.id,
        storagePath: studyFileRow.storage_path,
        originalName: studyFileRow.original_name,
        sizeBytes: studyFileRow.size_bytes,
      }
    : null;

  const currentFields: ReportFields = latestReport
    ? {
        findings: latestReport.content.findings,
        impression: latestReport.content.impression,
        comparison: latestReport.content.comparison || 'None Available',
        technique: latestReport.content.technique,
        clinicalIndication:
          latestReport.content.clinicalIndication || row.clinical_indication,
      }
    : {
        findings: '',
        impression: '',
        comparison: 'None Available',
        technique: '',
        clinicalIndication: row.clinical_indication,
      };

  const versions = submittedReports.map((rep) => ({
    versionNumber: rep.version,
    createdAt: rep.submittedAt,
    createdBy: rep.submitterName,
    phase: 'Done' as const,
    fields: {
      findings: rep.content.findings,
      impression: rep.content.impression,
      comparison: rep.content.comparison || 'None Available',
      technique: rep.content.technique,
      clinicalIndication:
        rep.content.clinicalIndication || row.clinical_indication,
    },
    approvedAt: rep.submittedAt,
    approvedBy: rep.submitterName,
  }));

  return {
    id: row.id,
    orgId: row.org_id,
    patientDbId: patient.id,
    patientName: patient.full_name,
    patientId: patient.mrn,
    dob: patient.dob,
    age: computeAgeFromDob(patient.dob),
    sex: patient.sex,
    accessionNumber: row.accession_number,
    examinationType: 'CT Abdomen Pelvis',
    modality: 'CT',
    examDateTime: row.created_at,
    assignedRadiologist: latestReport?.submitterName ?? 'Unassigned',
    clinicalIndication: row.clinical_indication,
    studyDescription: studyFile?.originalName || row.exam_type || 'CT Abdomen Pelvis',
    institutionName: '',
    phase: row.phase,
    priority: row.priority,
    uploadStatus: row.upload_status,
    startedAt: row.phase === 'Requested' ? undefined : row.created_at,
    completedAt: latestReport?.submittedAt,
    studyFile,
    latestSubmittedReport: latestReport,
    submittedReports,
    series: [],
    templateId:
      latestReport?.content.templateId || 'tpl-standard-structured',
    currentFields,
    fieldOrigin: latestReport
      ? {
          findings: 'physician-reviewed',
          impression: 'physician-reviewed',
          comparison: 'physician-reviewed',
          technique: 'physician-reviewed',
          clinicalIndication: 'physician-reviewed',
        }
      : {
          comparison: 'manual',
          clinicalIndication: 'manual',
        },
    lastSavedAt: latestReport?.submittedAt ?? row.created_at,
    versions,
    activeVersionNumber: latestReport?.version ?? 0,
  };
}

export async function fetchReadyExaminations(): Promise<ExaminationRecord[]> {
  const { data: examRows, error: examError } = await supabase
    .from('examinations')
    .select(
      'id, org_id, patient_id, accession_number, exam_type, priority, clinical_indication, phase, upload_status, created_at, patients!inner(id, org_id, mrn, full_name, dob, sex)'
    )
    .eq('upload_status', 'ready')
    .order('created_at', { ascending: false });

  if (examError) {
    throw new Error(examError.message);
  }

  const rows = (examRows as unknown as DbExaminationRow[]) ?? [];
  if (rows.length === 0) return [];

  const examIds = rows.map((r) => r.id);

  const [filesRes, reportsRes] = await Promise.all([
    supabase
      .from('study_files')
      .select('id, org_id, exam_id, storage_path, original_name, size_bytes')
      .in('exam_id', examIds),
    supabase
      .from('reports')
      .select('id, org_id, exam_id, version, content, submitted_by, submitted_at')
      .in('exam_id', examIds)
      .order('version', { ascending: false }),
  ]);

  if (filesRes.error) {
    throw new Error(filesRes.error.message);
  }
  if (reportsRes.error) {
    throw new Error(reportsRes.error.message);
  }

  const fileByExam = new Map<string, DbStudyFileRow>();
  for (const f of (filesRes.data as DbStudyFileRow[]) ?? []) {
    if (!fileByExam.has(f.exam_id)) {
      fileByExam.set(f.exam_id, f);
    }
  }

  const reportRows = (reportsRes.data as DbReportRow[]) ?? [];
  const submitterIds = reportRows
    .map((r) => r.submitted_by)
    .filter((id): id is string => Boolean(id));
  const submitterNames = await fetchSubmitterNames(submitterIds);

  const reportsByExam = new Map<string, DbReportRow[]>();
  for (const rep of reportRows) {
    const existing = reportsByExam.get(rep.exam_id);
    if (existing) {
      existing.push(rep);
    } else {
      reportsByExam.set(rep.exam_id, [rep]);
    }
  }

  const mapped: ExaminationRecord[] = [];
  for (const row of rows) {
    const record = mapExamToRecord(
      row,
      fileByExam.get(row.id),
      reportsByExam.get(row.id) ?? [],
      submitterNames
    );
    if (record) mapped.push(record);
  }

  return mapped;
}

export async function fetchExaminationDetail(
  examId: string
): Promise<ExaminationRecord | null> {
  const { data: examRow, error: examError } = await supabase
    .from('examinations')
    .select(
      'id, org_id, patient_id, accession_number, exam_type, priority, clinical_indication, phase, upload_status, created_at, patients!inner(id, org_id, mrn, full_name, dob, sex)'
    )
    .eq('id', examId)
    .eq('upload_status', 'ready')
    .maybeSingle();

  if (examError) {
    throw new Error(examError.message);
  }
  if (!examRow) {
    return null;
  }

  const [fileRes, reportsRes] = await Promise.all([
    supabase
      .from('study_files')
      .select('id, org_id, exam_id, storage_path, original_name, size_bytes')
      .eq('exam_id', examId)
      .limit(1)
      .maybeSingle(),
    supabase
      .from('reports')
      .select('id, org_id, exam_id, version, content, submitted_by, submitted_at')
      .eq('exam_id', examId)
      .order('version', { ascending: false }),
  ]);

  if (fileRes.error) {
    throw new Error(fileRes.error.message);
  }
  if (reportsRes.error) {
    throw new Error(reportsRes.error.message);
  }

  const reportRows = (reportsRes.data as DbReportRow[]) ?? [];
  const submitterIds = reportRows
    .map((r) => r.submitted_by)
    .filter((id): id is string => Boolean(id));
  const submitterNames = await fetchSubmitterNames(submitterIds);

  return mapExamToRecord(
    examRow as unknown as DbExaminationRow,
    (fileRes.data as DbStudyFileRow | null) ?? undefined,
    reportRows,
    submitterNames
  );
}

export async function markExaminationInProgressIfRequested(
  examId: string
): Promise<boolean> {
  const { data, error } = await supabase
    .from('examinations')
    .update({ phase: 'In Progress' })
    .eq('id', examId)
    .eq('phase', 'Requested')
    .select('id');

  if (error) {
    throw new Error(error.message);
  }

  return Array.isArray(data) && data.length > 0;
}

export async function fetchLatestReportSummary(
  examId: string
): Promise<LatestReportSummary | null> {
  const { data, error } = await supabase
    .from('reports')
    .select('id, version, submitted_by, submitted_at')
    .eq('exam_id', examId)
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!data) return null;

  const row = data as {
    id: string;
    version: number;
    submitted_by: string | null;
    submitted_at: string;
  };

  let submitterName = 'Radiologist';
  if (row.submitted_by) {
    const names = await fetchSubmitterNames([row.submitted_by]);
    submitterName = names.get(row.submitted_by) || 'Radiologist';
  }

  return {
    id: row.id,
    version: row.version,
    submittedBy: row.submitted_by,
    submitterName,
    submittedAt: row.submitted_at,
  };
}

function runTusResumableUpload(
  blob: Blob,
  objectPath: string,
  accessToken: string,
  onProgress?: (bytesSent: number, bytesTotal: number) => void
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const upload = new tus.Upload(blob, {
      endpoint: TUS_RESUMABLE_ENDPOINT,
      retryDelays: [0, 2000, 5000],
      headers: {
        authorization: `Bearer ${accessToken}`,
        apikey: SUPABASE_PUBLISHABLE_KEY,
      },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      chunkSize: TUS_CHUNK_SIZE_BYTES,
      metadata: {
        bucketName: STUDY_BUCKET,
        objectName: objectPath,
        contentType: 'application/gzip',
      },
      onError: (err) => {
        reject(err instanceof Error ? err : new Error(String(err)));
      },
      onProgress: (bytesSent, bytesTotal) => {
        onProgress?.(bytesSent, bytesTotal);
      },
      onSuccess: () => {
        resolve();
      },
    });

    upload.start();
  });
}

export async function createExaminationWithUpload(
  payload: CreateExaminationPayload,
  onProgress?: (info: UploadProgressInfo) => void
): Promise<CreateExaminationRpcRow> {
  if (payload.uploadBlob.size > MAX_STUDY_UPLOAD_BYTES) {
    throw new Error('Study file exceeds the 50 MB upload limit.');
  }

  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();

  if (sessionError || !session?.access_token) {
    throw new Error('Your session has expired. Please sign in again.');
  }

  onProgress?.({ stage: 'creating', percentage: 0 });

  const { data: rpcData, error: rpcError } = await supabase.rpc(
    'create_examination',
    {
      p_full_name: payload.fullName.trim(),
      p_dob: payload.dob,
      p_sex: payload.sex,
      p_priority: payload.priority,
      p_indication: payload.clinicalIndication.trim(),
    }
  );

  if (rpcError) {
    throw new Error(rpcError.message);
  }

  const createdRow: CreateExaminationRpcRow | undefined = Array.isArray(rpcData)
    ? (rpcData[0] as CreateExaminationRpcRow | undefined)
    : (rpcData as CreateExaminationRpcRow | null) ?? undefined;

  if (!createdRow?.exam_id || !createdRow?.org_id) {
    throw new Error('Examination creation did not return valid identifiers.');
  }

  const objectPath = `${createdRow.org_id}/${createdRow.exam_id}/study.nii.gz`;
  let uploadStarted = false;

  try {
    uploadStarted = true;
    onProgress?.({
      stage: 'uploading',
      percentage: 0,
      bytesSent: 0,
      bytesTotal: payload.uploadBlob.size,
    });

    await runTusResumableUpload(
      payload.uploadBlob,
      objectPath,
      session.access_token,
      (bytesSent, bytesTotal) => {
        const pct =
          bytesTotal > 0 ? Math.min(99, Math.round((bytesSent / bytesTotal) * 100)) : 0;
        onProgress?.({
          stage: 'uploading',
          percentage: pct,
          bytesSent,
          bytesTotal,
        });
      }
    );

    onProgress?.({ stage: 'registering', percentage: 99 });

    const { error: fileInsertError } = await supabase.from('study_files').insert({
      org_id: createdRow.org_id,
      exam_id: createdRow.exam_id,
      storage_path: objectPath,
      original_name: payload.originalName,
      size_bytes: payload.uploadBlob.size,
    });

    if (fileInsertError) {
      throw new Error(fileInsertError.message);
    }

    onProgress?.({ stage: 'finalizing', percentage: 100 });

    const { error: readyError } = await supabase
      .from('examinations')
      .update({ upload_status: 'ready' })
      .eq('id', createdRow.exam_id);

    if (readyError) {
      throw new Error(readyError.message);
    }

    return createdRow;
  } catch (err) {
    if (uploadStarted) {
      try {
        await supabase.storage.from(STUDY_BUCKET).remove([objectPath]);
      } catch {
        // Best-effort object cleanup
      }
    }
    try {
      await supabase.rpc('delete_examination', {
        p_exam_id: createdRow.exam_id,
      });
    } catch {
      // Best-effort DB cleanup
    }

    throw err instanceof Error
      ? err
      : new Error('Failed to upload study and create examination.');
  }
}

export async function deleteExaminationAndStudyFiles(
  examId: string
): Promise<void> {
  const { data: fileRows, error: filesQueryError } = await supabase
    .from('study_files')
    .select('storage_path')
    .eq('exam_id', examId);

  if (filesQueryError) {
    throw new Error(filesQueryError.message);
  }

  const paths = ((fileRows as Array<{ storage_path: string }>) ?? [])
    .map((r) => r.storage_path)
    .filter(Boolean);

  if (paths.length > 0) {
    const { error: removeError } = await supabase.storage
      .from(STUDY_BUCKET)
      .remove(paths);

    if (removeError) {
      throw new Error(
        removeError.message || 'Failed to delete study file(s) from storage.'
      );
    }
  }

  const { error: rpcError } = await supabase.rpc('delete_examination', {
    p_exam_id: examId,
  });

  if (rpcError) {
    throw new Error(rpcError.message);
  }
}

export async function submitExaminationReport(
  examId: string,
  content: Record<string, unknown>
): Promise<number> {
  const { data, error } = await supabase.rpc('submit_report', {
    p_exam_id: examId,
    p_content: content,
  });

  if (error) {
    throw new Error(error.message);
  }

  const ver = typeof data === 'number' ? data : Number(data);
  if (!Number.isFinite(ver) || ver <= 0) {
    throw new Error('Report submitted, but version number was not returned.');
  }
  return ver;
}

export function subscribeToExaminationsRealtime(
  orgId: string,
  onChange: () => void
): () => void {
  const channel = supabase
    .channel(`octray-examinations-${orgId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'examinations',
        filter: `org_id=eq.${orgId}`,
      },
      () => {
        onChange();
      }
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
