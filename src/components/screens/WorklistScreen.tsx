import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpDown,
  CheckCircle2,
  FileUp,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  ExaminationRecord,
  OctraySettings,
  PriorityLevel,
  StudyPhase,
} from '../../types/octray';
import {
  createExaminationWithUpload,
  UploadProgressInfo,
} from '../../services/examinations';
import {
  formatFileSize,
  MAX_STUDY_UPLOAD_BYTES,
  PreparedStudyVolume,
  prepareStudyVolumesFromFiles,
} from '../../services/studyUploadConverter';
import { formatClinicalDateTime } from '../../services/pdfGenerator';
import { PriorityIndicator, StudyPhaseIndicator } from '../common/StatusBadge';
import { ConfirmDialog } from '../common/ConfirmDialog';

interface WorklistScreenProps {
  examinations: ExaminationRecord[];
  loading: boolean;
  error: string | null;
  settings: OctraySettings;
  onRetryLoad: () => void;
  onOpenExam: (examId: string) => void;
  onExaminationCreated: () => Promise<void>;
  onDeleteExamination: (examId: string) => Promise<void>;
  onNotify: (
    title: string,
    description?: string,
    tone?: 'success' | 'info' | 'warning' | 'error'
  ) => void;
}

const FIXED_EXAMINATION_TYPE = 'CT Abdomen Pelvis' as const;

const PRIORITY_RANK: Record<PriorityLevel, number> = {
  STAT: 3,
  Urgent: 2,
  Routine: 1,
};

