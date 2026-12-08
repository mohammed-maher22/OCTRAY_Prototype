import {
  ExaminationRecord,
  ExaminationType,
  NormalityClassification,
  OverlayGeometry,
  SegmentationStructureResult,
  StudySegmentationState,
} from '../types/octray';
import { escapeHtml } from '../utils/richText';

export interface SegmentationTargetOption {
  id: string;
  label: string;
  description: string;
  supported: boolean;
  unsupportedReason?: string;
}

export interface StudySegmentationSupportInfo {
  supported: boolean;
  isCt: boolean;
  reason?: string;
}

export function getStudySegmentationSupport(
  exam: ExaminationRecord
): StudySegmentationSupportInfo {
  if (exam.modality === 'XR' || exam.modality === 'US') {
    return {
      supported: false,
      isCt: false,
      reason:
        exam.modality === 'XR'
          ? '3D volumetric segmentation and Hounsfield Unit (HU) quantification are not supported on 2D projection radiographs (XR). Volumetric CT or multi-slice MRI studies are required.'
          : 'Automated multi-organ 3D segmentation is not supported for 2D ultrasound (US) studies in this prototype.',
    };
  }
  return {
    supported: true,
    isCt: exam.modality === 'CT',
  };
}

const REGION_OPTIONS_BY_EXAM_TYPE: Record<
  ExaminationType,
  SegmentationTargetOption[]
> = {
  'Chest Radiograph (PA & Lateral)': [
    {
      id: 'all',
      label: 'All Supported Structures',
      description: '2D radiograph — 3D volumetric segmentation unavailable',
      supported: false,
      unsupportedReason:
        'Chest Radiograph (XR) is a 2D projection study; volumetric segmentation requires 3D CT/MRI.',
    },
  ],
  'CT Abdomen & Pelvis with Contrast': [
    {
      id: 'all',
      label: 'All Supported Structures',
      description: 'Multi-organ abdominal & retroperitoneal segmentation',
      supported: true,
    },
    {
      id: 'hepatobiliary',
      label: 'Hepatobiliary & Pancreas',
      description: 'Liver, Spleen, Pancreas, Gallbladder',
      supported: true,
    },
    {
      id: 'renal',
      label: 'Renal Parenchyma',
      description: 'Right Kidney, Left Kidney',
      supported: true,
    },
    {
      id: 'vascular-spine',
      label: 'Vascular & Axial Skeleton',
      description: 'Abdominal Aorta, Lumbar Vertebral Column',
      supported: true,
    },
    {
      id: 'struct-liver',
      label: 'Single Structure: Liver',
      description: 'Isolated hepatic parenchymal segmentation',
      supported: true,
    },
    {
      id: 'struct-left-kidney',
      label: 'Single Structure: Left Kidney',
      description: 'Isolated left renal parenchymal segmentation',
      supported: true,
    },
    {
      id: 'struct-aorta',
      label: 'Single Structure: Abdominal Aorta',
      description: 'Isolated contrast-enhanced aortic lumen',
      supported: true,
    },
  ],
  'CT Head without Contrast': [
    {
      id: 'all',
      label: 'All Supported Structures',
      description: 'Supratentorial parenchyma, CSF ventricles & calvarium',
      supported: true,
    },
    {
      id: 'parenchyma',
      label: 'Cerebral Parenchyma',
      description: 'Supratentorial brain parenchyma',
      supported: true,
    },
    {
      id: 'csf',
      label: 'Ventricular CSF Spaces',
      description: 'Lateral ventricles',
      supported: true,
    },
    {
      id: 'cranium',
      label: 'Osseous Cranium',
      description: 'Calvarium',
      supported: true,
    },
  ],
  'MRI Lumbar Spine': [
    {
      id: 'all',
      label: 'All Supported Structures',
      description: 'Vertebral bodies, intervertebral discs & spinal canal',
      supported: true,
    },
    {
      id: 'vertebrae',
      label: 'Vertebral Bodies (L1–L5)',
      description: 'Lumbar vertebral body segmentation',
      supported: true,
    },
    {
      id: 'discs',
      label: 'Intervertebral Discs',
      description: 'L1–L4 Discs & L4–L5 Disc level',
      supported: true,
    },
    {
      id: 'canal',
      label: 'Thecal Sac / Spinal Canal',
      description: 'Lumbar CSF space',
      supported: true,
    },
  ],
  'MRI Knee (Right)': [
    {
      id: 'all',
      label: 'All Supported Structures',
      description: 'Osseous knee structures + model coverage status',
      supported: true,
    },
    {
      id: 'osseous-knee',
      label: 'Osseous Structures',
      description: 'Distal Femur, Proximal Tibia, Patella',
      supported: true,
    },
    {
      id: 'meniscus-knee',
      label: 'Meniscal & Ligamentous Soft Tissue',
      description: 'Medial Meniscus (Model coverage check)',
      supported: false,
      unsupportedReason:
        'Automated volumetric segmentation of meniscal fibrocartilage is not supported in this prototype MRI model.',
    },
  ],
};

