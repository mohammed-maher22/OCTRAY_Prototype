import React, { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  FileUp,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  ExaminationRecord,
  ExaminationType,
  ModalityType,
  OctraySettings,
  PriorityLevel,
  StudyPhase,
  StudySeries,
} from '../../types/octray';
import { SERIES_BY_EXAM_TYPE } from '../../data/seedData';
import {
  deleteUploadedVolume,
  parseUploadedImagingFiles,
  ParsedUploadedStudy,
} from '../../services/imagingUploadParser';
import { formatClinicalDateTime } from '../../services/pdfGenerator';
import { PriorityIndicator, StudyPhaseIndicator } from '../common/StatusBadge';
import { ConfirmDialog } from '../common/ConfirmDialog';

interface WorklistScreenProps {
  examinations: ExaminationRecord[];
  settings: OctraySettings;
  onOpenExam: (examId: string) => void;
  onCreateDemoExam: (exam: ExaminationRecord) => void;
  onDeleteDemoExam: (examId: string) => void;
}

const EXAM_MODALITY_MAP: Record<ExaminationType, ModalityType> = {
  'Chest Radiograph (PA & Lateral)': 'XR',
  'CT Head without Contrast': 'CT',
  'MRI Knee (Right)': 'MRI',
  'CT Abdomen & Pelvis with Contrast': 'CT',
  'MRI Lumbar Spine': 'MRI',
};

const PRIORITY_RANK: Record<PriorityLevel, number> = {
  STAT: 3,
  Urgent: 2,
  Routine: 1,
};

