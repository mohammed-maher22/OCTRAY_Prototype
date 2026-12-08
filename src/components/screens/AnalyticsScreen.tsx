import React, { useMemo, useState } from 'react';
import { Info } from 'lucide-react';
import { ExaminationRecord } from '../../types/octray';
import { getReportingDurationSeconds } from '../../services/pdfGenerator';

interface AnalyticsScreenProps {
  examinations: ExaminationRecord[];
}

export const AnalyticsScreen: React.FC<AnalyticsScreenProps> = ({ examinations }) => {
  const [hoveredBar, setHoveredBar] = useState<string | null>(null);

  const metrics = useMemo(() => {
    const totalProcessed = examinations.length;
    const requestedReports = examinations.filter((e) => e.phase === 'Requested').length;
    const inProgressReports = examinations.filter((e) => e.phase === 'In Progress').length;
    const doneExams = examinations.filter((e) => e.phase === 'Done');
    const completedReports = doneExams.length;

    const durations = doneExams
      .map((e) => getReportingDurationSeconds(e.startedAt, e.completedAt))
      .filter((s): s is number => s !== null);

    let avgDisplay = '—';
    if (durations.length > 0) {
      const avgSecs = Math.round(
        durations.reduce((acc, v) => acc + v, 0) / durations.length
      );
      const mins = Math.floor(avgSecs / 60);
      const secs = avgSecs % 60;
      avgDisplay = `${mins}m ${String(secs).padStart(2, '0')}s`;
    }

    const byTypeMap = new Map<string, { total: number; done: number }>();
    for (const exam of examinations) {
      const prev = byTypeMap.get(exam.examinationType) ?? { total: 0, done: 0 };
      byTypeMap.set(exam.examinationType, {
        total: prev.total + 1,
        done: prev.done + (exam.phase === 'Done' ? 1 : 0),
      });
    }

    const volumeByExamType = Array.from(byTypeMap.entries()).map(([type, counts]) => ({
      type,
      shortLabel: type
        .replace('Chest Radiograph (PA & Lateral)', 'Chest XR')
        .replace('CT Head without Contrast', 'CT Head')
        .replace('MRI Knee (Right)', 'MRI Knee')
        .replace('CT Abdomen & Pelvis with Contrast', 'CT Abd/Pelvis')
        .replace('MRI Lumbar Spine', 'MRI L-Spine'),
      total: counts.total,
      done: counts.done,
    }));

    const phaseCounts = [
      {
        label: 'Requested',
        count: requestedReports,
        color: '#64748B',
      },
      {
        label: 'In Progress',
        count: inProgressReports,
        color: '#B45309',
      },
      {
        label: 'Done',
        count: completedReports,
        color: '#15803D',
      },
    ];

    return {
      totalProcessed,
      requestedReports,
      inProgressReports,
      completedReports,
      avgDisplay,
      volumeByExamType,
      phaseCounts,
    };
  }, [examinations]);

  const maxBar = Math.max(...metrics.volumeByExamType.map((v) => v.total), 1);

  return (
    <div className="p-6 space-y-6 max-w-[1440px] mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#17212D]">Analytics</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Operational workstation throughput and phase distribution · Demo data only
          </p>
        </div>

        <div className="inline-flex items-center gap-2 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-1.5 text-xs text-[#2563EB]">
          <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Simulated demo data — Not clinical performance benchmarks</span>
        </div>
      </div>

      {/* Operational KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-lg border border-[#DCE2EA] bg-white p-4">
          <p className="text-xs font-medium text-[#64748B]">Examinations in queue</p>
          <p className="mt-2 text-2xl font-bold text-[#17212D] tabular-nums">
            {metrics.totalProcessed}
          </p>
          <p className="mt-1 text-[11px] text-[#64748B]">Total active studies</p>
        </div>

        <div className="rounded-lg border border-[#DCE2EA] bg-white p-4">
          <p className="text-xs font-medium text-[#64748B]">Requested Reports</p>
          <p className="mt-2 text-2xl font-bold text-[#17212D] tabular-nums">
            {metrics.requestedReports}
          </p>
          <p className="mt-1 text-[11px] text-[#64748B]">Not yet opened</p>
        </div>

        <div className="rounded-lg border border-[#DCE2EA] bg-white p-4">
          <p className="text-xs font-medium text-[#64748B]">In Progress Reports</p>
          <p className="mt-2 text-2xl font-bold text-[#B45309] tabular-nums">
            {metrics.inProgressReports}
          </p>
          <p className="mt-1 text-[11px] text-[#64748B]">Currently open / drafting</p>
        </div>

        <div className="rounded-lg border border-[#DCE2EA] bg-white p-4">
          <p className="text-xs font-medium text-[#64748B]">Completed Reports</p>
          <p className="mt-2 text-2xl font-bold text-[#15803D] tabular-nums">
            {metrics.completedReports}
          </p>
          <p className="mt-1 text-[11px] text-[#64748B]">Done & finalized</p>
        </div>

        <div className="rounded-lg border border-[#DCE2EA] bg-white p-4 col-span-2 lg:col-span-1">
          <p className="text-xs font-medium text-[#64748B]">Average reporting time</p>
          <p className="mt-2 text-2xl font-bold text-[#0F766E] tabular-nums">
            {metrics.avgDisplay}
          </p>
          <p className="mt-1 text-[11px] text-[#64748B]">Across Done reports</p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Reporting Volume by Examination Type */}
        <div className="lg:col-span-7 rounded-lg border border-[#DCE2EA] bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-[#17212D]">
                Reporting Volume by Examination Type
              </h2>
              <p className="text-xs text-[#64748B]">
                Total studies vs. Done reports in current demo session
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-[#64748B]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#CBD5E1]" />
                <span>Total</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#0F766E]" />
                <span>Done</span>
              </span>
            </div>
          </div>

          <div className="pt-2">
            <svg
              viewBox="0 0 560 220"
              className="w-full h-56 overflow-visible"
              role="img"
              aria-label="Bar chart of reporting volume by examination type"
            >
              {[0, 1, 2, 3].map((step) => {
                const yPos = 175 - (step / 3) * 145;
                const val = Math.round((step / 3) * maxBar * 10) / 10;
                return (
                  <g key={step}>
                    <line
                      x1={38}
                      y1={yPos}
                      x2={545}
                      y2={yPos}
                      stroke="#E2E8F0"
                      strokeDasharray={step === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={30}
                      y={yPos + 4}
                      textAnchor="end"
                      fontSize="11"
                      fill="#64748B"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {Number.isInteger(val) ? val : ''}
                    </text>
                  </g>
                );
              })}

              {metrics.volumeByExamType.map((item, idx) => {
                const slotWidth = 500 / Math.max(metrics.volumeByExamType.length, 1);
                const centerX = 45 + idx * slotWidth + slotWidth / 2;
                const totalHeight = (item.total / maxBar) * 145;
                const doneHeight = (item.done / maxBar) * 145;
                const isHovered = hoveredBar === item.type;

                return (
                  <g
                    key={item.type}
                    onMouseEnter={() => setHoveredBar(item.type)}
                    onMouseLeave={() => setHoveredBar(null)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={centerX - 24}
                      y={175 - totalHeight}
                      width={22}
                      height={Math.max(2, totalHeight)}
                      rx={3}
                      fill={isHovered ? '#94A3B8' : '#CBD5E1'}
                    />
                    <rect
                      x={centerX + 2}
                      y={175 - doneHeight}
                      width={22}
                      height={Math.max(2, doneHeight)}
                      rx={3}
                      fill={isHovered ? '#115E59' : '#0F766E'}
                    />
                    <text
                      x={centerX}
                      y={196}
                      textAnchor="middle"
                      fontSize="11"
                      fill="#17212D"
                      fontWeight={isHovered ? 600 : 500}
                    >
                      {item.shortLabel}
                    </text>
                    {isHovered && (
                      <text
                        x={centerX}
                        y={165 - totalHeight}
                        textAnchor="middle"
                        fontSize="11"
                        fill="#17212D"
                        fontWeight={600}
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        {item.done}/{item.total}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Workflow Phase Breakdown */}
        <div className="lg:col-span-5 rounded-lg border border-[#DCE2EA] bg-white p-5 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-[#17212D]">
              Workflow Phase Breakdown
            </h2>
            <p className="text-xs text-[#64748B]">
              Live distribution across Requested, In Progress, and Done
            </p>
          </div>

          <div className="space-y-4">
            {metrics.phaseCounts.map((row) => {
              const pct =
                metrics.totalProcessed > 0
                  ? Math.round((row.count / metrics.totalProcessed) * 100)
                  : 0;
              return (
                <div key={row.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#17212D]">{row.label}</span>
                    <span className="font-mono text-[#64748B] tabular-nums">
                      {row.count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-[#F1F5F9] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{ width: `${pct}%`, backgroundColor: row.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="border-t border-[#DCE2EA] pt-4 text-xs text-[#64748B] leading-relaxed">
            Metrics update dynamically as examinations transition from{' '}
            <strong className="text-[#17212D]">Requested</strong> to{' '}
            <strong className="text-[#B45309]">In Progress</strong> and{' '}
            <strong className="text-[#15803D]">Done</strong>.
          </div>
        </div>
      </div>
    </div>
  );
};