export function getSegmentationTargets(
  exam: ExaminationRecord
): SegmentationTargetOption[] {
  return (
    REGION_OPTIONS_BY_EXAM_TYPE[exam.examinationType] ?? [
      {
        id: 'all',
        label: 'All Supported Structures',
        description: 'Full supported anatomical analysis',
        supported: true,
      },
    ]
  );
}

export function createInitialSegmentationState(
  exam: ExaminationRecord
): StudySegmentationState {
  if (exam.segmentation) {
    if (exam.segmentation.status === 'processing') {
      return {
        ...exam.segmentation,
        status: exam.segmentation.results.length > 0 ? 'completed' : 'idle',
      };
    }
    return exam.segmentation;
  }
  return {
    status: 'idle',
    selectedRegionId: 'all',
    overlayVisible: true,
    overlayOpacity: 0.45,
    selectedStructureId: null,
    results: [],
    radiologistApprovalConfirmed: false,
  };
}

interface StructureBlueprint {
  id: string;
  name: string;
  regionId: string;
  regionLabel: string;
  color: string;
  supported: boolean;
  unsupportedReason?: string;
  volumeCm3: number | null;
  meanHu: number | null;
  normality: NormalityClassification;
  referenceCriteria: string;
  rationale?: string;
  sliceRange?: [number, number];
  geometry?: OverlayGeometry;
}

