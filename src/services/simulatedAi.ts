import { ExaminationRecord, ExaminationType, ReportFields } from '../types/octray';
import {
  normalizeToRichHtml,
  stripAiPrefixPreservingFormatting,
  transformRichTextNodes,
} from '../utils/richText';

interface SimulatedDraftPayload {
  technique: string;
  findings: string;
  impression: string;
}

const SIMULATED_DRAFTS_BY_EXAM: Record<ExaminationType, SimulatedDraftPayload> = {
  'Chest Radiograph (PA & Lateral)': {
    technique: 'Upright PA and left lateral chest radiographs obtained.',
    findings:
      'Lungs and Pleura: Bilateral lung fields appear clear without focal lobar consolidation, interstitial edema, or pleural effusion. No pneumothorax is identified.\nCardiomediastinal Silhouette: Heart size and mediastinal contours remain within normal limits for projection.\nOsseous Structures & Soft Tissues: Thoracic cage and visualized upper abdominal soft tissues demonstrate no acute osseous abnormality.',
    impression:
      '1. Clear lung fields without acute focal consolidation or pleural effusion.\n2. Normal cardiomediastinal silhouette (simulated AI draft — verify on workstation).',
  },
  'CT Head without Contrast': {
    technique:
      'Contiguous non-contrast axial CT images of the head acquired from skull base to vertex with multiplanar coronal and sagittal reconstructions.',
    findings:
      'Parenchyma: Gray-white matter differentiation is preserved symmetrically. No acute territorial hypoattenuation, intracranial hemorrhage, or space-occupying lesion.\nVentricles and Cisterns: Ventricular system and basal cisterns are normal in caliber without midline shift or hydrocephalus.\nExtra-axial Spaces: No subdural, epidural, or subarachnoid blood products.\nCalvarium & Paranasal Sinuses: Intact calvarium; visualized mastoid air cells and paranasal sinuses are clear.',
    impression:
      '1. No acute intracranial hemorrhage, mass effect, or acute territorial infarction identified.\n2. Intact calvarium and clear paranasal sinuses (simulated AI draft — requires radiologist review).',
  },
  'MRI Knee (Right)': {
    technique:
      'Multiplanar, multisequence MRI of the right knee acquired at 3.0 Tesla without intravenous contrast (Sagittal PD FS, Sagittal T1, Coronal PD FS, Axial T2 FS).',
    findings:
      'Menisci: Mild intrasubstance signal alteration within the posterior horn of the medial meniscus; lateral meniscus morphology is preserved.\nLigaments: Anterior cruciate, posterior cruciate, medial collateral, and lateral collateral ligaments remain continuous.\nArticular Cartilage & Marrow: Compartmental articular cartilage thickness is maintained without acute subchondral marrow edema.\nJoint Space: Small volume physiologic joint fluid without large effusion or Baker cyst.',
    impression:
      '1. Posterior horn medial meniscal signal alteration; correlate with physical examination and sagittal PD slices.\n2. Intact cruciate and collateral ligamentous complexes (simulated AI draft — requires radiologist review).',
  },
  'CT Abdomen & Pelvis with Contrast': {
    technique:
      'Contrast-enhanced axial CT of the abdomen and pelvis acquired in portal venous phase with multiplanar reformats.',
    findings:
      'Solid Organs: Liver, spleen, pancreas, adrenal glands, and kidneys demonstrate uniform parenchymal enhancement without focal mass or hydronephrosis.\nHepatobiliary & GI Tract: Gallbladder is unremarkable without biliary ductal dilatation. Small and large bowel loops are normal in caliber without wall thickening or inflammatory stranding.\nPeritoneum & Vasculature: Abdominal aorta is normal in caliber. No free intraperitoneal air or fluid collection.',
    impression:
      '1. No acute intra-abdominal or pelvic inflammatory abnormality identified.\n2. Unremarkable solid abdominal viscera (simulated AI draft — requires radiologist review).',
  },
  'MRI Lumbar Spine': {
    technique:
      'Sagittal T1-weighted, Sagittal T2-weighted, and Axial T2-weighted MRI sequences of the lumbar spine without contrast.',
    findings:
      'Alignment & Marrow: Lumbar lordosis and vertebral body heights are preserved. Marrow signal is homogeneous without acute compression deformity.\nConus Medullaris: Terminates normally at the T12-L1 level with unremarkable cauda equina nerve roots.\nIntervertebral Discs: Mild disc desiccation at L4-L5 and L5-S1 with minimal posterior disc bulging and no significant central spinal canal stenosis or high-grade neural foraminal narrowing.',
    impression:
      '1. Mild L4-L5 and L5-S1 degenerative disc desiccation without significant central canal stenosis.\n2. Preserved vertebral alignment (simulated AI draft — requires radiologist review).',
  },
};

export function generateSimulatedAiDraft(exam: ExaminationRecord): Partial<ReportFields> {
  const base = SIMULATED_DRAFTS_BY_EXAM[exam.examinationType];
  return {
    technique: exam.currentFields.technique.trim()
      ? exam.currentFields.technique
      : base.technique,
    findings: normalizeToRichHtml(`[Simulated AI Draft — Demo Content]\n${base.findings}`),
    impression: normalizeToRichHtml(`[Simulated AI Draft — Demo Content]\n${base.impression}`),
  };
}

export function standardizeTerminologyText(value: string): string {
  const replacements: Array<[RegExp, string]> = [
    [/\bnormal\b/gi, 'within normal limits'],
    [/\bno bleed\b/gi, 'no acute intracranial hemorrhage'],
    [/\bno fluid\b/gi, 'no pleural or peritoneal fluid collection'],
    [/\bokay\b/gi, 'unremarkable'],
    [/\bclear lungs\b/gi, 'clear bilateral lung parenchyma'],
    [/\bbroken bone\b/gi, 'acute osseous fracture'],
    [/\bswelling\b/gi, 'soft tissue edema'],
  ];

  const stripped = stripAiPrefixPreservingFormatting(value);
  const transformed = transformRichTextNodes(stripped, (segment) => {
    let out = segment;
    for (const [pattern, replacement] of replacements) {
      out = out.replace(pattern, replacement);
    }
    return out;
  });

  return transformed || value;
}
