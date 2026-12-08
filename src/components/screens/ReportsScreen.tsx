import React, { useEffect, useMemo, useState } from 'react';
import { Download, Eye, FileEdit, Search } from 'lucide-react';
import {
  ExaminationRecord,
  OctraySettings,
  ReportTemplate,
  StudyPhase,
} from '../../types/octray';
import {
  downloadReportPdf,
  formatClinicalDateTime,
  formatReportingDuration,
} from '../../services/pdfGenerator';
import { StudyPhaseIndicator } from '../common/StatusBadge';
import { ReportPreviewModal } from './ReportPreviewModal';

interface ReportsScreenProps {
  examinations: ExaminationRecord[];
  templates: ReportTemplate[];
  settings: OctraySettings;
  onOpenExamWorkspace: (examId: string) => void;
  onUpdateExam: (updated: ExaminationRecord) => void;
  onNotify: (
    title: string,
    description?: string,
    tone?: 'success' | 'info' | 'warning' | 'error'
  ) => void;
}

export const ReportsScreen: React.FC<ReportsScreenProps> = ({
  examinations,
  templates,
  settings,
  onOpenExamWorkspace,
  onUpdateExam,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [phaseFilter, setPhaseFilter] = useState<'ALL' | StudyPhase>('ALL');
  const [dateFilter, setDateFilter] = useState<'ALL' | 'TODAY' | 'LAST_7_DAYS'>('ALL');
  const [previewExamId, setPreviewExamId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Tick elapsed time every second for active In Progress reports
  useEffect(() => {
    const hasInProgress = examinations.some((e) => e.phase === 'In Progress');
    if (!hasInProgress) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [examinations]);

  const previewExam = useMemo(
    () => examinations.find((e) => e.id === previewExamId) ?? null,
    [examinations, previewExamId]
  );

  const filteredReports = useMemo(() => {
    const q = search.trim().toLowerCase();
    const now = new Date();
    const todayStr = now.toDateString();

    return examinations
      .filter((exam) => {
        if (
          q &&
          !exam.patientName.toLowerCase().includes(q) &&
          !exam.patientId.toLowerCase().includes(q) &&
          !exam.examinationType.toLowerCase().includes(q) &&
          !exam.assignedRadiologist.toLowerCase().includes(q)
        ) {
          return false;
        }
        if (phaseFilter !== 'ALL' && exam.phase !== phaseFilter) {
          return false;
        }
        if (dateFilter === 'TODAY') {
          const refDate = exam.completedAt || exam.examDateTime;
          if (new Date(refDate).toDateString() !== todayStr) return false;
        } else if (dateFilter === 'LAST_7_DAYS') {
          const refTime = new Date(exam.completedAt || exam.examDateTime).getTime();
          if (now.getTime() - refTime > 7 * 24 * 60 * 60 * 1000) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          new Date(b.lastSavedAt).getTime() - new Date(a.lastSavedAt).getTime()
      );
  }, [examinations, search, phaseFilter, dateFilter]);

  const handleDownloadPdf = (exam: ExaminationRecord) => {
    const tpl = templates.find((t) => t.id === exam.templateId);
    try {
      const file = downloadReportPdf(exam, settings, tpl);
      onNotify('PDF downloaded', file, 'success');
    } catch {
      onNotify('PDF generation failed', 'Please retry.', 'error');
    }
  };

  return (
    <div className="p-6 space-y-6 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#17212D]">Reports</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Locate finalized clinical reports for PDF export or resume in-progress drafts.
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs text-[#64748B] tabular-nums">
          <span>
            Requested:{' '}
            <strong className="text-[#17212D]">
              {examinations.filter((e) => e.phase === 'Requested').length}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            In Progress:{' '}
            <strong className="text-[#B45309]">
              {examinations.filter((e) => e.phase === 'In Progress').length}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Done:{' '}
            <strong className="text-[#15803D]">
              {examinations.filter((e) => e.phase === 'Done').length}
            </strong>
          </span>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-[#DCE2EA] bg-white p-3.5">
        <div className="relative flex-1 min-w-[240px]">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#64748B]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by patient ID, patient name, exam type, or radiologist..."
            className="w-full rounded-lg border border-[#DCE2EA] bg-[#F8FAFC] pl-9 pr-3 py-2 text-sm text-[#17212D] placeholder:text-[#94A3B8] focus:border-[#0F766E] focus:bg-white focus:outline-none"
          />
        </div>

        <select
          value={phaseFilter}
          onChange={(e) => setPhaseFilter(e.target.value as 'ALL' | StudyPhase)}
          aria-label="Filter by report phase"
          className="rounded-lg border border-[#DCE2EA] bg-white px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
        >
          <option value="ALL">All report phases</option>
          <option value="Requested">Requested</option>
          <option value="In Progress">In Progress</option>
          <option value="Done">Done</option>
        </select>

        <select
          value={dateFilter}
          onChange={(e) =>
            setDateFilter(e.target.value as 'ALL' | 'TODAY' | 'LAST_7_DAYS')
          }
          aria-label="Filter by date range"
          className="rounded-lg border border-[#DCE2EA] bg-white px-3 py-2 text-sm text-[#17212D] focus:border-[#0F766E] focus:outline-none"
        >
          <option value="ALL">All dates</option>
          <option value="TODAY">Today</option>
          <option value="LAST_7_DAYS">Last 7 days</option>
        </select>
      </div>

      {/* Reports Table (Report Phases, Reporting Time, no Version column) */}
      <div className="rounded-lg border border-[#DCE2EA] bg-white overflow-hidden">
        {filteredReports.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-[#17212D]">No matching reports</p>
            <p className="mt-1 text-xs text-[#64748B]">
              Try clearing your search or selecting a broader date filter.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-[#DCE2EA] bg-[#F8FAFC] text-[12px] font-semibold text-[#64748B]">
                  <th className="px-4 py-3 whitespace-nowrap">Patient ID</th>
                  <th className="px-4 py-3 whitespace-nowrap">Patient name</th>
                  <th className="px-4 py-3 whitespace-nowrap">Examination type</th>
                  <th className="px-4 py-3 whitespace-nowrap">Report phases</th>
                  <th className="px-4 py-3 whitespace-nowrap">Reporting time</th>
                  <th className="px-4 py-3 whitespace-nowrap">Radiologist</th>
                  <th className="px-4 py-3 whitespace-nowrap">Approval / Saved date</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE2EA] text-[13px]">
                {filteredReports.map((exam) => {
                  const isDone = exam.phase === 'Done';
                  const activeVer = exam.versions.find(
                    (v) => v.versionNumber === exam.activeVersionNumber
                  );
                  const reportingDuration =
                    exam.phase === 'Requested'
                      ? '—'
                      : exam.phase === 'Done'
                      ? formatReportingDuration(exam.startedAt, exam.completedAt)
                      : formatReportingDuration(exam.startedAt, undefined, nowMs);

                  return (
                    <tr key={exam.id} className="hover:bg-[#F8FAFC] transition-colors">
                      <td className="px-4 py-3 font-mono text-xs text-[#64748B] tabular-nums whitespace-nowrap">
                        {exam.patientId}
                      </td>
                      <td className="px-4 py-3 font-semibold text-[#17212D] whitespace-nowrap">
                        {exam.patientName}
                      </td>
                      <td className="px-4 py-3 text-[#17212D] max-w-[230px] truncate">
                        {exam.examinationType}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <StudyPhaseIndicator phase={exam.phase} />
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#17212D] tabular-nums whitespace-nowrap">
                        {reportingDuration}
                      </td>
                      <td className="px-4 py-3 text-[#64748B] whitespace-nowrap">
                        {activeVer?.approvedBy || exam.assignedRadiologist}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#64748B] tabular-nums whitespace-nowrap">
                        {isDone
                          ? formatClinicalDateTime(activeVer?.approvedAt || exam.completedAt)
                          : exam.phase === 'In Progress'
                          ? `Draft · ${formatClinicalDateTime(exam.lastSavedAt)}`
                          : 'Not opened'}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {isDone ? (
                            <>
                              <button
                                type="button"
                                onClick={() => setPreviewExamId(exam.id)}
                                className="inline-flex items-center gap-1 rounded-md border border-[#DCE2EA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#17212D] hover:bg-[#F4F6F9]"
                              >
                                <Eye className="w-3.5 h-3.5 text-[#64748B]" aria-hidden="true" />
                                <span>View</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadPdf(exam)}
                                className="inline-flex items-center gap-1 rounded-md bg-[#0F766E] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#115E59]"
                              >
                                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>PDF</span>
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onOpenExamWorkspace(exam.id)}
                              className="inline-flex items-center gap-1 rounded-md border border-[#0F766E] bg-white px-3 py-1.5 text-xs font-medium text-[#0F766E] hover:bg-[#0F766E] hover:text-white transition-colors"
                            >
                              <FileEdit className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>
                                {exam.phase === 'Requested' ? 'Open study' : 'Resume editing'}
                              </span>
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

      {/* Read-only / Finalized Report Preview Modal */}
      {previewExam && (
        <ReportPreviewModal
          open={Boolean(previewExam)}
          exam={previewExam}
          settings={settings}
          template={templates.find((t) => t.id === previewExam.templateId)}
          draftFields={previewExam.currentFields}
          fieldOrigin={previewExam.fieldOrigin}
          onClose={() => setPreviewExamId(null)}
          onMarkAllReviewed={() => {}}
          onApproveAndFinalize={() => {}}
          onCreateNewVersion={() => {
            const nextVer =
              Math.max(...previewExam.versions.map((v) => v.versionNumber), 0) + 1;
            const nowIso = new Date().toISOString();
            onUpdateExam({
              ...previewExam,
              phase: 'In Progress',
              activeVersionNumber: nextVer,
              lastSavedAt: nowIso,
              versions: [
                ...previewExam.versions,
                {
                  versionNumber: nextVer,
                  createdAt: nowIso,
                  createdBy: settings.radiologistName,
                  phase: 'In Progress',
                  fields: structuredClone(previewExam.currentFields),
                  note: 'Addendum created from Reports directory.',
                },
              ],
            });
            setPreviewExamId(null);
            onOpenExamWorkspace(previewExam.id);
          }}
          onNotify={onNotify}
        />
      )}
    </div>
  );
};