function buildAbdomenBlueprints(exam: ExaminationRecord): StructureBlueprint[] {
  const isMorales = exam.id === 'exam-1008';
  const cx = 192;
  const cy = 192;

  return [
    {
      id: 'liver',
      name: 'Liver',
      regionId: 'hepatobiliary',
      regionLabel: 'Hepatobiliary & Pancreas',
      color: '#10B981',
      supported: true,
      volumeCm3: isMorales ? 1894.0 : 1482.4,
      meanHu: isMorales ? 54.2 : 112.4,
      normality: isMorales ? 'Abnormal' : 'Normal',
      referenceCriteria:
        'Adult hepatic volume: 1,200–1,800 cm³; portal venous parenchymal attenuation: 90–140 HU.',
      rationale: isMorales
        ? 'Measured hepatic volume (1,894.0 cm³) exceeds reference upper limit and mean portal venous attenuation (54.2 HU) is below expected range, suggestive of diffuse hepatic steatosis or altered perfusion.'
        : undefined,
      sliceRange: [0, 23],
      geometry: {
        kind: 'ellipse',
        cx: cx - 56,
        cy: cy - 12,
        rx: 46,
        ry: 54,
        rotationDeg: 20,
      },
    },
    {
      id: 'spleen',
      name: 'Spleen',
      regionId: 'hepatobiliary',
      regionLabel: 'Hepatobiliary & Pancreas',
      color: '#3B82F6',
      supported: true,
      volumeCm3: isMorales ? 218.5 : 194.6,
      meanHu: isMorales ? 114.0 : 118.2,
      normality: 'Normal',
      referenceCriteria:
        'Adult splenic volume: 110–340 cm³; portal venous attenuation: 95–145 HU.',
      sliceRange: [0, 23],
      geometry: {
        kind: 'ellipse',
        cx: cx + 76,
        cy: cy + 8,
        rx: 22,
        ry: 34,
        rotationDeg: -17,
      },
    },
    {
      id: 'right-kidney',
      name: 'Right Kidney',
      regionId: 'renal',
      regionLabel: 'Renal Parenchyma',
      color: '#F59E0B',
      supported: true,
      volumeCm3: isMorales ? 162.0 : 156.8,
      meanHu: isMorales ? 158.4 : 168.5,
      normality: 'Normal',
      referenceCriteria:
        'Adult renal parenchymal volume: 120–190 cm³; portal venous cortical/parenchymal attenuation: 130–210 HU.',
      sliceRange: [8, 23],
      geometry: {
        kind: 'ellipse',
        cx: cx - 42,
        cy: cy + 44,
        rx: 18,
        ry: 22,
        rotationDeg: 17,
      },
    },
    {
      id: 'left-kidney',
      name: 'Left Kidney',
      regionId: 'renal',
      regionLabel: 'Renal Parenchyma',
      color: '#EC4899',
      supported: true,
      volumeCm3: isMorales ? 208.4 : 161.2,
      meanHu: isMorales ? 98.2 : 164.0,
      normality: isMorales ? 'Indeterminate' : 'Normal',
      referenceCriteria:
        'Adult renal parenchymal volume: 120–190 cm³; portal venous parenchymal attenuation: 130–210 HU.',
      rationale: isMorales
        ? 'Mildly elevated total segmented renal volume (208.4 cm³) and reduced mean attenuation (98.2 HU), which may reflect inclusion of a low-attenuation renal cyst; direct slice inspection required.'
        : undefined,
      sliceRange: [8, 23],
      geometry: {
        kind: 'ellipse',
        cx: cx + 42,
        cy: cy + 44,
        rx: 18,
        ry: 22,
        rotationDeg: -17,
      },
    },
    {
      id: 'pancreas',
      name: 'Pancreas',
      regionId: 'hepatobiliary',
      regionLabel: 'Hepatobiliary & Pancreas',
      color: '#06B6D4',
      supported: true,
      volumeCm3: isMorales ? 79.3 : 74.1,
      meanHu: isMorales ? 88.5 : 92.6,
      normality: 'Normal',
      referenceCriteria:
        'Adult pancreatic volume: 55–105 cm³; portal venous contrast attenuation: 75–125 HU.',
      sliceRange: [6, 20],
      geometry: {
        kind: 'polygon',
        points: `${cx - 18},${cy + 14} ${cx + 8},${cy + 2} ${cx + 38},${cy + 12} ${cx + 34},${cy + 24} ${cx + 4},${cy + 22} ${cx - 16},${cy + 26}`,
      },
    },
    {
      id: 'gallbladder',
      name: 'Gallbladder',
      regionId: 'hepatobiliary',
      regionLabel: 'Hepatobiliary & Pancreas',
      color: '#84CC16',
      supported: true,
      volumeCm3: 28.4,
      meanHu: 12.8,
      normality: 'Assessment Unavailable',
      referenceCriteria:
        'Assessment Unavailable: Validated volumetric normality criteria require documented patient fasting duration.',
      sliceRange: [5, 19],
      geometry: {
        kind: 'ellipse',
        cx: cx - 22,
        cy: cy + 20,
        rx: 10,
        ry: 14,
        rotationDeg: 28,
      },
    },
    {
      id: 'abdominal-aorta',
      name: 'Abdominal Aorta',
      regionId: 'vascular-spine',
      regionLabel: 'Vascular & Axial Skeleton',
      color: '#EF4444',
      supported: true,
      volumeCm3: isMorales ? 46.8 : 42.5,
      meanHu: isMorales ? 176.2 : 184.3,
      normality: 'Normal',
      referenceCriteria:
        'Normal adult abdominal aortic segment volume (T12–bifurcation): 30–65 cm³; portal venous luminal enhancement > 120 HU.',
      sliceRange: [0, 23],
      geometry: {
        kind: 'ellipse',
        cx: cx + 6,
        cy: cy + 42,
        rx: 9,
        ry: 9,
      },
    },
    {
      id: 'lumbar-spine-ct',
      name: 'Lumbar Vertebral Column',
      regionId: 'vascular-spine',
      regionLabel: 'Vascular & Axial Skeleton',
      color: '#8B5CF6',
      supported: true,
      volumeCm3: 312.6,
      meanHu: 286.4,
      normality: 'Assessment Unavailable',
      referenceCriteria:
        'Assessment Unavailable: Age- and sex-stratified vertebral trabecular bone density criteria require dedicated QCT calibration phantom.',
      sliceRange: [0, 23],
      geometry: {
        kind: 'ellipse',
        cx,
        cy: cy + 68,
        rx: 20,
        ry: 18,
      },
    },
  ];
}