export const WorklistScreen: React.FC<WorklistScreenProps> = ({
  examinations,
  settings,
  onOpenExam,
  onCreateDemoExam,
  onDeleteDemoExam,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [examTypeFilter, setExamTypeFilter] = useState<string>('ALL');
  const [phaseFilter, setPhaseFilter] = useState<string>('ALL');
  const [radiologistFilter, setRadiologistFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'date' | 'priority'>('priority');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ExaminationRecord | null>(null);

  // Add Demo Exam form state
  const [newPatientName, setNewPatientName] = useState('');
  const [newPatientId, setNewPatientId] = useState('');
  const [newDob, setNewDob] = useState('1975-05-14');
  const [newSex, setNewSex] = useState<'M' | 'F' | 'Other'>('F');
  const [newExamType, setNewExamType] = useState<ExaminationType>(
    'Chest Radiograph (PA & Lateral)'
  );
  const [newReferring, setNewReferring] = useState('Dr. Marcus Vance');
  const [newPriority, setNewPriority] = useState<PriorityLevel>('Urgent');
  const [newIndication, setNewIndication] = useState('');
  const [formError, setFormError] = useState('');
  const [uploadedStudy, setUploadedStudy] = useState<ParsedUploadedStudy | null>(null);
  const [isParsingUpload, setIsParsingUpload] = useState(false);
  const [uploadError, setUploadError] = useState('');

  // Calculated summary indicators from live examination data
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
          (new Date(a.examDateTime).getTime() - new Date(b.examDateTime).getTime()) * dir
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
    if (uploadedStudy) {
      deleteUploadedVolume(uploadedStudy.volumeId);
    }
    const randNum = Math.floor(100000 + Math.random() * 899999);
    setNewPatientName('');
    setNewPatientId(`MRN-${randNum}`);
    setNewDob('1975-05-14');
    setNewSex('F');
    setNewExamType('Chest Radiograph (PA & Lateral)');
    setNewReferring('Dr. Marcus Vance');
    setNewPriority('Urgent');
    setNewIndication('');
    setFormError('');
    setUploadedStudy(null);
    setUploadError('');
    setIsParsingUpload(false);
    setCreateModalOpen(true);
  };

  const handleCloseCreateModal = () => {
    if (uploadedStudy) {
      deleteUploadedVolume(uploadedStudy.volumeId);
      setUploadedStudy(null);
    }
    setCreateModalOpen(false);
  };

  const handleImagingFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setIsParsingUpload(true);
    setUploadError('');
    try {
      const parsed = await parseUploadedImagingFiles(fileList);
      if (uploadedStudy) {
        deleteUploadedVolume(uploadedStudy.volumeId);
      }
      setUploadedStudy(parsed);

      if (parsed.detectedModality === 'CT') {
        setNewExamType('CT Abdomen & Pelvis with Contrast');
      } else if (parsed.detectedModality === 'MRI') {
        setNewExamType('MRI Lumbar Spine');
      } else if (parsed.detectedModality === 'XR') {
        setNewExamType('Chest Radiograph (PA & Lateral)');
      } else if (parsed.format === 'NIFTI') {
        setNewExamType('CT Abdomen & Pelvis with Contrast');
      }

      if (!newPatientName.trim() && parsed.detectedPatientName) {
        setNewPatientName(parsed.detectedPatientName);
      }
      if (parsed.detectedPatientId) {
        setNewPatientId(parsed.detectedPatientId);
      }
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : 'Unable to parse the selected DICOM or NIfTI file(s).'
      );
    } finally {
      setIsParsingUpload(false);
    }
  };

  const handleClearUploadedStudy = () => {
    if (uploadedStudy) {
      deleteUploadedVolume(uploadedStudy.volumeId);
      setUploadedStudy(null);
    }
    setUploadError('');
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPatientName.trim() || !newPatientId.trim() || !newIndication.trim()) {
      setFormError('Please enter fictional patient name, MRN, and clinical indication.');
      return;
    }

    const birthYear = Number(newDob.split('-')[0]) || 1975;
    const computedAge = Math.max(1, new Date().getFullYear() - birthYear);
    const nowIso = new Date().toISOString();
    const acc = `ACC-2026-${Math.floor(10000 + Math.random() * 89999)}`;
    const modality = uploadedStudy?.detectedModality ?? EXAM_MODALITY_MAP[newExamType];

    const fallbackSeries = SERIES_BY_EXAM_TYPE[newExamType];
    const studySeries: StudySeries[] = uploadedStudy
      ? [
          {
            id: `ser-upload-${Date.now()}`,
            name: uploadedStudy.seriesName,
            description: uploadedStudy.seriesDescription,
            sliceCount: uploadedStudy.sliceCount,
            phantomType: fallbackSeries[0]?.phantomType ?? 'ct-abdomen',
            defaultWW: 256,
            defaultWL: 128,
            uploadedVolumeId: uploadedStudy.volumeId,
            sourceFormat: uploadedStudy.format,
            sourceFileName: uploadedStudy.fileName,
            dimensionsLabel: uploadedStudy.dimensionsLabel,
          },
        ]
      : fallbackSeries;

    const newRecord: ExaminationRecord = {
      id: `exam-${Date.now()}`,
      patientName: newPatientName.trim(),
      patientId: newPatientId.trim().toUpperCase(),
      dob: newDob,
      age: computedAge,
      sex: newSex,
      accessionNumber: acc,
      examinationType: newExamType,
      modality,
      examDateTime: nowIso,
      referringPhysician: newReferring.trim() || 'Dr. Samuel Okafor',
      assignedRadiologist: settings.radiologistName,
      clinicalIndication: newIndication.trim(),
      studyDescription: uploadedStudy
        ? `${uploadedStudy.format} Upload · ${uploadedStudy.seriesName}`
        : `${modality} ${newExamType}`,
      institutionName: settings.institutionName,
      phase: 'Requested',
      priority: newPriority,
      isDemoCreated: true,
      series: studySeries,
      templateId: settings.defaultTemplateId,
      currentFields: {
        findings: '',
        impression: '',
        comparison: 'None Available',
        technique: uploadedStudy
          ? `Uploaded ${uploadedStudy.format} imaging dataset (${uploadedStudy.dimensionsLabel}).`
          : '',
        clinicalIndication: newIndication.trim(),
      },
      fieldOrigin: {
        comparison: 'manual',
        clinicalIndication: 'manual',
      },
      lastSavedAt: nowIso,
      versions: [
        {
          versionNumber: 1,
          createdAt: nowIso,
          createdBy: 'Demo Worklist Intake',
          phase: 'Requested',
          fields: {
            findings: '',
            impression: '',
            comparison: 'None Available',
            technique: uploadedStudy
              ? `Uploaded ${uploadedStudy.format} imaging dataset (${uploadedStudy.dimensionsLabel}).`
              : '',
            clinicalIndication: newIndication.trim(),
          },
        },
      ],
      activeVersionNumber: 1,
    };

    onCreateDemoExam(newRecord);
    setUploadedStudy(null);
    setCreateModalOpen(false);
  };

  const resetFilters = () => {
    setSearchQuery('');
    setExamTypeFilter('ALL');
    setPhaseFilter('ALL');
    setRadiologistFilter('ALL');
  };

  return (
    <div className="p-6 space-y-6 max-w-[1440px] mx-auto">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#17212D]">Worklist</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Manage and review radiology examinations · Fictional demo dataset
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenCreateModal}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0F766E] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#115E59] transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          <span>Add demo examination</span>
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
            setPhaseFilter((prev) => (prev === 'In Progress' ? 'ALL' : 'In Progress'))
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
          onClick={() => setPhaseFilter((prev) => (prev === 'Done' ? 'ALL' : 'Done'))}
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

        {(searchQuery ||
          examTypeFilter !== 'ALL' ||
          phaseFilter !== 'ALL' ||
          radiologistFilter !== 'ALL') && (
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs font-medium text-[#0F766E] hover:underline px-2 py-1 whitespace-nowrap"
          >
            Clear filters
          </button>
        )}
      </div>

      {/* Examination Table (Patient ID before Patient Name, Study Phase) */}
      <div className="rounded-lg border border-[#DCE2EA] bg-white overflow-hidden">
        {filteredExams.length === 0 ? (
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
                  <th className="px-4 py-3 whitespace-nowrap">Referring physician</th>
                  <th className="px-4 py-3 whitespace-nowrap">Assigned radiologist</th>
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
                  <th className="px-4 py-3 text-right whitespace-nowrap">Action</th>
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
                      <td className={`px-4 ${rowPad} font-semibold text-[#17212D] whitespace-nowrap`}>
                        {exam.patientName}
                      </td>
                      <td className={`px-4 ${rowPad} text-[#17212D] max-w-[230px] truncate`}>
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
                      <td className={`px-4 ${rowPad} text-[#64748B] whitespace-nowrap`}>
                        {exam.referringPhysician}
                      </td>
                      <td className={`px-4 ${rowPad} text-[#64748B] whitespace-nowrap`}>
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
                          {exam.isDemoCreated && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(exam)}
                              className="rounded-md p-1.5 text-[#64748B] hover:bg-[#FEE2E2] hover:text-[#B91C1C] transition-colors"
                              aria-label={`Delete demo examination for ${exam.patientName}`}
                              title="Delete demo examination"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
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

      {/* Add Demo Examination Modal */}
      {createModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F1722]/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-demo-exam-title"
        >
          <div className="w-full max-w-lg max-h-[90vh] flex flex-col rounded-lg border border-[#DCE2EA] bg-white shadow-xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-[#DCE2EA] px-5 py-4 shrink-0">
              <div>
                <h2 id="add-demo-exam-title" className="text-base font-semibold text-[#17212D]">
                  Add Demo Examination
                </h2>
                <p className="text-xs text-[#64748B]">
                  Create a fictional study or upload a DICOM / NIfTI imaging dataset.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseCreateModal}
                className="rounded p-1.5 text-[#64748B] hover:bg-[#F4F6F9] hover:text-[#17212D]"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleCreateSubmit}
              className="p-5 space-y-4 overflow-y-auto clinical-scroll"
            >
              {formError && (
                <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2 text-xs text-[#B91C1C]">
                  {formError}
                </div>
              )}

              {/* DICOM / NIfTI Upload Zone */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#17212D]">
                  Upload DICOM or NIfTI Study (Optional)
                </label>

                {!uploadedStudy ? (
                  <label
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      void handleImagingFilesSelected(e.dataTransfer.files);
                    }}
                    className="flex flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-4 text-center cursor-pointer hover:border-[#0F766E] hover:bg-[#F0FDFA]/50 transition-colors"
                  >
                    <FileUp
                      className="w-5 h-5 text-[#0F766E]"
                      aria-hidden="true"
                    />
                    <span className="text-xs font-medium text-[#17212D]">
                      {isParsingUpload
                        ? 'Parsing imaging study...'
                        : 'Click to browse or drop .dcm, .dicom, .nii, or .nii.gz'}
                    </span>
                    <span className="text-[11px] text-[#64748B]">
                      Supports single or multi-slice DICOM series and 3D NIfTI volumes
                    </span>
                    <input
                      type="file"
                      accept=".dcm,.dicom,.nii,.nii.gz,.gz"
                      multiple
                      disabled={isParsingUpload}
                      onChange={(e) => {
                        void handleImagingFilesSelected(e.target.files);
                        e.target.value = '';
                      }}
                      className="sr-only"
                    />
                  </label>
                ) : (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3.5 py-2.5 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#15803D] truncate">
                        {uploadedStudy.format} Ready · {uploadedStudy.fileName}
                      </p>
                      <p className="text-[11px] text-[#166534] font-mono tabular-nums">
                        {uploadedStudy.dimensionsLabel} · {uploadedStudy.sliceCount}{' '}
                        {uploadedStudy.sliceCount === 1 ? 'slice' : 'slices'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleClearUploadedStudy}
                      className="rounded border border-[#BBF7D0] bg-white px-2.5 py-1 text-[11px] font-medium text-[#17212D] hover:bg-[#F8FAFC] shrink-0"
                    >
                      Remove
                    </button>
                  </div>
                )}

                {uploadError && (
                  <div className="rounded-md border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[11px] text-[#B91C1C]">
                    {uploadError}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#17212D] mb-1">
                    Fictional patient name
                  </label>
                  <input
                    type="text"
                    value={newPatientName}
                    onChange={(e) => setNewPatientName(e.target.value)}
                    placeholder="e.g. Eleanor Vance"
                    className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#17212D] mb-1">
                    Fictional patient ID (MRN)
                  </label>
                  <input
                    type="text"
                    value={newPatientId}
                    onChange={(e) => setNewPatientId(e.target.value)}
                    className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm font-mono text-[#17212D] focus:border-[#0F766E] focus:outline-none"
                    required
                  />
                </div>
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
                    className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#17212D] mb-1">
                    Sex
                  </label>
                  <select
                    value={newSex}
                    onChange={(e) => setNewSex(e.target.value as 'M' | 'F' | 'Other')}
                    className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
                  >
                    <option value="F">Female (F)</option>
                    <option value="M">Male (M)</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#17212D] mb-1">
                  Examination type
                </label>
                <select
                  value={newExamType}
                  onChange={(e) => setNewExamType(e.target.value as ExaminationType)}
                  className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
                >
                  {(Object.keys(EXAM_MODALITY_MAP) as ExaminationType[]).map((type) => (
                    <option key={type} value={type}>
                      {type} ({EXAM_MODALITY_MAP[type]})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#17212D] mb-1">
                    Referring physician
                  </label>
                  <input
                    type="text"
                    value={newReferring}
                    onChange={(e) => setNewReferring(e.target.value)}
                    className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#17212D] mb-1">
                    Priority
                  </label>
                  <select
                    value={newPriority}
                    onChange={(e) => setNewPriority(e.target.value as PriorityLevel)}
                    className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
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
                  placeholder="Reason for imaging study..."
                  className="w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
                  required
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#DCE2EA]">
                <button
                  type="button"
                  onClick={handleCloseCreateModal}
                  className="rounded-lg border border-[#DCE2EA] bg-white px-4 py-2 text-xs font-medium text-[#17212D] hover:bg-[#F4F6F9]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isParsingUpload}
                  className="rounded-lg bg-[#0F766E] px-4 py-2 text-xs font-medium text-white hover:bg-[#115E59] disabled:opacity-50"
                >
                  Create demo study
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Demo Exam Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete demo examination?"
        description="This removes the fictional examination and any unsaved draft report from local demo storage."
        tone="danger"
        details={
          deleteTarget
            ? [
                {
                  label: 'Patient',
                  value: `${deleteTarget.patientName} (${deleteTarget.patientId})`,
                },
                { label: 'Examination', value: deleteTarget.examinationType },
              ]
            : undefined
        }
        actions={[
          {
            label: 'Cancel',
            variant: 'secondary',
            onClick: () => setDeleteTarget(null),
          },
          {
            label: 'Delete study',
            variant: 'danger',
            onClick: () => {
              if (deleteTarget) {
                onDeleteDemoExam(deleteTarget.id);
              }
              setDeleteTarget(null);
            },
          },
        ]}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
};
