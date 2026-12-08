import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Eye,
  EyeOff,
  FileCheck2,
  HelpCircle,
  Info,
  Layers,
  PanelRightClose,
  Play,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  ExaminationRecord,
  NormalityClassification,
  SegmentationStructureResult,
  StudySegmentationState,
} from '../../types/octray';
import {
  buildApprovedSegmentationHtml,
  getEffectiveHu,
  getEffectiveNormality,
  getEffectiveVolume,
  getSegmentationTargets,
  getStudySegmentationSupport,
  runSimulatedSegmentation,
} from '../../services/segmentationEngine';

interface SegmentationAnalysisPanelProps {
  exam: ExaminationRecord;
  segmentation: StudySegmentationState;
  isReportLocked: boolean;
  onUpdateSegmentation: (next: StudySegmentationState) => void;
  onSelectStructure: (structureId: string | null) => void;
  onTransferToReport: (
    htmlBlock: string,
    includedCount: number,
    nextSegmentation: StudySegmentationState
  ) => void;
  onClosePanel: () => void;
  onNotify: (
    title: string,
    description?: string,
    tone?: 'success' | 'info' | 'warning' | 'error'
  ) => void;
}

const NORMALITY_OPTIONS: NormalityClassification[] = [
  'Normal',
  'Abnormal',
  'Indeterminate',
  'Assessment Unavailable',
];

function getNormalityStyle(normality: NormalityClassification): {
  text: string;
  bg: string;
  border: string;
  icon: React.ReactNode;
} {
  switch (normality) {
    case 'Normal':
      return {
        text: 'text-[#15803D]',
        bg: 'bg-[#F0FDF4]',
        border: 'border-[#BBF7D0]',
        icon: <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />,
      };
    case 'Abnormal':
      return {
        text: 'text-[#B91C1C]',
        bg: 'bg-[#FEF2F2]',
        border: 'border-[#FECACA]',
        icon: <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />,
      };
    case 'Indeterminate':
      return {
        text: 'text-[#B45309]',
        bg: 'bg-[#FFFBEB]',
        border: 'border-[#FDE68A]',
        icon: <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />,
      };
    default:
      return {
        text: 'text-[#475569]',
        bg: 'bg-[#F8FAFC]',
        border: 'border-[#DCE2EA]',
        icon: <HelpCircle className="w-3 h-3 shrink-0" aria-hidden="true" />,
      };
  }
}

export const SegmentationAnalysisPanel: React.FC<
  SegmentationAnalysisPanelProps