function buildCtHeadBlueprints(exam: ExaminationRecord): StructureBlueprint[] {
  const isMoreau = exam.id === 'exam-1002';
  const cx = 192;
  const cy = 192;

  return [
    {
      id: 'brain-parenchyma',
      name: 'Cerebral Parenchyma',
      regionId: 'parenchyma',
      regionLabel: 'Cerebral Parenchyma',
      color: '#10B981',
      supported: true,
      volumeCm3: isMoreau ? 1246.2 : 1284.5,
      meanHu: isMoreau ? 35.1 : 34.6,
      normality: 'Normal',
      referenceCriteria:
        'Adult supratentorial parenchymal volume: 1,100–1,450 cm³; non-contrast mean brain attenuation: 30–42 HU.',
      sliceRange: [3, 21],
      geometry: {
        kind: 'ellipse',
        cx,
        cy,
        rx: 103,
        ry: 122,
      },
    },
    {
      id: 'lateral-ventricles',
      name: 'Lateral Ventricles (CSF)',
      regionId: 'csf',
      regionLabel: 'Ventricular CSF Spaces',
      color: '#3B82F6',
      supported: true,
      volumeCm3: isMoreau ? 24.8 : 28.4,
      meanHu: isMoreau ? 6.4 : 5.9,
      normality: 'Normal',
      referenceCriteria:
        'Adult lateral ventricular CSF volume: 15–45 cm³; non-contrast CSF attenuation: 0–15 HU.',
      sliceRange: [7, 16],
      geometry: {
        kind: 'dual-ellipse',
        items: [
          { cx: cx - 13, cy: cy - 8, rx: 8, ry: 25, rotationDeg: -14 },
          { cx: cx + 13, cy: cy - 8, rx: 8, ry: 25, rotationDeg: 14 },
        ],
      },
    },
    {
      id: 'calvarium',
      name: 'Calvarium',
      regionId: 'cranium',
      regionLabel: 'Osseous Cranium',
      color: '#8B5CF6',
      supported: true,
      volumeCm3: 338.4,
      meanHu: 814.2,
      normality: 'Assessment Unavailable',
      referenceCriteria:
        'Assessment Unavailable: No validated automated volumetric or HU normality criteria configured for cranial vault bone.',
      sliceRange: [3, 21],
      geometry: {
        kind: 'ellipse',
        cx,
        cy,
        rx: 111,
        ry: 131,
      },
    },
  ];
}

