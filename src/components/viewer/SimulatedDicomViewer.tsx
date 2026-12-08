import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Contrast,
  Hand,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Ruler,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ExaminationRecord,
  OverlayGeometry,
  PhantomType,
  SegmentationStructureResult,
  StudySegmentationState,
  StudySeries,
} from '../../types/octray';
import { createInitialSegmentationState } from '../../services/segmentationEngine';
import { getUploadedSliceRgba } from '../../services/imagingUploadParser';
import { SegmentationAnalysisPanel } from './SegmentationAnalysisPanel';

interface SimulatedDicomViewerProps {
  exam: ExaminationRecord;
  segmentationOpen: boolean;
  onToggleSegmentationPanel: (open?: boolean) => void;
  onUpdateSegmentation: (next: StudySegmentationState) => void;
  onTransferSegmentationToReport: (
    htmlBlock: string,
    includedCount: number,
    nextSegmentation: StudySegmentationState
  ) => void;
  isReportLocked: boolean;
  onNotify: (
    title: string,
    description?: string,
    tone?: 'success' | 'info' | 'warning' | 'error'
  ) => void;
}

type ViewerTool = 'pan' | 'wl' | 'measure';

interface MeasureLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function renderPhantomBuffer(
  phantom: PhantomType,
  sliceIndex: number,
  totalSlices: number
): Uint8ClampedArray {
  const size = 384;
  const offscreen = document.createElement('canvas');
  offscreen.width = size;
  offscreen.height = size;
  const ctx = offscreen.getContext('2d');
  if (!ctx) return new Uint8ClampedArray(size * size * 4);

  const cx = size / 2;
  const cy = size / 2;
  const t = totalSlices > 1 ? sliceIndex / (totalSlices - 1) : 0.5; // 0..1

  // Pure air / background
  ctx.fillStyle = '#050505';
  ctx.fillRect(0, 0, size, size);

  if (phantom === 'chest-pa') {
    // Thoracic soft tissue silhouette
    const bodyGrad = ctx.createRadialGradient(cx, cy + 10, 30, cx, cy + 10, 175);
    bodyGrad.addColorStop(0, '#5a5a5a');
    bodyGrad.addColorStop(0.75, '#424242');
    bodyGrad.addColorStop(1, '#121212');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 25, 132, 148, 0, 0, Math.PI * 2);
    ctx.fill();

    // Clavicles / shoulders
    ctx.strokeStyle = '#d4d4d4';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(cx - 18, 68);
    ctx.quadraticCurveTo(cx - 72, 54, cx - 122, 82);
    ctx.moveTo(cx + 18, 68);
    ctx.quadraticCurveTo(cx + 72, 54, cx + 122, 82);
    ctx.stroke();

    // Lung fields (darker air-filled parenchyma)
    const drawLung = (side: -1 | 1) => {
      const lx = cx + side * 52;
      const lungGrad = ctx.createRadialGradient(lx, cy - 8, 10, lx, cy + 5, 76);
      lungGrad.addColorStop(0, '#161616');
      lungGrad.addColorStop(0.8, '#222222');
      lungGrad.addColorStop(1, '#383838');
      ctx.fillStyle = lungGrad;
      ctx.beginPath();
      ctx.moveTo(cx + side * 14, 72);
      ctx.bezierCurveTo(
        cx + side * 88,
        74,
        cx + side * 108,
        158,
        cx + side * 102,
        255
      );
      ctx.quadraticCurveTo(cx + side * 58, 245, cx + side * 16, 252);
      ctx.closePath();
      ctx.fill();
    };
    drawLung(-1);
    drawLung(1);

    // Subtle pulmonary vascular markings
    ctx.strokeStyle = 'rgba(130,130,130,0.22)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 14; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const angle = -0.7 + (i % 7) * 0.25;
      ctx.beginPath();
      ctx.moveTo(cx + side * 22, 155);
      ctx.quadraticCurveTo(
        cx + side * 55,
        155 + Math.sin(angle) * 40,
        cx + side * 85,
        155 + Math.sin(angle) * 70
      );
      ctx.stroke();
    }

    // Rib arches
    ctx.strokeStyle = 'rgba(205,205,205,0.34)';
    ctx.lineWidth = 4.5;
    for (let r = 0; r < 7; r++) {
      const ry = 88 + r * 24;
      ctx.beginPath();
      ctx.ellipse(cx, ry + 10, 96 + r * 2.5, 16, 0, Math.PI * 1.05, Math.PI * 1.95);
      ctx.stroke();
    }

    // Spine column
    ctx.fillStyle = 'rgba(215,215,215,0.48)';
    ctx.fillRect(cx - 12, 58, 24, 215);

    // Cardiomediastinal silhouette (shifted left)
    const heartGrad = ctx.createRadialGradient(cx + 12, 198, 12, cx + 10, 198, 62);
    heartGrad.addColorStop(0, '#c8c8c8');
    heartGrad.addColorStop(1, '#8c8c8c');
    ctx.fillStyle = heartGrad;
    ctx.beginPath();
    ctx.ellipse(cx + 14, 198, 42, 52, -0.22, 0, Math.PI * 2);
    ctx.fill();

    // Hemidiaphragms
    ctx.fillStyle = '#9a9a9a';
    ctx.beginPath();
    ctx.moveTo(cx - 115, 255);
    ctx.quadraticCurveTo(cx - 58, 232, cx, 256);
    ctx.quadraticCurveTo(cx + 58, 239, cx + 115, 260);
    ctx.lineTo(cx + 125, 340);
    ctx.lineTo(cx - 125, 340);
    ctx.closePath();
    ctx.fill();
  } else if (phantom === 'chest-lat') {
    ctx.fillStyle = '#3b3b3b';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 12, 92, 146, 0, 0, Math.PI * 2);
    ctx.fill();

    // Posterior thoracic spine
    ctx.fillStyle = '#b8b8b8';
    for (let v = 0; v < 10; v++) {
      ctx.fillRect(cx + 42, 74 + v * 20, 22, 16);
    }
    // Retrocardiac & retrosternal lung space
    ctx.fillStyle = '#1d1d1d';
    ctx.beginPath();
    ctx.ellipse(cx - 8, cy - 6, 56, 98, 0.08, 0, Math.PI * 2);
    ctx.fill();
    // Anterior cardiac shadow
    ctx.fillStyle = '#969696';
    ctx.beginPath();
    ctx.ellipse(cx - 28, cy + 32, 34, 48, 0.15, 0, Math.PI * 2);
    ctx.fill();
    // Sternum
    ctx.strokeStyle = '#d0d0d0';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(cx - 64, 88);
    ctx.lineTo(cx - 58, 226);
    ctx.stroke();
  } else if (phantom === 'ct-head') {
    const scaleFactor = 0.72 + Math.sin(t * Math.PI) * 0.3;
    const rx = 108 * scaleFactor;
    const ry = 128 * scaleFactor;

    // Outer scalp soft tissue
    ctx.fillStyle = '#4c4c4c';
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx + 9, ry + 9, 0, 0, Math.PI * 2);
    ctx.fill();

    // High-attenuation calvarium (bone)
    ctx.fillStyle = '#ececec';
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx + 3, ry + 3, 0, 0, Math.PI * 2);
    ctx.fill();

    // Brain parenchyma
    const brainGrad = ctx.createRadialGradient(cx, cy, 12, cx, cy, ry);
    brainGrad.addColorStop(0, '#787878');
    brainGrad.addColorStop(0.75, '#8a8a8a');
    brainGrad.addColorStop(0.95, '#646464');
    brainGrad.addColorStop(1, '#464646');
    ctx.fillStyle = brainGrad;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx - 5, ry - 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Falx cerebri / midline
    ctx.strokeStyle = '#a4a4a4';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx, cy - ry + 10);
    ctx.lineTo(cx, cy + ry - 10);
    ctx.stroke();

    // Sulcal folds
    ctx.strokeStyle = 'rgba(40,40,40,0.45)';
    ctx.lineWidth = 2;
    for (let s = 0; s < 12; s++) {
      const ang = (s / 12) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * (rx - 9), cy + Math.sin(ang) * (ry - 9));
      ctx.lineTo(cx + Math.cos(ang) * (rx - 22), cy + Math.sin(ang) * (ry - 22));
      ctx.stroke();
    }

    // Lateral ventricles (visible mid-slices)
    if (t > 0.25 && t < 0.72) {
      const ventScale = Math.sin(((t - 0.25) / 0.47) * Math.PI);
      ctx.fillStyle = '#202020';
      ctx.beginPath();
      ctx.ellipse(cx - 13, cy - 8, 8 * ventScale, 26 * ventScale, -0.25, 0, Math.PI * 2);
      ctx.ellipse(cx + 13, cy - 8, 8 * ventScale, 26 * ventScale, 0.25, 0, Math.PI * 2);
      ctx.fill();
    }

    // Skull base air sinuses on lower slices
    if (t <= 0.25) {
      ctx.fillStyle = '#121212';
      ctx.beginPath();
      ctx.ellipse(cx - 22, cy - 46, 14, 18, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 22, cy - 46, 14, 18, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (phantom === 'mri-knee') {
    const offset = (t - 0.5) * 32;
    // Soft tissue envelope
    ctx.fillStyle = '#404040';
    ctx.beginPath();
    ctx.roundRect(cx - 88, 36, 176, 312, 42);
    ctx.fill();

    // Distal femur
    const femurGrad = ctx.createLinearGradient(cx, 48, cx, 184);
    femurGrad.addColorStop(0, '#bcbcbc');
    femurGrad.addColorStop(1, '#d8d8d8');
    ctx.fillStyle = femurGrad;
    ctx.beginPath();
    ctx.moveTo(cx - 32, 42);
    ctx.lineTo(cx + 34, 42);
    ctx.lineTo(cx + 44, 145);
    ctx.quadraticCurveTo(cx + 52, 186, cx + 6, 190);
    ctx.quadraticCurveTo(cx - 46, 186, cx - 38, 145);
    ctx.closePath();
    ctx.fill();

    // Proximal tibia
    ctx.fillStyle = '#cfcfcf';
    ctx.beginPath();
    ctx.moveTo(cx - 42 + offset * 0.1, 206);
    ctx.quadraticCurveTo(cx, 198, cx + 44 + offset * 0.1, 206);
    ctx.lineTo(cx + 34, 342);
    ctx.lineTo(cx - 30, 342);
    ctx.closePath();
    ctx.fill();

    // Patella
    ctx.fillStyle = '#d2d2d2';
    ctx.beginPath();
    ctx.ellipse(cx - 60, 158, 15, 28, -0.1, 0, Math.PI * 2);
    ctx.fill();

    // Meniscus triangles (low signal)
    ctx.fillStyle = '#181818';
    ctx.beginPath();
    ctx.moveTo(cx - 40, 192);
    ctx.lineTo(cx - 18, 198);
    ctx.lineTo(cx - 40, 204);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(cx + 42, 192);
    ctx.lineTo(cx + 18, 198);
    ctx.lineTo(cx + 42, 204);
    ctx.closePath();
    ctx.fill();

    // Cruciate ligament oblique band
    if (t > 0.35 && t < 0.65) {
      ctx.strokeStyle = '#242424';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(cx + 16, 174);
      ctx.lineTo(cx - 14, 206);
      ctx.stroke();
    }
  } else if (phantom === 'ct-abdomen') {
    // Abdominal contour
    ctx.fillStyle = '#383838';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 8, 142, 114, 0, 0, Math.PI * 2);
    ctx.fill();

    // Peritoneal cavity
    ctx.fillStyle = '#525252';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 4, 122, 95, 0, 0, Math.PI * 2);
    ctx.fill();

    // Vertebral body posteriorly
    ctx.fillStyle = '#ededed';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 68, 20, 18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2a2a2a';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 70, 7, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Liver (patient right = viewer left)
    ctx.fillStyle = '#8d8d8d';
    ctx.beginPath();
    ctx.ellipse(cx - 56, cy - 12, 46, 54, 0.35, 0, Math.PI * 2);
    ctx.fill();

    // Spleen (patient left = viewer right)
    ctx.fillStyle = '#8f8f8f';
    ctx.beginPath();
    ctx.ellipse(cx + 76, cy + 8, 22, 34, -0.3, 0, Math.PI * 2);
    ctx.fill();

    // Kidneys
    if (t > 0.3) {
      ctx.fillStyle = '#9e9e9e';
      ctx.beginPath();
      ctx.ellipse(cx - 42, cy + 44, 18, 22, 0.3, 0, Math.PI * 2);
      ctx.ellipse(cx + 42, cy + 44, 18, 22, -0.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Contrast-enhanced aorta
    ctx.fillStyle = '#e2e2e2';
    ctx.beginPath();
    ctx.arc(cx + 6, cy + 42, 8, 0, Math.PI * 2);
    ctx.fill();

    // Bowel gas pockets
    ctx.fillStyle = '#181818';
    ctx.beginPath();
    ctx.ellipse(cx + 12 + Math.sin(t * 6) * 8, cy - 26, 22, 14, 0.2, 0, Math.PI * 2);
    ctx.ellipse(cx - 10, cy + 8, 14, 11, -0.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (phantom === 'mri-spine') {
    const shift = (t - 0.5) * 14;
    // Paraspinal soft tissues
    ctx.fillStyle = '#444444';
    ctx.fillRect(cx - 95, 24, 190, 336);

    // Spinal canal (bright CSF on T2)
    ctx.fillStyle = '#d4d4d4';
    ctx.beginPath();
    ctx.moveTo(cx + 12 + shift * 0.3, 30);
    ctx.quadraticCurveTo(cx + 22, cy, cx + 6 + shift * 0.3, 355);
    ctx.lineTo(cx + 32 + shift * 0.3, 355);
    ctx.quadraticCurveTo(cx + 46, cy, cx + 36 + shift * 0.3, 30);
    ctx.closePath();
    ctx.fill();

    // Cauda equina nerve roots
    ctx.strokeStyle = '#626262';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx + 23, 35);
    ctx.quadraticCurveTo(cx + 33, cy, cx + 19, 345);
    ctx.stroke();

    // Lumbar vertebral bodies & intervertebral discs
    for (let v = 0; v < 6; v++) {
      const vy = 42 + v * 52;
      const curveX = Math.sin((v / 5) * Math.PI) * 10;
      ctx.fillStyle = '#8b8b8b';
      ctx.beginPath();
      ctx.roundRect(cx - 38 + curveX, vy, 44, 38, 4);
      ctx.fill();

      // Intervertebral disc
      if (v < 5) {
        ctx.fillStyle = v === 3 ? '#5c5c5c' : '#b8b8b8'; // mild L4-L5 desiccation hint
        ctx.beginPath();
        ctx.roundRect(cx - 36 + curveX, vy + 40, 40, 10, 3);
        ctx.fill();
      }

      // Spinous processes
      ctx.fillStyle = '#737373';
      ctx.beginPath();
      ctx.roundRect(cx + 40 + curveX * 0.4, vy + 10, 34, 14, 3);
      ctx.fill();
    }
  }

  // Add subtle quantum noise for realistic radiological grain
  const imgData = ctx.getImageData(0, 0, size, size);
  const data = imgData.data;
  let seed = (sliceIndex + 1) * 1337;
  for (let i = 0; i < data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const n = ((seed & 0xff) / 255 - 0.5) * 8;
    const v = Math.max(0, Math.min(255, data[i] + n));
    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
  }
  return data;
}

export const SimulatedDicomViewer: React.FC<SimulatedDicomViewerProps> = ({
  exam,
  segmentationOpen,
  onToggleSegmentationPanel,
  onUpdateSegmentation,
  onTransferSegmentationToReport,
  isReportLocked,
  onNotify,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const segmentation = useMemo(
    () => createInitialSegmentationState(exam),
    [exam]
  );

  const [selectedSeriesId, setSelectedSeriesId] = useState<string>(
    exam.series[0]?.id ?? ''
  );
  const activeSeries: StudySeries = useMemo(
    () => exam.series.find((s) => s.id === selectedSeriesId) ?? exam.series[0],
    [exam.series, selectedSeriesId]
  );

  const [sliceIndex, setSliceIndex] = useState<number>(
    Math.floor((activeSeries?.sliceCount ?? 1) / 2)
  );
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [ww, setWw] = useState<number>(activeSeries?.defaultWW ?? 220);
  const [wl, setWl] = useState<number>(activeSeries?.defaultWL ?? 120);
  const [inverted, setInverted] = useState<boolean>(false);
  const [tool, setTool] = useState<ViewerTool>('pan');
  const [cinePlaying, setCinePlaying] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [measureLines, setMeasureLines] = useState<MeasureLine[]>([]);
  const [pendingPoint, setPendingPoint] = useState<{ x: number; y: number } | null>(null);
  const [showWlControls, setShowWlControls] = useState<boolean>(false);
  const didDragRef = useRef<boolean>(false);

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
    origWW: number;
    origWL: number;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    origPanX: 0,
    origPanY: 0,
    origWW: 220,
    origWL: 120,
  });

  // Reset when exam changes
  useEffect(() => {
    const first = exam.series[0];
    setSelectedSeriesId(first?.id ?? '');
    setSliceIndex(Math.floor((first?.sliceCount ?? 1) / 2));
    setWw(first?.defaultWW ?? 220);
    setWl(first?.defaultWL ?? 120);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setInverted(false);
    setCinePlaying(false);
    setMeasureLines([]);
    setPendingPoint(null);
  }, [exam.id, exam.series]);

  // Update when series changes
  const handleSelectSeries = (series: StudySeries) => {
    setSelectedSeriesId(series.id);
    setSliceIndex(Math.floor(series.sliceCount / 2));
    setWw(series.defaultWW);
    setWl(series.defaultWL);
    setCinePlaying(false);
  };

  // Cine loop
  useEffect(() => {
    if (!cinePlaying || !activeSeries || activeSeries.sliceCount <= 1) return;
    const timer = window.setInterval(() => {
      setSliceIndex((prev) => (prev + 1) % activeSeries.sliceCount);
    }, 180);
    return () => window.clearInterval(timer);
  }, [cinePlaying, activeSeries]);

  // Compute raw slice buffer from uploaded DICOM/NIfTI volume or simulated phantom
  const uploadedSliceRgba = useMemo(() => {
    if (!activeSeries?.uploadedVolumeId) return null;
    return getUploadedSliceRgba(activeSeries.uploadedVolumeId, sliceIndex);
  }, [activeSeries, sliceIndex]);

  const rawBuffer = useMemo(() => {
    if (uploadedSliceRgba) return uploadedSliceRgba;
    if (!activeSeries) return new Uint8ClampedArray(384 * 384 * 4);
    return renderPhantomBuffer(
      activeSeries.phantomType,
      sliceIndex,
      activeSeries.sliceCount
    );
  }, [uploadedSliceRgba, activeSeries, sliceIndex]);

  // Apply WW/WL LUT & Invert and draw to canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = 384;
    const imgData = ctx.createImageData(size, size);
    const dst = imgData.data;

    const minVal = wl - ww / 2;
    const maxVal = wl + ww / 2;
    const span = Math.max(1, maxVal - minVal);

    for (let i = 0; i < rawBuffer.length; i += 4) {
      const raw = rawBuffer[i];
      let norm = ((raw - minVal) / span) * 255;
      if (norm < 0) norm = 0;
      if (norm > 255) norm = 255;
      if (inverted) norm = 255 - norm;

      dst[i] = norm;
      dst[i + 1] = norm;
      dst[i + 2] = norm;
      dst[i + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
  }, [rawBuffer, ww, wl, inverted]);

  const handleResetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setWw(activeSeries?.defaultWW ?? 220);
    setWl(activeSeries?.defaultWL ?? 120);
    setInverted(false);
    setMeasureLines([]);
    setPendingPoint(null);
  }, [activeSeries]);

  const toggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) return;
    if (!document.fullscreenElement) {
      if (el.requestFullscreen) {
        el.requestFullscreen().catch(() => {
          setIsFullscreen((prev) => !prev);
        });
      } else {
        setIsFullscreen((prev) => !prev);
      }
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    didDragRef.current = false;
    if (tool === 'measure') {
      const rect = e.currentTarget.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 100;
      const y = ((e.clientY - rect.top) / rect.height) * 100;
      if (!pendingPoint) {
        setPendingPoint({ x, y });
      } else {
        setMeasureLines((prev) => [
          ...prev,
          { x1: pendingPoint.x, y1: pendingPoint.y, x2: x, y2: y },
        ]);
        setPendingPoint(null);
      }
      return;
    }

    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
      origWW: ww,
      origWL: wl,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 4) {
      didDragRef.current = true;
    }

    if (tool === 'pan') {
      setPan({
        x: dragRef.current.origPanX + dx,
        y: dragRef.current.origPanY + dy,
      });
    } else if (tool === 'wl') {
      setWw(Math.max(20, Math.min(400, Math.round(dragRef.current.origWW + dx * 1.2))));
      setWl(Math.max(10, Math.min(245, Math.round(dragRef.current.origWL - dy * 0.8))));
    }
  };

  const handleMouseUp = () => {
    dragRef.current.active = false;
  };

  const handleSelectStructure = useCallback(
    (structureId: string | null) => {
      onUpdateSegmentation({
        ...segmentation,
        selectedStructureId: structureId,
      });

      if (structureId && activeSeries && activeSeries.sliceCount > 1) {
        const target = segmentation.results.find((r) => r.id === structureId);
        if (target?.sliceRange) {
          const [minSlice, maxSlice] = target.sliceRange;
          const clampedMin = Math.max(0, Math.min(activeSeries.sliceCount - 1, minSlice));
          const clampedMax = Math.max(0, Math.min(activeSeries.sliceCount - 1, maxSlice));
          if (sliceIndex < clampedMin || sliceIndex > clampedMax) {
            setSliceIndex(Math.floor((clampedMin + clampedMax) / 2));
          }
        }
      }
    },
    [segmentation, onUpdateSegmentation, activeSeries, sliceIndex]
  );

  const visibleOverlays = useMemo(() => {
    if (!segmentation.overlayVisible || segmentation.results.length === 0) {
      return [];
    }
    return segmentation.results.filter((item) => {
      if (!item.supported || !item.visibleOnOverlay || !item.geometry) {
        return false;
      }
      if (item.reviewStatus === 'rejected') return false;
      if (item.sliceRange && activeSeries && activeSeries.sliceCount > 1) {
        const [minSlice, maxSlice] = item.sliceRange;
        if (sliceIndex < minSlice || sliceIndex > maxSlice) {
          return false;
        }
      }
      return true;
    });
  }, [segmentation, activeSeries, sliceIndex]);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!activeSeries) return;
    if (activeSeries.sliceCount > 1) {
      e.preventDefault();
      const delta = e.deltaY > 0 ? 1 : -1;
      setSliceIndex((prev) =>
        Math.max(0, Math.min(activeSeries.sliceCount - 1, prev + delta))
      );
    }
  };

  const applyPreset = (presetName: string) => {
    if (presetName === 'Default') {
      setWw(activeSeries?.defaultWW ?? 220);
      setWl(activeSeries?.defaultWL ?? 120);
    } else if (presetName === 'Lung') {
      setWw(180);
      setWl(65);
    } else if (presetName === 'Bone') {
      setWw(120);
      setWl(175);
    } else if (presetName === 'Soft Tissue') {
      setWw(150);
      setWl(110);
    }
  };

  return (
    <div
      ref={containerRef}
      className={`flex flex-col bg-[#0B1117] text-[#E2E8F0] border border-[#1E293B] overflow-hidden ${
        isFullscreen ? 'fixed inset-0 z-50 rounded-none' : 'h-full rounded-lg'
      }`}
    >
      {/* Top Workstation Viewer Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E293B] bg-[#111923] px-3 py-2">
        <div className="flex items-center gap-1.5">
          {/* Tool selection */}
          <button
            type="button"
            onClick={() => setTool('pan')}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tool === 'pan'
                ? 'bg-[#0F766E] text-white'
                : 'text-[#CBD5E1] hover:bg-[#1E293B]'
            }`}
            title="Pan image (click and drag)"
          >
            <Hand className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Pan</span>
          </button>
          <button
            type="button"
            onClick={() => setTool('wl')}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tool === 'wl'
                ? 'bg-[#0F766E] text-white'
                : 'text-[#CBD5E1] hover:bg-[#1E293B]'
            }`}
            title="Window / Level drag (drag horizontally for WW, vertically for WL)"
          >
            <Contrast className="w-3.5 h-3.5" aria-hidden="true" />
            <span>W/L</span>
          </button>
          <button
            type="button"
            onClick={() => setTool('measure')}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tool === 'measure'
                ? 'bg-[#0F766E] text-white'
                : 'text-[#CBD5E1] hover:bg-[#1E293B]'
            }`}
            title="Simulated distance ruler (click two points)"
          >
            <Ruler className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Measure</span>
          </button>

          <div className="h-4 w-px bg-[#243242] mx-1" aria-hidden="true" />

          {/* Zoom controls */}
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.2).toFixed(1)))}
            className="rounded p-1.5 text-[#CBD5E1] hover:bg-[#1E293B]"
            aria-label="Zoom out"
            title="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[11px] font-mono tabular-nums text-[#94A3B8] min-w-[38px] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(3.5, +(z + 0.2).toFixed(1)))}
            className="rounded p-1.5 text-[#CBD5E1] hover:bg-[#1E293B]"
            aria-label="Zoom in"
            title="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setInverted((prev) => !prev)}
            className={`rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
              inverted
                ? 'bg-[#2563EB] text-white'
                : 'text-[#CBD5E1] hover:bg-[#1E293B]'
            }`}
            title="Invert grayscale LUT"
          >
            Invert
          </button>

          <button
            type="button"
            onClick={() => setShowWlControls((prev) => !prev)}
            className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
              showWlControls
                ? 'bg-[#1E293B] text-white'
                : 'text-[#CBD5E1] hover:bg-[#1E293B]'
            }`}
            title="Window / Level sliders & presets"
          >
            <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
            <span>Presets</span>
          </button>

          <div className="h-4 w-px bg-[#243242] mx-1" aria-hidden="true" />

          <button
            type="button"
            onClick={() => onToggleSegmentationPanel()}
            className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              segmentationOpen
                ? 'bg-[#0F766E] text-white'
                : 'text-[#CBD5E1] hover:bg-[#1E293B]'
            }`}
            title="AI-Powered Segmentation & Quantitative Analysis (TotalSegmentator-style Demo)"
          >
            <Layers className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Segmentation & Analysis</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {activeSeries && activeSeries.sliceCount > 1 && (
            <button
              type="button"
              onClick={() => setCinePlaying((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-[#CBD5E1] hover:bg-[#1E293B] whitespace-nowrap"
              title={cinePlaying ? 'Pause cine loop' : 'Play cine loop'}
            >
              {cinePlaying ? (
                <Pause className="w-3.5 h-3.5 text-[#5EEAD4]" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>Cine</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleResetView}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-[#CBD5E1] hover:bg-[#1E293B] whitespace-nowrap"
            title="Reset zoom, pan, and W/L"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="rounded p-1.5 text-[#CBD5E1] hover:bg-[#1E293B]"
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen viewer'}
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen viewer'}
          >
            {isFullscreen ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Expandable W/L Sliders & Presets Bar */}
      {showWlControls && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E293B] bg-[#0F1722] px-3 py-2 text-xs">
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2 text-[#94A3B8]">
              <span>WW</span>
              <input
                type="range"
                min={20}
                max={400}
                value={ww}
                onChange={(e) => setWw(Number(e.target.value))}
                className="w-24 accent-[#0F766E]"
              />
              <span className="font-mono tabular-nums text-[#E2E8F0] w-8">{ww}</span>
            </label>
            <label className="flex items-center gap-2 text-[#94A3B8]">
              <span>WL</span>
              <input
                type="range"
                min={10}
                max={245}
                value={wl}
                onChange={(e) => setWl(Number(e.target.value))}
                className="w-24 accent-[#0F766E]"
              />
              <span className="font-mono tabular-nums text-[#E2E8F0] w-8">{wl}</span>
            </label>
          </div>
          <div className="flex items-center gap-1.5">
            {['Default', 'Lung', 'Bone', 'Soft Tissue'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => applyPreset(preset)}
                className="rounded border border-[#2C3A4A] bg-[#17212D] px-2 py-1 text-[11px] text-[#CBD5E1] hover:border-[#0F766E] hover:text-white transition-colors"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Viewer + Collapsible Segmentation & Analysis Side Panel */}
      <div className="flex flex-1 min-h-0 flex-col lg:flex-row overflow-hidden">
        <div className="flex flex-1 min-w-0 min-h-0 flex-col overflow-hidden">
          {/* Main Dark DICOM Viewport */}
          <div
            className={`relative flex-1 min-h-[300px] flex items-center justify-center overflow-hidden select-none bg-black ${
              tool === 'pan'
                ? 'cursor-grab active:cursor-grabbing'
                : tool === 'wl'
                ? 'cursor-ns-resize'
                : 'cursor-crosshair'
            }`}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
            onWheel={handleWheel}
          >
            {/* Top-Left DICOM Overlay */}
            <div className="pointer-events-none absolute top-3 left-3 z-10 space-y-0.5 text-[11px] font-mono leading-tight text-[#CBD5E1]/90">
              <p className="text-[#5EEAD4] font-semibold">
                {uploadedSliceRgba
                  ? `UPLOADED ${activeSeries?.sourceFormat ?? 'IMAGING'} STUDY${
                      activeSeries?.dimensionsLabel
                        ? ` · ${activeSeries.dimensionsLabel}`
                        : ''
                    }`
                  : activeSeries?.uploadedVolumeId
                  ? 'UPLOADED VOLUME EXPIRED — FALLBACK DEMO PHANTOM'
                  : 'SIMULATED IMAGING STUDY — DEMO ONLY'}
              </p>
              <p>
                {exam.patientName} · {exam.patientId}
              </p>
              <p className="text-[#94A3B8]">
                {exam.modality} · {activeSeries?.name}
              </p>
            </div>

            {/* Top-Right Overlay */}
            <div className="pointer-events-none absolute top-3 right-3 z-10 text-right space-y-0.5 text-[11px] font-mono leading-tight text-[#CBD5E1]/90 tabular-nums">
              <p>{exam.institutionName}</p>
              <p className="text-[#94A3B8]">Acc: {exam.accessionNumber}</p>
              <p className="text-[#94A3B8]">
                IM {sliceIndex + 1} / {activeSeries?.sliceCount ?? 1}
              </p>
            </div>

            {/* Anatomical Orientation Markers */}
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-mono font-semibold text-[#94A3B8]/80">
              R
            </span>
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono font-semibold text-[#94A3B8]/80">
              L
            </span>

            {/* Rendered Phantom Canvas + Synchronized SVG Anatomical Overlays */}
            <div
              className="relative aspect-square w-[min(340px,86%)] sm:w-[min(384px,88%)] transition-transform duration-75"
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              }}
            >
              <canvas
                ref={canvasRef}
                width={384}
                height={384}
                className="w-full h-full object-contain block"
              />

              {visibleOverlays.length > 0 && (
                <svg
                  className="absolute inset-0 w-full h-full"
                  viewBox="0 0 384 384"
                  aria-label="Segmentation overlays"
                >
                  {visibleOverlays.map((item) => {
                    const isSelected = segmentation.selectedStructureId === item.id;
                    const fillOpacity = isSelected
                      ? Math.min(0.85, segmentation.overlayOpacity + 0.22)
                      : segmentation.overlayOpacity;
                    const strokeOpacity = isSelected ? 1 : 0.85;
                    const strokeWidth = isSelected ? 2.5 : 1.4;

                    return (
                      <SegmentationOverlayShape
                        key={item.id}
                        item={item}
                        isSelected={isSelected}
                        fillOpacity={fillOpacity}
                        strokeOpacity={strokeOpacity}
                        strokeWidth={strokeWidth}
                        onSelect={() => {
                          if (didDragRef.current || tool === 'measure') return;
                          handleSelectStructure(isSelected ? null : item.id);
                        }}
                      />
                    );
                  })}
                </svg>
              )}
            </div>

            {/* Simulated Ruler Overlay */}
            {(measureLines.length > 0 || pendingPoint) && (
              <svg
                className="pointer-events-none absolute inset-0 w-full h-full z-10"
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
              >
                {measureLines.map((line, idx) => {
                  const distMm = Math.round(
                    Math.hypot(line.x2 - line.x1, line.y2 - line.y1) * 2.4
                  );
                  const mx = (line.x1 + line.x2) / 2;
                  const my = (line.y1 + line.y2) / 2;
                  return (
                    <g key={idx}>
                      <line
                        x1={line.x1}
                        y1={line.y1}
                        x2={line.x2}
                        y2={line.y2}
                        stroke="#5EEAD4"
                        strokeWidth="0.45"
                      />
                      <circle cx={line.x1} cy={line.y1} r="0.7" fill="#5EEAD4" />
                      <circle cx={line.x2} cy={line.y2} r="0.7" fill="#5EEAD4" />
                      <text
                        x={mx + 1}
                        y={my - 1}
                        fill="#5EEAD4"
                        fontSize="2.6"
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        ~{distMm} mm (sim)
                      </text>
                    </g>
                  );
                })}
                {pendingPoint && (
                  <circle cx={pendingPoint.x} cy={pendingPoint.y} r="0.8" fill="#5EEAD4" />
                )}
              </svg>
            )}

            {/* Bottom-Left Overlay */}
            <div className="pointer-events-none absolute bottom-3 left-3 z-10 text-[11px] font-mono text-[#94A3B8] tabular-nums">
              WW: {ww} · WL: {wl} · Zoom: {Math.round(zoom * 100)}%
            </div>

            {/* Bottom-Right Calibration Note */}
            <div className="pointer-events-none absolute bottom-3 right-3 z-10 text-[11px] font-mono text-[#94A3B8]">
              {tool === 'measure'
                ? 'Click 2 points to place simulated ruler'
                : tool === 'wl'
                ? 'Drag vertically/horizontally to adjust W/L'
                : visibleOverlays.length > 0
                ? 'Click overlay to inspect structure'
                : activeSeries && activeSeries.sliceCount > 1
                ? 'Scroll wheel to step slices'
                : 'Simulated single-view projection'}
            </div>
          </div>

          {/* Slice Navigation Bar */}
          {activeSeries && activeSeries.sliceCount > 1 && (
            <div className="flex items-center gap-3 border-t border-[#1E293B] bg-[#111923] px-3 py-2 shrink-0">
              <button
                type="button"
                onClick={() => setSliceIndex((s) => Math.max(0, s - 1))}
                disabled={sliceIndex === 0}
                className="rounded p-1 text-[#CBD5E1] hover:bg-[#1E293B] disabled:opacity-40"
                aria-label="Previous slice"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <input
                type="range"
                min={0}
                max={activeSeries.sliceCount - 1}
                value={sliceIndex}
                onChange={(e) => setSliceIndex(Number(e.target.value))}
                aria-label="Slice position"
                className="flex-1 accent-[#0F766E]"
              />
              <button
                type="button"
                onClick={() =>
                  setSliceIndex((s) => Math.min(activeSeries.sliceCount - 1, s + 1))
                }
                disabled={sliceIndex === activeSeries.sliceCount - 1}
                className="rounded p-1 text-[#CBD5E1] hover:bg-[#1E293B] disabled:opacity-40"
                aria-label="Next slice"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono tabular-nums text-[#CBD5E1] min-w-[70px] text-right">
                Slice {sliceIndex + 1}/{activeSeries.sliceCount}
              </span>
            </div>
          )}
        </div>

        {/* Collapsible Segmentation & Quantitative Analysis Side Panel */}
        <div className={segmentationOpen ? 'flex shrink-0' : 'hidden'}>
          <SegmentationAnalysisPanel
            key={exam.id}
            exam={exam}
            segmentation={segmentation}
            isReportLocked={isReportLocked}
            onUpdateSegmentation={onUpdateSegmentation}
            onSelectStructure={handleSelectStructure}
            onTransferToReport={onTransferSegmentationToReport}
            onClosePanel={() => onToggleSegmentationPanel(false)}
            onNotify={onNotify}
          />
        </div>
      </div>

      {/* Series Selector & Thumbnail Strip */}
      <div className="border-t border-[#1E293B] bg-[#0F1722] px-3 py-2">
        <div className="flex items-center gap-2 overflow-x-auto dicom-scroll">
          {exam.series.map((ser, idx) => {
            const selected = ser.id === activeSeries?.id;
            return (
              <button
                key={ser.id}
                type="button"
                onClick={() => handleSelectSeries(ser)}
                className={`flex items-center gap-2.5 rounded-md border px-2.5 py-1.5 text-left transition-colors shrink-0 ${
                  selected
                    ? 'border-[#0F766E] bg-[#17212D] text-white'
                    : 'border-[#1E293B] bg-[#111923] text-[#94A3B8] hover:border-[#33465B] hover:text-[#E2E8F0]'
                }`}
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-black border border-[#243242] font-mono text-[10px] text-[#5EEAD4]">
                  S{idx + 1}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-medium truncate max-w-[140px]">{ser.name}</p>
                  <p className="text-[10px] font-mono text-[#64748B] tabular-nums">
                    {ser.sliceCount} {ser.sliceCount === 1 ? 'image' : 'slices'}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

interface SegmentationOverlayShapeProps {
  item: SegmentationStructureResult;
  isSelected: boolean;
  fillOpacity: number;
  strokeOpacity: number;
  strokeWidth: number;
  onSelect: () => void;
}

function getGeometryAnchor(geometry: OverlayGeometry): { x: number; y: number } {
  if (geometry.kind === 'ellipse') {
    return { x: geometry.cx, y: geometry.cy - geometry.ry - 6 };
  }
  if (geometry.kind === 'dual-ellipse') {
    const first = geometry.items[0];
    return first ? { x: first.cx, y: first.cy - first.ry - 6 } : { x: 192, y: 40 };
  }
  if (geometry.kind === 'rects') {
    const first = geometry.items[0];
    return first ? { x: first.x + first.width / 2, y: first.y - 6 } : { x: 192, y: 40 };
  }
  const firstPair = geometry.points.split(/\s+/)[0]?.split(',');
  return {
    x: Number(firstPair?.[0]) || 192,
    y: (Number(firstPair?.[1]) || 40) - 6,
  };
}

const SegmentationOverlayShape: React.FC<SegmentationOverlayShapeProps> = ({
  item,
  isSelected,
  fillOpacity,
  strokeOpacity,
  strokeWidth,
  onSelect,
}) => {
  const geom = item.geometry;
  if (!geom) return null;

  const anchor = getGeometryAnchor(geom);

  return (
    <g
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      className="cursor-pointer"
      role="button"
      aria-label={`Select ${item.name} segmentation overlay`}
    >
      <title>{item.name}</title>
      {geom.kind === 'ellipse' && (
        <ellipse
          cx={geom.cx}
          cy={geom.cy}
          rx={geom.rx}
          ry={geom.ry}
          transform={
            geom.rotationDeg
              ? `rotate(${geom.rotationDeg} ${geom.cx} ${geom.cy})`
              : undefined
          }
          fill={item.color}
          fillOpacity={fillOpacity}
          stroke={isSelected ? '#FFFFFF' : item.color}
          strokeOpacity={strokeOpacity}
          strokeWidth={strokeWidth}
        />
      )}

      {geom.kind === 'dual-ellipse' &&
        geom.items.map((el, idx) => (
          <ellipse
            key={idx}
            cx={el.cx}
            cy={el.cy}
            rx={el.rx}
            ry={el.ry}
            transform={
              el.rotationDeg
                ? `rotate(${el.rotationDeg} ${el.cx} ${el.cy})`
                : undefined
            }
            fill={item.color}
            fillOpacity={fillOpacity}
            stroke={isSelected ? '#FFFFFF' : item.color}
            strokeOpacity={strokeOpacity}
            strokeWidth={strokeWidth}
          />
        ))}

      {geom.kind === 'polygon' && (
        <polygon
          points={geom.points}
          fill={item.color}
          fillOpacity={fillOpacity}
          stroke={isSelected ? '#FFFFFF' : item.color}
          strokeOpacity={strokeOpacity}
          strokeWidth={strokeWidth}
        />
      )}

      {geom.kind === 'rects' &&
        geom.items.map((rect, idx) => (
          <rect
            key={idx}
            x={rect.x}
            y={rect.y}
            width={rect.width}
            height={rect.height}
            rx={rect.rx ?? 2}
            fill={item.color}
            fillOpacity={fillOpacity}
            stroke={isSelected ? '#FFFFFF' : item.color}
            strokeOpacity={strokeOpacity}
            strokeWidth={strokeWidth}
          />
        ))}

      {isSelected && (
        <g className="pointer-events-none">
          <text
            x={Math.max(20, Math.min(364, anchor.x))}
            y={Math.max(16, anchor.y)}
            textAnchor="middle"
            fill="#FFFFFF"
            stroke="#0B1117"
            strokeWidth="3"
            paintOrder="stroke"
            fontSize="11"
            fontWeight="600"
            fontFamily="Plus Jakarta Sans, sans-serif"
          >
            {item.name}
          </text>
        </g>
      )}
    </g>
  );
};