export const WorklistScreen: React.FC<WorklistScreenProps> = ({
  examinations,
  loading,
  error,
  settings,
  onRetryLoad,
  onOpenExam,
  onExaminationCreated,
  onDeleteExamination,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [examTypeFilter, setExamTypeFilter] = useState<string>('ALL');
  const [phaseFilter, setPhaseFilter] = useState<string>('ALL');
  const [radiologistFilter, setRadiologistFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'date' | 'priority'>('priority');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ExaminationRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // New Examination form state
  const [newPatientName, setNewPatientName] = useState('');
  const [newDob, setNewDob] = useState('1975-05-14');
  const [newSex, setNewSex] = useState<'M' | 'F' | 'Other'>('F');
  const [newPriority, setNewPriority] = useState<PriorityLevel>('Urgent');
  const [newIndication, setNewIndication] = useState('');
  const [formError, setFormError] = useState('');

  // Study file conversion & volume selection state
  const [preparedVolumes, setPreparedVolumes] = useState<PreparedStudyVolume[]>([]);
  const [selectedVolumeId, setSelectedVolumeId] = useState<string>('');
  const [isParsingUpload, setIsParsingUpload] = useState(false);
  const [parsingStatus, setParsingStatus] = useState('');
  const [uploadError, setUploadError] = useState('');

  // Upload & creation progress state (blocks double submission)
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadProgressInfo | null>(
    null
  );
  const submitLockRef = useRef(false);

  const selectedVolume = useMemo(
    () => preparedVolumes.find((v) => v.id === selectedVolumeId) ?? null,
    [preparedVolumes, selectedVolumeId]
  );

  // Calculated summary indicators from fetched database examinations
  const summaryCounts = useMemo(() => {
    let requested = 0;
    let inProgress = 0;
    let done = 0;

    for (const exam of examinations) {
      if (exam.phase === 'Requested') requested++;
      else if (exam.phase === 'In Progress') inProgress++;
      else if (exam.phase === 'Done') done++;
    }

    return { requested, inProgress, done };
  }, [examinations]);

  const radiologistOptions = useMemo(() => {
    const set = new Set(examinations.map((e) => e.assignedRadiologist));
    return Array.from(set);
  }, [examinations]);

  const examTypeOptions = useMemo(() => {
    const set = new Set(examinations.map((e) => e.examinationType));
    return Array.from(set);
  }, [examinations]);

  const filteredExams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return examinations
      .filter((exam) => {
        if (
          q &&
          !exam.patientName.toLowerCase().includes(q) &&
          !exam.patientId.toLowerCase().includes(q) &&
          !exam.accessionNumber.toLowerCase().includes(q)
        ) {
          return false;
        }
        if (examTypeFilter !== 'ALL' && exam.examinationType !== examTypeFilter) {
          return false;
        }
        if (phaseFilter !== 'ALL' && exam.phase !== phaseFilter) {
          return false;
        }
        if (
          radiologistFilter !== 'ALL' &&
          exam.assignedRadiologist !== radiologistFilter
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const dir = sortDir === 'asc' ? 1 : -1;
        if (sortBy === 'priority') {
          const diff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
          if (diff !== 0) return diff * dir;
        }
        return (
          (new Date(a.examDateTime).getTime() -
            new Date(b.examDateTime).getTime()) *
          dir
        );
      });
  }, [
    examinations,
    searchQuery,
    examTypeFilter,
    phaseFilter,
    radiologistFilter,
    sortBy,
    sortDir,
  ]);

  const toggleSort = (field: 'date' | 'priority') => {
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir('desc');
    }
  };

  const handleOpenCreateModal = () => {
    setNewPatientName('');
    setNewDob('1975-05-14');
    setNewSex('F');
    setNewPriority('Urgent');
    setNewIndication('');
    setFormError('');
    setPreparedVolumes([]);
    setSelectedVolumeId('');
    setUploadError('');
    setParsingStatus('');
    setIsParsingUpload(false);
    setIsSubmitting(false);
    setUploadProgress(null);
    submitLockRef.current = false;
    setCreateModalOpen(true);
  };

  const handleCloseCreateModal = () => {
    if (isSubmitting) return;
    setPreparedVolumes([]);
    setSelectedVolumeId('');
    setCreateModalOpen(false);
  };

  const handleImagingFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || isSubmitting) return;
    setIsParsingUpload(true);
    setUploadError('');
    setFormError('');
    setParsingStatus('Inspecting selected files...');
    try {
      const candidates = await prepareStudyVolumesFromFiles(fileList, (msg) => {
        setParsingStatus(msg);
      });
      setPreparedVolumes(candidates);
      if (candidates.length === 1) {
        setSelectedVolumeId(candidates[0].id);
      } else {
        // Pre-select the first candidate under 50 MB if multiple volumes exist, letting user choose
        const firstValid =
          candidates.find((c) => c.sizeBytes <= MAX_STUDY_UPLOAD_BYTES) ??
          candidates[0];
        setSelectedVolumeId(firstValid?.id ?? '');
      }
    } catch (err) {
      setPreparedVolumes([]);
      setSelectedVolumeId('');
      setUploadError(
        err instanceof Error
          ? err.message
          : 'Unable to prepare the selected DICOM or NIfTI file(s).'
      );
    } finally {
      setIsParsingUpload(false);
      setParsingStatus('');
    }
  };

  const handleClearUploadedStudy = () => {
    if (isSubmitting) return;
    setPreparedVolumes([]);
    setSelectedVolumeId('');
    setUploadError('');
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current || isSubmitting || isParsingUpload) return;

    setFormError('');

    if (!selectedVolume) {
      setFormError('Please upload and select a DICOM or NIfTI imaging volume.');
      return;
    }

    if (selectedVolume.sizeBytes > MAX_STUDY_UPLOAD_BYTES) {
      setFormError(
        `Selected volume "${selectedVolume.originalName}" (${formatFileSize(
          selectedVolume.sizeBytes
        )}) exceeds the 50 MB upload limit.`
      );
      return;
    }

    if (!newPatientName.trim() || !newDob || !newIndication.trim()) {
      setFormError(
        'Please enter patient name, date of birth, and clinical indication.'
      );
      return;
    }

    submitLockRef.current = true;
    setIsSubmitting(true);
    setUploadProgress({ stage: 'creating', percentage: 0 });

    try {
      const created = await createExaminationWithUpload(
        {
          fullName: newPatientName.trim(),
          dob: newDob,
          sex: newSex,
          priority: newPriority,
          clinicalIndication: newIndication.trim(),
          uploadBlob: selectedVolume.gzipBlob,
          originalName: selectedVolume.originalName,
        },
        (progress) => {
          setUploadProgress(progress);
        }
      );

      await onExaminationCreated();
      onNotify(
        'Examination created',
        `${newPatientName.trim()} (${created.mrn}) · ${created.accession_number}`,
        'success'
      );
      setPreparedVolumes([]);
      setSelectedVolumeId('');
      setCreateModalOpen(false);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to create examination and upload study.';
      setFormError(msg);
      onNotify('Examination creation failed', msg, 'error');
    } finally {
      submitLockRef.current = false;
      setIsSubmitting(false);
      setUploadProgress(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await onDeleteExamination(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to delete examination.';
      setDeleteError(msg);
    } finally {
      setIsDeleting(false);
    }
  };

  const resetFilters = () => {
    setSearchQuery('');
    setExamTypeFilter('ALL');
    setPhaseFilter('ALL');
    setRadiologistFilter('ALL');
  };

  const hasActiveFilters = Boolean(
    searchQuery ||
      examTypeFilter !== 'ALL' ||
      phaseFilter !== 'ALL' ||
      radiologistFilter !== 'ALL'
  );

  const stageLabel =
    uploadProgress?.stage === 'creating'
      ? 'Creating examination record...'
      : uploadProgress?.stage === 'uploading'
      ? `Uploading study.nii.gz (${uploadProgress.percentage}%)...`
      : uploadProgress?.stage === 'registering'
      ? 'Registering study metadata...'
      : uploadProgress?.stage === 'finalizing'
      ? 'Finalizing examination...'
      : '';

  return (
    <div className="p-6 space-y-6 max-w-[1440px] mx-auto">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#17212D]">
            Worklist
          </h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Manage and review radiology examinations for your institution
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenCreateModal}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#115E59] transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>New examination</span>
        </button>
      </div>

      {/* Summary Indicators: Requested Studies, In Progress Studies, Done Studies */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() =>
            setPhaseFilter((prev) => (prev === 'Requested' ? 'ALL' : 'Requested'))
          }
          className={`text-left rounded-lg border bg-white px-4 py-3.5 transition-colors ${
            phaseFilter === 'Requested'
              ? 'border-[#0F766E] ring-1 ring-[#0F766E]/20'
              : 'border-[#DCE2EA] hover:border-[#94A3B8]'
          }`}
        >
          <p className="text-xs font-medium text-[#64748B]">Requested Studies</p>
          <p className="mt-1.5 text-2xl font-bold text-[#17212D] tabular-nums">
            {summaryCounts.requested}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            setPhaseFilter((prev) =>
              prev === 'In Progress' ? 'ALL' : 'In Progress'
            )
          }
          className={`text-left rounded-lg border bg-white px-4 py-3.5 transition-colors ${
            phaseFilter === 'In Progress'
              ? 'border-[#0F766E] ring-1 ring-[#0F766E]/20'
              : 'border-[#DCE2EA] hover:border-[#94A3B8]'
          }`}
        >
          <p className="text-xs font-medium text-[#64748B]">In Progress Studies</p>
          <p className="mt-1.5 text-2xl font-bold text-[#B45309] tabular-nums">
            {summaryCounts.inProgress}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            setPhaseFilter((prev) => (prev === 'Done' ? 'ALL' : 'Done'))
          }
          className={`text-left rounded-lg border bg-white px-4 py-3.5 transition-colors ${
            phaseFilter === 'Done'
              ? 'border-[#0F766E] ring-1 ring-[#0F766E]/20'
              : 'border-[#DCE2EA] hover:border-[#94A3B8]'
          }`}
        >
          <p className="text-xs font-medium text-[#64748B]">Done Studies</p>
          <p className="mt-1.5 text-2xl font-bold text-[#15803D] tabular-nums">
            {summaryCounts.done}
          </p>
        </button>
      </div>

      {/* Search & Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#DCE2EA] bg-white p-3.5">
        <div className="relative flex-1 min-w-[240px]">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#64748B]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search patient ID (MRN), patient name, or accession..."
            className="w-full rounded-lg border border-[#DCE2EA] bg-[#F8FAFC] pl-9 pr-3 py-2 text-sm text-[#17212D] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:bg-white focus:outline-none"
          />
        </div>

        <select
          value={examTypeFilter}
          onChange={(e) => setExamTypeFilter(e.target.value)}
          aria-label="Filter by examination type"
          className="rounded-lg border border-[#DCE2EA] bg-white px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
        >
          <option value="ALL">All examination types</option>
          {examTypeOptions.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>

        <select
          value={phaseFilter}
          onChange={(e) => setPhaseFilter(e.target.value)}
          aria-label="Filter by study phase"
          className="rounded-lg border border-[#DCE2EA] bg-white px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
        >
          <option value="ALL">All study phases</option>
          {(['Requested', 'In Progress', 'Done'] as StudyPhase[]).map((ph) => (
            <option key={ph} value={ph}>
              {ph}
            </option>
          ))}
        </select>

        <select
          value={radiologistFilter}
          onChange={(e) => setRadiologistFilter(e.target.value)}
          aria-label="Filter by assigned radiologist"
          className="rounded-lg border border-[#DCE2EA] bg-white px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
        >
          <option value="ALL">All radiologists</option>
          {radiologistOptions.map((rad) => (
            <option key={rad} value={rad}>
              {rad}
            </option>
          ))}
        </select>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs font-medium text-[#0F766E] hover:underline px-2 py-1 whitespace-nowrap"
          >
            Clear filters
          </button>
        )}
      </div>

      {/* Error State Banner */}
      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={onRetryLoad}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#FECACA] bg-white px-3 py-1.5 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEE2E2]"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Examination Table (Patient ID before Patient Name, Study Phase) */}
      <div className="rounded-lg border border-[#DCE2EA] bg-white overflow-hidden">
        {loading && examinations.length === 0 ? (
          <div className="px-6 py-16 text-center space-y-2.5">
            <Loader2
              className="w-6 h-6 animate-spin text-[#0F766E] mx-auto"
              aria-hidden="true"
            />
            <p className="text-sm font-semibold text-[#17212D]">
              Loading examinations...
            </p>
            <p className="text-xs text-[#64748B]">
              Fetching ready studies for your institution.
            </p>
          </div>
        ) : examinations.length === 0 ? (
          <div className="px-6 py-16 text-center space-y-3">
            <p className="text-sm font-semibold text-[#17212D]">
              No examinations on the worklist yet
            </p>
            <p className="text-xs text-[#64748B] max-w-md mx-auto">
              Create a new examination and upload a DICOM series or NIfTI (.nii /
              .nii.gz) volume to begin reporting.
            </p>
            <button
              type="button"
              onClick={handleOpenCreateModal}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#115E59] transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>New examination</span>
            </button>
          </div>
        ) : filteredExams.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-[#17212D]">
              No examinations match the current filters
            </p>
            <p className="mt-1 text-xs text-[#64748B]">
              Adjust your search terms or filter selections to view studies.
            </p>
            <button
              type="button"
              onClick={resetFilters}
              className="mt-4 rounded-lg border border-[#DCE2EA] bg-white px-4 py-2 text-xs font-medium text-[#17212D] hover:bg-[#F4F6F9]"
            >
              Reset filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-[#DCE2EA] bg-[#F8FAFC] text-[12px] font-semibold text-[#64748B]">
                  <th className="px-4 py-3 whitespace-nowrap">Patient ID</th>
                  <th className="px-4 py-3 whitespace-nowrap">Patient name</th>
                  <th className="px-4 py-3 whitespace-nowrap">Examination</th>
                  <th className="px-4 py-3 whitespace-nowrap">Modality</th>
                  <th className="px-4 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('date')}
                      className="inline-flex items-center gap-1 hover:text-[#17212D]"
                    >
                      <span>Exam date & time</span>
                      <ArrowUpDown className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="px-4 py-3 whitespace-nowrap">Radiologist</th>
                  <th className="px-4 py-3 whitespace-nowrap">Study phase</th>
                  <th className="px-4 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('priority')}
                      className="inline-flex items-center gap-1 hover:text-[#17212D]"
                    >
                      <span>Priority</span>
                      <ArrowUpDown className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE2EA] text-[13px]">
                {filteredExams.map((exam) => {
                  const rowPad = settings.compactTableRows ? 'py-2' : 'py-3';
                  return (
                    <tr
                      key={exam.id}
                      onClick={() => onOpenExam(exam.id)}
                      className="hover:bg-[#F8FAFC] transition-colors cursor-pointer group"
                    >
                      <td
                        className={`px-4 ${rowPad} font-mono text-xs text-[#64748B] tabular-nums whitespace-nowrap`}
                      >
                        {exam.patientId}
                      </td>
                      <td
                        className={`px-4 ${rowPad} font-semibold text-[#17212D] whitespace-nowrap`}
                      >
                        {exam.patientName}
                      </td>
                      <td
                        className={`px-4 ${rowPad} text-[#17212D] max-w-[230px] truncate`}
                      >
                        {exam.examinationType}
                      </td>
                      <td
                        className={`px-4 ${rowPad} font-mono text-xs font-medium text-[#17212D] whitespace-nowrap`}
                      >
                        {exam.modality}
                      </td>
                      <td
                        className={`px-4 ${rowPad} font-mono text-xs text-[#64748B] tabular-nums whitespace-nowrap`}
                      >
                        {formatClinicalDateTime(exam.examDateTime)}
                      </td>
                      <td
                        className={`px-4 ${rowPad} text-[#64748B] whitespace-nowrap`}
                      >
                        {exam.assignedRadiologist}
                      </td>
                      <td className={`px-4 ${rowPad} whitespace-nowrap`}>
                        <StudyPhaseIndicator phase={exam.phase} />
                      </td>
                      <td className={`px-4 ${rowPad} whitespace-nowrap`}>
                        <PriorityIndicator priority={exam.priority} />
                      </td>
                      <td
                        className={`px-4 ${rowPad} text-right whitespace-nowrap`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenExam(exam.id)}
                            className="rounded-md border border-[#DCE2EA] bg-white px-3 py-1.5 text-xs font-medium text-[#0F766E] hover:border-[#0F766E] hover:bg-[#0F766E] hover:text-white transition-colors"
                          >
                            {exam.phase === 'Done' ? 'View' : 'Report'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget(exam);
                            }}
                            className="rounded-md p-1.5 text-[#64748B] hover:bg-[#FEE2E2] hover:text-[#B91C1C] transition-colors"
                            aria-label={`Delete examination for ${exam.patientName}`}
                            title="Delete examination"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* New Examination Modal */}
      {createModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1722]/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-exam-title"
        >
          <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-lg border border-[#DCE2EA] bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#DCE2EA] px-5 py-4 shrink-0">
              <div>
                <h2
                  id="new-exam-title"
                  className="text-base font-semibold text-[#17212D]"
                >
                  New Examination
                </h2>
                <p className="text-xs text-[#64748B]">
                  Upload a .nii / .nii.gz volume or a DICOM series (max 50 MB
                  compressed) and enter patient details.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseCreateModal}
                disabled={isSubmitting}
                className="rounded p-1.5 text-[#64748B] hover:bg-[#F4F6F9] hover:text-[#17212D] disabled:opacity-40"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleCreateSubmit(e)}
              className="p-5 space-y-4 overflow-y-auto clinical-scroll"
            >
              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs text-[#B91C1C]"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Study Upload Zone */}
              <div className="space-y-2">
                <label className="block text-xs font-medium text-[#17212D]">
                  Study Upload (.nii, .nii.gz, or DICOM series){' '}
                  <span className="text-[#B91C1C]">*</span>
                </label>

                {preparedVolumes.length === 0 ? (
                  <label
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      void handleImagingFilesSelected(e.dataTransfer.files);
                    }}
                    className={`flex flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-4 text-center transition-colors ${
                      isSubmitting || isParsingUpload
                        ? 'opacity-60 cursor-wait'
                        : 'cursor-pointer hover:border-[#0F766E] hover:bg-[#F0FDFA]/50'
                    }`}
                  >
                    {isParsingUpload ? (
                      <Loader2
                        className="w-5 h-5 text-[#0F766E] animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <FileUp
                        className="w-5 h-5 text-[#0F766E]"
                        aria-hidden="true"
                      />
                    )}
                    <span className="text-xs font-medium text-[#17212D]">
                      {isParsingUpload
                        ? parsingStatus || 'Preparing imaging study...'
                        : 'Click to browse or drop a .nii/.nii.gz file or DICOM series'}
                    </span>
                    <span className="text-[11px] text-[#64748B]">
                      DICOM series are converted to .nii.gz in your browser · Max
                      50 MB
                    </span>
                    <input
                      type="file"
                      accept=".dcm,.dicom,.nii,.nii.gz,.gz"
                      multiple
                      disabled={isParsingUpload || isSubmitting}
                      onChange={(e) => {
                        void handleImagingFilesSelected(e.target.files);
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                  </label>
                ) : preparedVolumes.length === 1 ? (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-2.5 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2
                        className="w-4 h-4 text-[#15803D] shrink-0"
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p className="font-semibold text-[#15803D] truncate">
                          {preparedVolumes[0].originalName}
                        </p>
                        <p className="text-[11px] text-[#166534] font-mono tabular-nums">
                          {preparedVolumes[0].sourceFormat} → .nii.gz ·{' '}
                          {formatFileSize(preparedVolumes[0].sizeBytes)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={handleClearUploadedStudy}
                      className="rounded border border-[#BBF7D0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#17212D] hover:bg-[#F8FAFC] disabled:opacity-50 shrink-0"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <div className="rounded-lg border border-[#DCE2EA] bg-[#F8FAFC] p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#17212D]">
                        Multiple volumes converted ({preparedVolumes.length}) —
                        select one:
                      </p>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={handleClearUploadedStudy}
                        className="rounded border border-[#DCE2EA] bg-white px-2 py-0.5 text-[11px] font-medium text-[#17212D] hover:bg-[#F4F6F9] disabled:opacity-50"
                      >
                        Change files
                      </button>
                    </div>
                    <div className="space-y-1.5 max-h-36 overflow-y-auto clinical-scroll">
                      {preparedVolumes.map((vol) => {
                        const tooLarge = vol.sizeBytes > MAX_STUDY_UPLOAD_BYTES;
                        const isSelected = selectedVolumeId === vol.id;
                        return (
                          <label
                            key={vol.id}
                            className={`flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs transition-colors ${
                              tooLarge
                                ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] opacity-80 cursor-not-allowed'
                                : isSelected
                                ? 'border-[#0F766E] bg-[#F0FDFA] text-[#17212D] cursor-pointer'
                                : 'border-[#DCE2EA] bg-white text-[#17212D] hover:border-[#94A3B8] cursor-pointer'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <input
                                type="radio"
                                name="selected-dicom-volume"
                                value={vol.id}
                                checked={isSelected}
                                disabled={tooLarge || isSubmitting}
                                onChange={() => setSelectedVolumeId(vol.id)}
                                className="accent-[#0F766E]"
                              />
                              <span className="font-medium truncate">
                                {vol.originalName}
                              </span>
                            </span>
                            <span className="font-mono text-[11px] tabular-nums shrink-0">
                              {formatFileSize(vol.sizeBytes)}
                              {tooLarge ? ' (>50 MB)' : ''}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {uploadError && (
                  <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[11px] text-[#B91C1C]">
                    {uploadError}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-[#17212D] mb-1">
                  Patient full name
                </label>
                <input
                  type="text"
                  value={newPatientName}
                  onChange={(e) => setNewPatientName(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="e.g. Eleanor Vance"
                  className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none disabled:bg-[#F8FAFC]"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#17212D] mb-1">
                    Date of birth
                  </label>
                  <input
                    type="date"
                    value={newDob}
                    onChange={(e) => setNewDob(e.target.value)}
                    disabled={isSubmitting}
                    className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none disabled:bg-[#F8FAFC]"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#17212D] mb-1">
                    Sex
                  </label>
                  <select
                    value={newSex}
                    onChange={(e) =>
                      setNewSex(e.target.value as 'M' | 'F' | 'Other')
                    }
                    disabled={isSubmitting}
                    className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none disabled:bg-[#F8FAFC]"
                  >
                    <option value="F">Female (F)</option>
                    <option value="M">Male (M)</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#17212D] mb-1">
                    Examination type
                  </label>
                  <input
                    type="text"
                    value={FIXED_EXAMINATION_TYPE}
                    readOnly
                    className="w-full rounded-lg border border-[#DCE2EA] bg-[#F8FAFC] px-3 py-2 text-sm text-[#475569] focus:outline-none cursor-default"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#17212D] mb-1">
                    Priority
                  </label>
                  <select
                    value={newPriority}
                    onChange={(e) =>
                      setNewPriority(e.target.value as PriorityLevel)
                    }
                    disabled={isSubmitting}
                    className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none disabled:bg-[#F8FAFC]"
                  >
                    <option value="STAT">STAT</option>
                    <option value="Urgent">Urgent</option>
                    <option value="Routine">Routine</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#17212D] mb-1">
                  Clinical indication
                </label>
                <textarea
                  rows={2}
                  value={newIndication}
                  onChange={(e) => setNewIndication(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="Reason for imaging study..."
                  className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none disabled:bg-[#F8FAFC]"
                  required
                />
              </div>

              {/* Resumable Upload Progress */}
              {isSubmitting && uploadProgress && (
                <div className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs font-medium text-[#1E40AF]">
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2
                        className="w-3.5 h-3.5 animate-spin"
                        aria-hidden="true"
                      />
                      <span>{stageLabel}</span>
                    </span>
                    <span className="font-mono tabular-nums">
                      {uploadProgress.percentage}%
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#DBEAFE] overflow-hidden">
                    <div
                      className="h-full bg-[#2563EB] transition-all duration-150"
                      style={{ width: `${uploadProgress.percentage}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#DCE2EA]">
                <button
                  type="button"
                  onClick={handleCloseCreateModal}
                  disabled={isSubmitting}
                  className="rounded-lg border border-[#DCE2EA] bg-white px-4 py-2 text-xs font-medium text-[#17212D] hover:bg-[#F4F6F9] disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    isParsingUpload ||
                    isSubmitting ||
                    !selectedVolume ||
                    selectedVolume.sizeBytes > MAX_STUDY_UPLOAD_BYTES
                  }
                  className="rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-medium text-white hover:bg-[#115E59] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isSubmitting ? 'Uploading...' : 'Create examination'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Examination Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete examination?"
        description={
          deleteError
            ? deleteError
            : 'This removes the study file from storage, deletes the examination and its reports from the database, and clears any local draft.'
        }
        tone="danger"
        details={
          deleteTarget
            ? [
                {
                  label: 'Patient',
                  value: `${deleteTarget.patientName} (${deleteTarget.patientId})`,
                },
                {
                  label: 'Accession',
                  value: deleteTarget.accessionNumber,
                },
                { label: 'Examination', value: deleteTarget.examinationType },
              ]
            : undefined
        }
        actions={[
          {
            label: 'Cancel',
            variant: 'secondary',
            onClick: () => {
              if (!isDeleting) {
                setDeleteError(null);
                setDeleteTarget(null);
              }
            },
          },
          {
            label: isDeleting ? 'Deleting...' : 'Delete examination',
            variant: 'danger',
            onClick: () => void handleConfirmDelete(),
          },
        ]}
        onClose={() => {
          if (!isDeleting) {
            setDeleteError(null);
            setDeleteTarget(null);
          }
        }}
      />
    </div>
  );
};