function buildMriSpineBlueprints(exam: ExaminationRecord): StructureBlueprint[] {
  const isAlMansoor = exam.id === 'exam-1005';
  const cx = 192;

  const vertebraRects = [0, 1, 2, 3, 4].map((v) => {
    const vy = 42 + v * 52;
    const curveX = Math.sin((v / 5) * Math.PI) * 10;
    return { x: cx - 38 + curveX, y: vy, width: 44, height: 38, rx: 4 };
  });

  const upperDiscRects = [0, 1, 2].map((v) => {
    const vy = 42 + v * 52;
    const curveX = Math.sin((v / 5) * Math.PI) * 10;
    return { x: cx - 36 + curveX, y: vy + 40, width: 40, height: 10, rx: 3 };
  });

  const l4l5CurveX = Math.sin((3 / 5) * Math.PI) * 10;
  const l4l5Vy = 42 + 3 * 52;

  return [
    {
      id: 'lumbar-vertebrae',
      name: 'Lumbar Vertebral Bodies (L1–L5)',
      regionId: 'vertebrae',
      regionLabel: 'Vertebral Bodies (L1–L5)',
      color: '#F59E0B',
      supported: true,
      volumeCm3: isAlMansoor ? 168.4 : 162.1,
      meanHu: null,
      normality: 'Normal',
      referenceCriteria:
        'Adult L1–L5 combined vertebral body volume: 135–205 cm³ (age/stature normalized).',
      sliceRange: [3, 14],
      geometry: {
        kind: 'rects',
        items: vertebraRects,
      },
    },
    {
      id: 'upper-lumbar-discs',
      name: 'Intervertebral Discs (L1–L4)',
      regionId: 'discs',
      regionLabel: 'Intervertebral Discs',
      color: '#10B981',
      supported: true,
      volumeCm3: 41.2,
      meanHu: null,
      normality: 'Normal',
      referenceCriteria:
        'Combined L1–L2 through L3–L4 lumbar disc volume: 34–54 cm³.',
      sliceRange: [4, 13],
      geometry: {
        kind: 'rects',
        items: upperDiscRects,
      },
    },
    {
      id: 'l4-l5-disc',
      name: 'L4–L5 Intervertebral Disc',
      regionId: 'discs',
      regionLabel: 'Intervertebral Discs',
      color: '#EF4444',
      supported: true,
      volumeCm3: isAlMansoor ? 8.6 : 9.4,
      meanHu: null,
      normality: isAlMansoor ? 'Abnormal' : 'Indeterminate',
      referenceCriteria:
        'Adult L4–L5 intervertebral disc volume reference: 11.0–17.5 cm³.',
      rationale: isAlMansoor
        ? 'Reduced L4–L5 disc volume (8.6 cm³) below validated reference range, compatible with disc space narrowing/desiccation; correlate with axial T2 neural foraminal slices.'
        : 'Borderline reduced L4–L5 disc volume (9.4 cm³); clinical correlation for early disc desiccation recommended.',
      sliceRange: [4, 13],
      geometry: {
        kind: 'rects',
        items: [
          {
            x: cx - 36 + l4l5CurveX,
            y: l4l5Vy + 40,
            width: 40,
            height: 10,
            rx: 3,
          },
        ],
      },
    },
    {
      id: 'thecal-sac',
      name: 'Thecal Sac / Spinal Canal',
      regionId: 'canal',
      regionLabel: 'Thecal Sac / Spinal Canal',
      color: '#3B82F6',
      supported: true,
      volumeCm3: 48.7,
      meanHu: null,
      normality: 'Assessment Unavailable',
      referenceCriteria:
        'Assessment Unavailable: Level-specific dural sac cross-sectional area thresholds apply rather than whole-canal volume.',
      sliceRange: [5, 12],
      geometry: {
        kind: 'polygon',
        points: `${cx + 12},30 ${cx + 36},30 ${cx + 46},192 ${cx + 32},355 ${cx + 6},355 ${cx + 22},192`,
      },
    },
  ];
}

function buildMriKneeBlueprints(): StructureBlueprint[] {
  const cx = 192;
  return [
    {
      id: 'distal-femur',
      name: 'Distal Femur (In-FOV)',
      regionId: 'osseous-knee',
      regionLabel: 'Osseous Structures',
      color: '#10B981',
      supported: true,
      volumeCm3: 184.2,
      meanHu: null,
      normality: 'Assessment Unavailable',
      referenceCriteria:
        'Assessment Unavailable: Partial distal femoral field-of-view prevents validated total-bone volumetric normality classification.',
      sliceRange: [3, 16],
      geometry: {
        kind: 'polygon',
        points: `${cx - 32},42 ${cx + 34},42 ${cx + 44},145 ${cx + 40},184 ${cx + 6},190 ${cx - 36},184 ${cx - 38},145`,
      },
    },
    {
      id: 'proximal-tibia',
      name: 'Proximal Tibia (In-FOV)',
      regionId: 'osseous-knee',
      regionLabel: 'Osseous Structures',
      color: '#3B82F6',
      supported: true,
      volumeCm3: 152.8,
      meanHu: null,
      normality: 'Assessment Unavailable',
      referenceCriteria:
        'Assessment Unavailable: Partial proximal tibial field-of-view prevents validated total-bone volumetric normality classification.',
      sliceRange: [3, 16],
      geometry: {
        kind: 'polygon',
        points: `${cx - 42},206 ${cx},198 ${cx + 44},206 ${cx + 34},342 ${cx - 30},342`,
      },
    },
    {
      id: 'patella',
      name: 'Patella',
      regionId: 'osseous-knee',
      regionLabel: 'Osseous Structures',
      color: '#8B5CF6',
      supported: true,
      volumeCm3: 24.6,
      meanHu: null,
      normality: 'Normal',
      referenceCriteria:
        'Complete adult patellar osseous volume reference: 18.0–34.0 cm³.',
      sliceRange: [5, 14],
      geometry: {
        kind: 'ellipse',
        cx: cx - 60,
        cy: 158,
        rx: 15,
        ry: 28,
        rotationDeg: -6,
      },
    },
    {
      id: 'medial-meniscus',
      name: 'Medial Meniscus',
      regionId: 'meniscus-knee',
      regionLabel: 'Meniscal & Ligamentous Soft Tissue',
      color: '#F59E0B',
      supported: false,
      unsupportedReason:
        'Automated volumetric segmentation of meniscal fibrocartilage is not supported by this prototype MRI segmentation model.',
      volumeCm3: null,
      meanHu: null,
      normality: 'Assessment Unavailable',
      referenceCriteria:
        'Assessment Unavailable: Structure unsupported for automated volumetric segmentation.',
    },
  ];
}

