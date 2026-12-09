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
  'CT Abdomen Pelvis': {
    technique:
      'Contrast-enhanced axial CT of the abdomen and pelvis acquired in portal venous phase with multiplanar reformats.',
    findings:
      'Solid Organs: Liver, spleen, pancreas, adrenal glands, and kidneys demonstrate uniform parenchymal enhancement without focal mass or hydronephrosis.\nHepatobiliary & GI Tract: Gallbladder is unremarkable without biliary ductal dilatation. Small and large bowel loops are normal in caliber without wall thickening or inflammatory stranding.\nPeritoneum & Vasculature: Abdominal aorta is normal in caliber. No free intraperitoneal air or fluid collection.',
    impression:
      '1. No acute intra-abdominal or pelvic inflammatory abnormality identified.\n2. Unremarkable solid abdominal viscera (simulated AI draft — requires radiologist review).',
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