> = ({
  exam,
  segmentation,
  isReportLocked,
  onUpdateSegmentation,
  onSelectStructure,
  onTransferToReport,
  onClosePanel,
  onNotify,
}) => {
  const support = useMemo(() => getStudySegmentationSupport(exam), [exam]);
  const targetOptions = useMemo(() => getSegmentationTargets(exam), [exam]);

  const [progressPct, setProgressPct] = useState(0);
  const [progressStage, setProgressStage] = useState('');
  const [reviewDrawerOpen, setReviewDrawerOpen] = useState(false);

  // Manual correction inline editor state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editVolume, setEditVolume] = useState<string>('');
  const [editHu, setEditHu] = useState<string>('');
  const [editNormality, setEditNormality] =
    useState<NormalityClassification>('Normal');
  const [editNote, setEditNote] = useState<string>('');

  const timersRef = useRef<number[]>([]);
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});

  // Clear timers on unmount or exam switch
  useEffect(() => {
    return () => {
      timersRef.current.forEach((t) => window.clearTimeout(t));
      timersRef.current = [];
    };
  }, [exam.id]);

  // Reset inline edit/review drawer when switching exams
  useEffect(() => {
    setEditingId(null);
    setReviewDrawerOpen(false);
    setProgressPct(0);
    setProgressStage('');
  }, [exam.id]);

  // Auto-scroll table row into view when selected from Imaging Viewer overlay
  useEffect(() => {
    if (segmentation.selectedStructureId) {
      const row = rowRefs.current[segmentation.selectedStructureId];
      if (row) {
        row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  }, [segmentation.selectedStructureId]);

  const selectedTarget = useMemo(
    () =>
      targetOptions.find((t) => t.id === segmentation.selectedRegionId) ??
      targetOptions[0],
    [targetOptions, segmentation.selectedRegionId]
  );

  const selectedResult = useMemo(
    () =>
      segmentation.results.find(
        (r) => r.id === segmentation.selectedStructureId
      ) ?? null,
    [segmentation.results, segmentation.selectedStructureId]
  );

  const handleRunSegmentation = () => {
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current = [];

    if (!support.supported) {
      onUpdateSegmentation({
        ...segmentation,
        status: 'error',
        errorMessage:
          support.reason ||
          'Volumetric segmentation is not supported for this study modality.',
      });
      return;
    }

    if (selectedTarget && !selectedTarget.supported) {
      onUpdateSegmentation({
        ...segmentation,
        status: 'error',
        errorMessage:
          selectedTarget.unsupportedReason ||
          'The selected anatomical region is not supported.',
      });
      return;
    }

    setProgressPct(18);
    setProgressStage('1/3 Preparing volumetric imaging series...');
    onUpdateSegmentation({
      ...segmentation,
      status: 'processing',
      errorMessage: undefined,
    });

    const t1 = window.setTimeout(() => {
      setProgressPct(56);
      setProgressStage(
        '2/3 Generating anatomical segmentation masks (TotalSegmentator-style demo)...'
      );
    }, 450);

    const t2 = window.setTimeout(() => {
      setProgressPct(86);
      setProgressStage(
        '3/3 Computing volume, attenuation, and reference criteria...'
      );
    }, 900);

    const t3 = window.setTimeout(() => {
      try {
        const results = runSimulatedSegmentation(
          exam,
          segmentation.selectedRegionId
        );
        const firstSupported = results.find((r) => r.supported) ?? results[0];
        setProgressPct(100);
        setProgressStage('Segmentation complete.');
        onUpdateSegmentation({
          ...segmentation,
          status: 'completed',
          results,
          selectedStructureId: firstSupported?.id ?? null,
          overlayVisible: true,
          lastAnalyzedAt: new Date().toISOString(),
          errorMessage: undefined,
          radiologistApprovalConfirmed: false,
        });
        onNotify(
          'Simulated segmentation complete',
          `${results.filter((r) => r.supported).length} structure(s) ready for radiologist review.`,
          'info'
        );
      } catch (err) {
        setProgressPct(0);
        setProgressStage('');
        onUpdateSegmentation({
          ...segmentation,
          status: 'error',
          errorMessage:
            err instanceof Error
              ? err.message
              : 'Segmentation failed. Please verify the selected anatomical region.',
        });
      }
    }, 1350);

    timersRef.current = [t1, t2, t3];
  };

  const handleCancelProcessing = () => {
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current = [];
    setProgressPct(0);
    setProgressStage('');
    onUpdateSegmentation({
      ...segmentation,
      status: segmentation.results.length > 0 ? 'completed' : 'idle',
    });
  };

  const updateStructure = (
    id: string,
    updater: (item: SegmentationStructureResult) => SegmentationStructureResult
  ) => {
    onUpdateSegmentation({
      ...segmentation,
      results: segmentation.results.map((item) =>
        item.id === id ? updater(item) : item
      ),
      radiologistApprovalConfirmed: false,
    });
  };

  const handleAcceptStructure = (id: string) => {
    updateStructure(id, (item) => ({
      ...item,
      reviewStatus: 'accepted',
      includeInReport: item.supported ? true : false,
      visibleOnOverlay: item.supported,
    }));
  };

  const handleRejectStructure = (id: string) => {
    updateStructure(id, (item) => ({
      ...item,
      reviewStatus: 'rejected',
      includeInReport: false,
      visibleOnOverlay: false,
    }));
  };

  const handleStartEdit = (item: SegmentationStructureResult) => {
    const vol = getEffectiveVolume(item);
    const hu = getEffectiveHu(item);
    const norm = getEffectiveNormality(item);
    setEditingId(item.id);
    setEditVolume(vol !== null ? String(vol) : '');
    setEditHu(hu !== null ? String(hu) : '');
    setEditNormality(norm);
    setEditNote(item.correctionNote ?? '');
  };

  const handleSaveEdit = (item: SegmentationStructureResult) => {
    const parsedVol =
      editVolume.trim() === '' ? item.volumeCm3 : Number(editVolume);
    const parsedHu =
      support.isCt && editHu.trim() !== '' ? Number(editHu) : item.meanHu;

    if (
      (editVolume.trim() !== '' && Number.isNaN(parsedVol)) ||
      (support.isCt && editHu.trim() !== '' && Number.isNaN(parsedHu))
    ) {
      onNotify(
        'Invalid measurement value',
        'Please enter valid numeric values for volume and attenuation.',
        'warning'
      );
      return;
    }

    updateStructure(item.id, (prev) => ({
      ...prev,
      reviewStatus: 'corrected',
      correctedVolumeCm3: parsedVol,
      correctedMeanHu: support.isCt ? parsedHu : null,
      correctedNormality: editNormality,
      correctionNote: editNote.trim() || undefined,
      includeInReport: prev.supported ? true : false,
      visibleOnOverlay: prev.supported,
    }));
    setEditingId(null);
    onNotify('Measurement updated', `${item.name} corrected by radiologist.`, 'info');
  };

  const handleAcceptAllPending = () => {
    onUpdateSegmentation({
      ...segmentation,
      results: segmentation.results.map((item) =>
        item.supported && item.reviewStatus === 'pending'
          ? { ...item, reviewStatus: 'accepted', includeInReport: true }
          : item
      ),
      radiologistApprovalConfirmed: false,
    });
  };

  const supportedResults = useMemo(
    () => segmentation.results.filter((r) => r.supported),
    [segmentation.results]
  );

  const pendingCount = useMemo(
    () =>
      supportedResults.filter((r) => r.reviewStatus === 'pending').length,
    [supportedResults]
  );

  const selectedForReport = useMemo(
    () =>
      supportedResults.filter(
        (r) =>
          r.includeInReport &&
          (r.reviewStatus === 'accepted' || r.reviewStatus === 'corrected')
      ),
    [supportedResults]
  );

  const previewTransferHtml = useMemo(
    () => buildApprovedSegmentationHtml(segmentation.results, support.isCt),
    [segmentation.results, support.isCt]
  );

  const handleTransferApproved = () => {
    if (isReportLocked) {
      onNotify(
        'Report is finalized',
        'Create an addendum in Structured Report before inserting additional measurements.',
        'warning'
      );
      return;
    }
    if (
      !segmentation.radiologistApprovalConfirmed ||
      selectedForReport.length === 0 ||
      !previewTransferHtml
    ) {
      return;
    }

    const nextSeg: StudySegmentationState = {
      ...segmentation,
      lastTransferredAt: new Date().toISOString(),
    };
    onTransferToReport(previewTransferHtml, selectedForReport.length, nextSeg);
    setReviewDrawerOpen(false);
  };

  return (
    <aside
      className="flex h-full w-full lg:w-[390px] xl:w-[420px] shrink-0 flex-col border-t lg:border-t-0 lg:border-l border-[#DCE2EA] bg-white text-[#17212D] overflow-hidden"
      aria-label="AI Segmentation & Quantitative Analysis"
    >
      {/* Panel Header */}
      <div className="flex items-center justify-between gap-2 border-b border-[#DCE2EA] bg-[#F8FAFC] px-3.5 py-2.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="w-4 h-4 text-[#0F766E] shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <h3 className="text-xs font-semibold text-[#17212D] truncate">
              Segmentation & Quantitative Analysis
            </h3>
            <p className="text-[10px] text-[#64748B] truncate">
              TotalSegmentator-style Demo · {exam.modality}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClosePanel}
          className="rounded p-1 text-[#64748B] hover:bg-white hover:text-[#17212D]"
          title="Collapse Segmentation & Analysis panel (preserves results)"
          aria-label="Collapse Segmentation & Analysis panel"
        >
          <PanelRightClose className="w-4 h-4" />
        </button>
      </div>

      {/* Preliminary Simulation Banner */}
      <div className="border-b border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2 text-[11px] text-[#1E40AF] flex items-start gap-2 shrink-0">
        <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          <strong>Simulated AI Analysis:</strong> Preliminary decision support only — not clinically validated. Radiologist review required before report inclusion.
        </span>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto clinical-scroll p-3.5 space-y-3.5">
        {/* Unsupported Study Notice (e.g., 2D Chest X-Ray) */}
        {!support.supported && (
          <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E] space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold">
              <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Study Not Supported for 3D Segmentation</span>
            </div>
            <p className="leading-relaxed text-[11px]">{support.reason}</p>
            <p className="text-[11px] text-[#B45309]">
              Supported studies in prototype: Volumetric CT (with HU) and multi-slice MRI (volume only).
            </p>
          </div>
        )}

        {/* Structure / Region Selector + Run Controls */}
        <div className="space-y-2 rounded-lg border border-[#DCE2EA] bg-[#F8FAFC] p-3">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="seg-target-select"
              className="text-[11px] font-semibold text-[#17212D]"
            >
              Anatomical Structure / Region
            </label>
            <span className="text-[10px] font-mono text-[#64748B]">
              {support.isCt ? 'Vol (cm³) + HU' : support.supported ? 'Vol (cm³) · MRI' : 'Unsupported'}
            </span>
          </div>

          <select
            id="seg-target-select"
            value={segmentation.selectedRegionId}
            disabled={segmentation.status === 'processing'}
            onChange={(e) =>
              onUpdateSegmentation({
                ...segmentation,
                selectedRegionId: e.target.value,
                errorMessage: undefined,
              })
            }
            className="w-full rounded-md border border-[#DCE2EA] bg-white px-2.5 py-1.5 text-xs text-[#17212D] focus:border-[#0F766E] focus:outline-none disabled:opacity-60"
          >
            {targetOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
                {!opt.supported ? ' (Unsupported)' : ''}
              </option>
            ))}
          </select>

          {selectedTarget && (
            <p className="text-[11px] text-[#64748B]">
              {selectedTarget.description}
            </p>
          )}

          {selectedTarget && !selectedTarget.supported && support.supported && (
            <div className="rounded border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-1.5 text-[11px] text-[#92400E] flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{selectedTarget.unsupportedReason}</span>
            </div>
          )}

          <div className="flex items-center gap-2 pt-0.5">
            {segmentation.status === 'processing' ? (
              <button
                type="button"
                onClick={handleCancelProcessing}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-[#DCE2EA] bg-white px-3 py-1.5 text-xs font-medium text-[#17212D] hover:bg-[#F4F6F9]"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cancel Analysis</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleRunSegmentation}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md bg-[#0F766E] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#115E59] transition-colors"
              >
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {segmentation.results.length > 0
                    ? 'Re-run Segmentation'
                    : 'Run Segmentation'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Processing Progress Indicator */}
        {segmentation.status === 'processing' && (
          <div className="rounded-lg border border-[#BFDBFE] bg-[#F8FBFF] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs text-[#1E40AF]">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <RefreshCw
                  className="w-3.5 h-3.5 animate-spin shrink-0"
                  aria-hidden="true"
                />
                <span>Analyzing study...</span>
              </span>
              <span className="font-mono text-[11px] tabular-nums">
                {progressPct}%
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-[#DBEAFE] overflow-hidden">
              <div
                className="h-full bg-[#2563EB] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <p className="text-[11px] text-[#475569]">{progressStage}</p>
          </div>
        )}

        {/* Error State */}
        {segmentation.status === 'error' && segmentation.errorMessage && (
          <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 space-y-2 text-xs text-[#B91C1C]">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-semibold">Segmentation Unavailable</p>
                <p className="text-[11px] leading-relaxed">
                  {segmentation.errorMessage}
                </p>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() =>
                  onUpdateSegmentation({
                    ...segmentation,
                    status: segmentation.results.length > 0 ? 'completed' : 'idle',
                    errorMessage: undefined,
                  })
                }
                className="rounded border border-[#FECACA] bg-white px-2.5 py-1 text-[11px] font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Overlay Visibility & Opacity Controls (when completed results exist) */}
        {segmentation.results.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DCE2EA] bg-white px-3 py-2">
            <button
              type="button"
              onClick={() =>
                onUpdateSegmentation({
                  ...segmentation,
                  overlayVisible: !segmentation.overlayVisible,
                })
              }
              className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                segmentation.overlayVisible
                  ? 'border-[#0F766E] bg-[#F0FDFA] text-[#0F766E]'
                  : 'border-[#DCE2EA] bg-[#F8FAFC] text-[#64748B]'
              }`}
            >
              {segmentation.overlayVisible ? (
                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>
                {segmentation.overlayVisible ? 'Overlays On' : 'Overlays Off'}
              </span>
            </button>

            <label className="flex items-center gap-2 text-[11px] text-[#475569]">
              <span>Opacity</span>
              <input
                type="range"
                min={10}
                max={90}
                value={Math.round(segmentation.overlayOpacity * 100)}
                onChange={(e) =>
                  onUpdateSegmentation({
                    ...segmentation,
                    overlayOpacity: Number(e.target.value) / 100,
                  })
                }
                disabled={!segmentation.overlayVisible}
                aria-label="Segmentation overlay opacity"
                className="w-20 accent-[#0F766E]"
              />
              <span className="font-mono tabular-nums w-8 text-right text-[#17212D]">
                {Math.round(segmentation.overlayOpacity * 100)}%
              </span>
            </label>
          </div>
        )}

        {/* Quantitative Results Table */}
        {segmentation.results.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-[#17212D]">
                Quantitative Measurements ({segmentation.results.length})
              </p>
              {segmentation.lastTransferredAt && (
                <span className="text-[10px] font-medium text-[#15803D]">
                  Approved results transferred
                </span>
              )}
            </div>

            <div className="rounded-lg border border-[#DCE2EA] overflow-x-auto bg-white">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#DCE2EA] bg-[#F8FAFC] text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                    <th className="py-2 pl-2.5 pr-1.5">Structure</th>
                    <th className="py-2 px-1.5 text-right whitespace-nowrap">
                      Vol (cm³)
                    </th>
                    {support.isCt && (
                      <th className="py-2 px-1.5 text-right whitespace-nowrap">
                        Mean (HU)
                      </th>
                    )}
                    <th className="py-2 px-1.5">Normality</th>
                    <th className="py-2 pl-1.5 pr-2.5 text-right">Review</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE2EA] text-xs">
                  {segmentation.results.map((item) => {
                    const isSelected =
                      segmentation.selectedStructureId === item.id;
                    const effVol = getEffectiveVolume(item);
                    const effHu = getEffectiveHu(item);
                    const effNorm = getEffectiveNormality(item);
                    const normStyle = getNormalityStyle(effNorm);

                    return (
                      <tr
                        key={item.id}
                        ref={(el) => {
                          rowRefs.current[item.id] = el;
                        }}
                        onClick={() =>
                          onSelectStructure(isSelected ? null : item.id)
                        }
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[#F0FDFA]'
                            : item.reviewStatus === 'rejected'
                            ? 'bg-[#F8FAFC] opacity-65 hover:opacity-90'
                            : 'hover:bg-[#F8FAFC]'
                        }`}
                      >
                        <td className="py-2 pl-2.5 pr-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {item.supported ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  updateStructure(item.id, (prev) => ({
                                    ...prev,
                                    visibleOnOverlay: !prev.visibleOnOverlay,
                                  }));
                                }}
                                title={
                                  item.visibleOnOverlay
                                    ? 'Hide structure overlay'
                                    : 'Show structure overlay'
                                }
                                aria-label={`Toggle ${item.name} overlay`}
                                className="rounded p-0.5 hover:bg-[#E2E8F0] shrink-0"
                              >
                                <span
                                  className="block h-2.5 w-2.5 rounded-sm border border-black/20"
                                  style={{
                                    backgroundColor: item.visibleOnOverlay
                                      ? item.color
                                      : 'transparent',
                                    borderColor: item.color,
                                  }}
                                />
                              </button>
                            ) : (
                              <AlertTriangle
                                className="w-3 h-3 text-[#B45309] shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            <span
                              className={`font-medium truncate max-w-[115px] ${
                                item.reviewStatus === 'rejected'
                                  ? 'line-through text-[#64748B]'
                                  : 'text-[#17212D]'
                              }`}
                              title={item.name}
                            >
                              {item.name}
                            </span>
                          </div>
                        </td>

                        <td className="py-2 px-1.5 text-right font-mono text-[11px] tabular-nums text-[#17212D] whitespace-nowrap">
                          {item.supported && effVol !== null
                            ? effVol.toFixed(1)
                            : '—'}
                        </td>

                        {support.isCt && (
                          <td className="py-2 px-1.5 text-right font-mono text-[11px] tabular-nums text-[#17212D] whitespace-nowrap">
                            {item.supported && effHu !== null
                              ? effHu.toFixed(1)
                              : '—'}
                          </td>
                        )}

                        <td className="py-2 px-1.5">
                          {!item.supported ? (
                            <span className="text-[10px] font-medium text-[#B45309]">
                              Unsupported
                            </span>
                          ) : (
                            <span
                              className={`inline-flex items-center gap-1 text-[10px] font-semibold ${normStyle.text}`}
                              title={item.referenceCriteria}
                            >
                              {normStyle.icon}
                              <span className="truncate max-w-[84px]">
                                {effNorm}
                              </span>
                            </span>
                          )}
                        </td>

                        <td className="py-2 pl-1.5 pr-2.5 text-right whitespace-nowrap">
                          {!item.supported ? (
                            <span className="text-[10px] text-[#94A3B8]">
                              N/A
                            </span>
                          ) : (
                            <span
                              className={`text-[10px] font-semibold ${
                                item.reviewStatus === 'accepted'
                                  ? 'text-[#15803D]'
                                  : item.reviewStatus === 'corrected'
                                  ? 'text-[#2563EB]'
                                  : item.reviewStatus === 'rejected'
                                  ? 'text-[#B91C1C]'
                                  : 'text-[#64748B]'
                              }`}
                            >
                              {item.reviewStatus === 'pending'
                                ? 'Pending'
                                : item.reviewStatus === 'accepted'
                                ? 'Accepted'
                                : item.reviewStatus === 'corrected'
                                ? 'Corrected'
                                : 'Rejected'}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {!support.isCt && (
              <p className="text-[10px] text-[#64748B]">
                Mean Attenuation (HU) is displayed for supported CT studies only.
              </p>
            )}
          </div>
        )}

        {/* Selected Structure Inspection, Reference Criteria & Inline Review Controls */}
        {selectedResult && (
          <div className="rounded-lg border border-[#DCE2EA] bg-[#F8FAFC] p-3 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="h-3 w-3 rounded-sm shrink-0"
                  style={{ backgroundColor: selectedResult.color }}
                />
                <p className="text-xs font-semibold text-[#17212D] truncate">
                  {selectedResult.name}
                </p>
              </div>
              <span className="text-[10px] text-[#64748B] shrink-0">
                {selectedResult.regionLabel}
              </span>
            </div>

            {!selectedResult.supported ? (
              <div className="rounded border border-[#FDE68A] bg-[#FFFBEB] p-2.5 text-[11px] text-[#92400E]">
                {selectedResult.unsupportedReason}
              </div>
            ) : (
              <>
                <div className="space-y-1 text-[11px]">
                  <p className="font-semibold text-[#475569]">
                    Reference Criteria
                  </p>
                  <p className="text-[#17212D] leading-relaxed">
                    {selectedResult.referenceCriteria}
                  </p>
                </div>

                {selectedResult.rationale && (
                  <div className="rounded border border-[#FDE68A] bg-white p-2 text-[11px] text-[#17212D] space-y-0.5">
                    <p className="font-semibold text-[#B45309]">
                      Preliminary Assessment Rationale
                    </p>
                    <p className="leading-relaxed text-[#475569]">
                      {selectedResult.rationale}
                    </p>
                  </div>
                )}

                {selectedResult.reviewStatus === 'corrected' &&
                  selectedResult.correctionNote && (
                    <p className="text-[11px] text-[#2563EB]">
                      Radiologist correction note: {selectedResult.correctionNote}
                    </p>
                  )}

                {/* Inline Edit Form or Quick Accept / Reject / Correct Actions */}
                {editingId === selectedResult.id ? (
                  <div className="rounded border border-[#DCE2EA] bg-white p-2.5 space-y-2">
                    <p className="text-[11px] font-semibold text-[#17212D]">
                      Manual Radiologist Correction
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-[#64748B] mb-0.5">
                          Volume (cm³)
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          value={editVolume}
                          onChange={(e) => setEditVolume(e.target.value)}
                          className="w-full rounded border border-[#DCE2EA] px-2 py-1 text-xs font-mono tabular-nums focus:border-[#0F766E] focus:outline-none"
                        />
                      </div>
                      {support.isCt && (
                        <div>
                          <label className="block text-[10px] text-[#64748B] mb-0.5">
                            Mean Atten. (HU)
                          </label>
                          <input
                            type="number"
                            step="0.1"
                            value={editHu}
                            onChange={(e) => setEditHu(e.target.value)}
                            className="w-full rounded border border-[#DCE2EA] px-2 py-1 text-xs font-mono tabular-nums focus:border-[#0F766E] focus:outline-none"
                          />
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#64748B] mb-0.5">
                        Normality Assessment
                      </label>
                      <select
                        value={editNormality}
                        onChange={(e) =>
                          setEditNormality(
                            e.target.value as NormalityClassification
                          )
                        }
                        className="w-full rounded border border-[#DCE2EA] bg-white px-2 py-1 text-xs text-[#17212D] focus:border-[#0F766E] focus:outline-none"
                      >
                        {NORMALITY_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#64748B] mb-0.5">
                        Correction Note (optional)
                      </label>
                      <input
                        type="text"
                        value={editNote}
                        onChange={(e) => setEditNote(e.target.value)}
                        placeholder="e.g., Adjusted ROI excluding cyst"
                        className="w-full rounded border border-[#DCE2EA] px-2 py-1 text-xs focus:border-[#0F766E] focus:outline-none"
                      />
                    </div>
                    <div className="flex justify-end gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded border border-[#DCE2EA] bg-white px-2.5 py-1 text-[11px] font-medium text-[#17212D] hover:bg-[#F4F6F9]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(selectedResult)}
                        className="rounded bg-[#0F766E] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#115E59]"
                      >
                        Save Correction
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#DCE2EA]">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleAcceptStructure(selectedResult.id)}
                        className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
                          selectedResult.reviewStatus === 'accepted'
                            ? 'border-[#15803D] bg-[#F0FDF4] text-[#15803D]'
                            : 'border-[#DCE2EA] bg-white text-[#17212D] hover:border-[#15803D]'
                        }`}
                      >
                        <Check className="w-3 h-3" aria-hidden="true" />
                        <span>Accept</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRejectStructure(selectedResult.id)}
                        className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition-colors ${
                          selectedResult.reviewStatus === 'rejected'
                            ? 'border-[#B91C1C] bg-[#FEF2F2] text-[#B91C1C]'
                            : 'border-[#DCE2EA] bg-white text-[#17212D] hover:border-[#B91C1C]'
                        }`}
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                        <span>Reject</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStartEdit(selectedResult)}
                        className="inline-flex items-center gap-1 rounded border border-[#DCE2EA] bg-white px-2 py-1 text-[11px] font-medium text-[#17212D] hover:border-[#2563EB]"
                      >
                        <Edit3 className="w-3 h-3" aria-hidden="true" />
                        <span>Correct</span>
                      </button>
                    </div>

                    {(selectedResult.reviewStatus === 'accepted' ||
                      selectedResult.reviewStatus === 'corrected') && (
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#17212D] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedResult.includeInReport}
                          onChange={(e) =>
                            updateStructure(selectedResult.id, (prev) => ({
                              ...prev,
                              includeInReport: e.target.checked,
                            }))
                          }
                          className="rounded accent-[#0F766E]"
                        />
                        <span>Include in report</span>
                      </label>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Idle Empty State */}
        {segmentation.status === 'idle' && segmentation.results.length === 0 && support.supported && (
          <div className="rounded-lg border border-dashed border-[#DCE2EA] bg-white p-4 text-center space-y-1.5">
            <p className="text-xs font-medium text-[#17212D]">
              Ready for Simulated Segmentation
            </p>
            <p className="text-[11px] text-[#64748B] leading-relaxed">
              Select a target structure or all supported structures above and click{' '}
              <strong>Run Segmentation</strong> to preview overlays and quantitative measurements.
            </p>
          </div>
        )}
      </div>

      {/* Bottom Footer: Review Results Action & Explicit Report Approval */}
      {supportedResults.length > 0 && (
        <div className="border-t border-[#DCE2EA] bg-[#F8FAFC] p-3 space-y-2.5 shrink-0">
          {!reviewDrawerOpen ? (
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] text-[#64748B] tabular-nums">
                {pendingCount > 0
                  ? `${pendingCount} structure(s) pending review`
                  : `${selectedForReport.length} selected for report`}
              </div>
              <button
                type="button"
                onClick={() => setReviewDrawerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#17212D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1F2D3D] transition-colors whitespace-nowrap"
              >
                <ClipboardCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Review Results</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#17212D]">
                  Review & Approve for Structured Report
                </p>
                <div className="flex items-center gap-2">
                  {pendingCount > 0 && (
                    <button
                      type="button"
                      onClick={handleAcceptAllPending}
                      className="text-[11px] font-medium text-[#0F766E] hover:underline"
                    >
                      Accept all pending
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setReviewDrawerOpen(false)}
                    className="rounded p-0.5 text-[#64748B] hover:text-[#17212D]"
                    aria-label="Close review summary"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Per-structure Include selector checklist */}
              <div className="max-h-28 overflow-y-auto clinical-scroll rounded border border-[#DCE2EA] bg-white divide-y divide-[#DCE2EA]">
                {supportedResults.map((item) => {
                  const canInclude =
                    item.reviewStatus === 'accepted' ||
                    item.reviewStatus === 'corrected';
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
                    >
                      <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!canInclude}
                          checked={canInclude && item.includeInReport}
                          onChange={(e) =>
                            updateStructure(item.id, (prev) => ({
                              ...prev,
                              includeInReport: e.target.checked,
                            }))
                          }
                          className="rounded accent-[#0F766E]"
                        />
                        <span className="truncate font-medium text-[#17212D]">
                          {item.name}
                        </span>
                      </label>
                      <div className="flex items-center gap-1 shrink-0">
                        {item.reviewStatus === 'pending' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleAcceptStructure(item.id)}
                              className="rounded border border-[#BBF7D0] bg-[#F0FDF4] px-1.5 py-0.5 text-[10px] font-medium text-[#15803D]"
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRejectStructure(item.id)}
                              className="rounded border border-[#FECACA] bg-[#FEF2F2] px-1.5 py-0.5 text-[10px] font-medium text-[#B91C1C]"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {item.reviewStatus !== 'pending' && (
                          <span className="text-[10px] text-[#64748B] capitalize">
                            {item.reviewStatus}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Explicit Radiologist Approval Gate */}
              <label className="flex items-start gap-2 text-[11px] text-[#17212D] cursor-pointer">
                <input
                  type="checkbox"
                  checked={segmentation.radiologistApprovalConfirmed}
                  disabled={selectedForReport.length === 0 || isReportLocked}
                  onChange={(e) =>
                    onUpdateSegmentation({
                      ...segmentation,
                      radiologistApprovalConfirmed: e.target.checked,
                    })
                  }
                  className="mt-0.5 rounded accent-[#0F766E]"
                />
                <span>
                  I have reviewed these measurements and approve appending{' '}
                  <strong>{selectedForReport.length}</strong> selected item(s) to Findings without overwriting existing text.
                </span>
              </label>

              {isReportLocked && (
                <p className="text-[11px] text-[#B45309]">
                  Report is finalized (Done). Create an addendum in Structured Report to insert measurements.
                </p>
              )}

              <button
                type="button"
                onClick={handleTransferApproved}
                disabled={
                  isReportLocked ||
                  selectedForReport.length === 0 ||
                  !segmentation.radiologistApprovalConfirmed
                }
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F766E] px-3 py-2 text-xs font-semibold text-white hover:bg-[#115E59] disabled:bg-[#E2E8F0] disabled:text-[#64748B] disabled:cursor-not-allowed transition-colors"
              >
                <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Approve & Insert into Findings</span>
              </button>
            </div>
          )}
        </div>
      )}
    </aside>
  );
};