export function runSimulatedSegmentation(
  exam: ExaminationRecord,
  selectedRegionId: string
): SegmentationStructureResult[] {
  const support = getStudySegmentationSupport(exam);
  if (!support.supported) {
    throw new Error(
      support.reason || 'Study modality is not supported for 3D segmentation.'
    );
  }

  let pool: StructureBlueprint[] = [];
  if (exam.examinationType === 'CT Abdomen & Pelvis with Contrast') {
    pool = buildAbdomenBlueprints(exam);
  } else if (exam.examinationType === 'CT Head without Contrast') {
    pool = buildCtHeadBlueprints(exam);
  } else if (exam.examinationType === 'MRI Lumbar Spine') {
    pool = buildMriSpineBlueprints(exam);
  } else if (exam.examinationType === 'MRI Knee (Right)') {
    pool = buildMriKneeBlueprints();
  }

  const filtered =
    selectedRegionId === 'all'
      ? pool
      : pool.filter(
          (item) =>
            item.regionId === selectedRegionId ||
            `struct-${item.id}` === selectedRegionId
        );

  if (filtered.length === 0) {
    throw new Error(
      'No anatomical structures matched the selected segmentation region.'
    );
  }

  return filtered.map((bp) => ({
    ...bp,
    meanHu: support.isCt ? bp.meanHu : null,
    visibleOnOverlay: bp.supported,
    reviewStatus: 'pending',
    includeInReport: false,
  }));
}

export function getEffectiveVolume(item: SegmentationStructureResult): number | null {
  return item.reviewStatus === 'corrected' && item.correctedVolumeCm3 !== undefined
    ? item.correctedVolumeCm3
    : item.volumeCm3;
}

export function getEffectiveHu(item: SegmentationStructureResult): number | null {
  return item.reviewStatus === 'corrected' && item.correctedMeanHu !== undefined
    ? item.correctedMeanHu
    : item.meanHu;
}

export function getEffectiveNormality(
  item: SegmentationStructureResult
): NormalityClassification {
  return item.reviewStatus === 'corrected' && item.correctedNormality
    ? item.correctedNormality
    : item.normality;
}

export function buildApprovedSegmentationHtml(
  items: SegmentationStructureResult[],
  isCt: boolean
): string {
  const approvedItems = items.filter(
    (item) =>
      item.supported &&
      item.includeInReport &&
      (item.reviewStatus === 'accepted' || item.reviewStatus === 'corrected')
  );

  if (approvedItems.length === 0) return '';

  const listItems = approvedItems
    .map((item) => {
      const vol = getEffectiveVolume(item);
      const hu = getEffectiveHu(item);
      const norm = getEffectiveNormality(item);
      const metricsParts: string[] = [];
      if (vol !== null) {
        metricsParts.push(`Volume ${vol.toFixed(1)} cm³`);
      }
      if (isCt && hu !== null) {
        metricsParts.push(`Mean attenuation ${hu.toFixed(1)} HU`);
      }
      metricsParts.push(`Assessment: ${norm}`);
      if (item.reviewStatus === 'corrected' && item.correctionNote?.trim()) {
        metricsParts.push(`Radiologist note: ${item.correctionNote.trim()}`);
      }
      return `<li><strong>${escapeHtml(item.name)}:</strong> ${escapeHtml(
        metricsParts.join('; ')
      )}.</li>`;
    })
    .join('');

  return `<p><strong>Quantitative Segmentation Analysis (Radiologist-Approved):</strong></p><ul>${listItems}</ul>`;
}
