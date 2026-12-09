import {
  OctraySettings,
  ReportTemplate,
  ReportTemplateSection,
  SmartPreset,
} from '../types/octray';

function todayIsoAt(hours: number, minutes: number, dayOffset = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + dayOffset);
  d.setHours(hours, minutes, 0, 0);
  return d.toISOString();
}


export const STANDARD_TEMPLATE_SECTIONS: ReportTemplateSection[] = [
  {
    key: 'findings',
    label: 'Findings',
    required: true,
    enabled: true,
    placeholder: 'Systematic anatomical observations. All AI-generated content requires review.',
  },
  {
    key: 'impression',
    label: 'Impression',
    required: true,
    enabled: true,
    placeholder: 'Concise numbered summary of key imaging observations.',
  },
  {
    key: 'comparison',
    label: 'Comparison',
    required: true,
    enabled: true,
    placeholder: 'Prior relevant imaging studies and dates, or "None Available".',
  },
  {
    key: 'technique',
    label: 'Technique',
    required: true,
    enabled: true,
    placeholder: 'Acquisition parameters, views, contrast administration, and dose notes.',
  },
  {
    key: 'clinicalIndication',
    label: 'Clinical Indication',
    required: true,
    enabled: true,
    placeholder: 'Clinical reason for examination and pertinent symptoms.',
  },
];

export const DEFAULT_TEMPLATES: ReportTemplate[] = [
  {
    id: 'tpl-standard-structured',
    name: 'Standard Radiology Structured Report',
    modality: 'CT',
    examinationType: 'CT Abdomen Pelvis',
    isDefault: true,
    updatedAt: todayIsoAt(8, 0, -3),
    normalPresetFields: {
      findings:
        'Anatomical structures within the imaged field demonstrate unremarkable morphology and expected attenuation/signal characteristics. No acute focal abnormality identified.',
      impression: 'No acute imaging abnormality identified on this examination.',
      comparison: 'None Available',
      technique: 'Standard institutional imaging protocol acquired without complication.',
    },
    sections: structuredClone(STANDARD_TEMPLATE_SECTIONS),
  },
];

export const INITIAL_SMART_PRESETS: SmartPreset[] = [
  {
    id: 'preset-nf-1',
    name: 'Clear Bilateral Lungs',
    category: 'Normal Findings',
    content:
      'Lungs are well expanded and clear bilaterally without focal airspace consolidation, pleural effusion, or pneumothorax.',
    createdAt: todayIsoAt(8, 0, -2),
  },
  {
    id: 'preset-nf-2',
    name: 'Unremarkable Brain Parenchyma',
    category: 'Normal Findings',
    content:
      'Gray-white matter differentiation is preserved symmetrically. No acute intracranial hemorrhage, mass effect, or territorial infarction.',
    createdAt: todayIsoAt(8, 0, -2),
  },
  {
    id: 'preset-nf-3',
    name: 'Unremarkable Abdominal Viscera',
    category: 'Normal Findings',
    content:
      'Liver, gallbladder, pancreas, spleen, adrenal glands, and bilateral kidneys demonstrate unremarkable morphology and homogeneous enhancement.',
    createdAt: todayIsoAt(8, 0, -2),
  },
  {
    id: 'preset-ni-1',
    name: 'No Acute Cardiopulmonary Abnormality',
    category: 'Normal Impression',
    content: 'No acute cardiopulmonary abnormality identified on this examination.',
    createdAt: todayIsoAt(8, 0, -2),
  },
  {
    id: 'preset-ni-2',
    name: 'No Acute Intracranial Process',
    category: 'Normal Impression',
    content: 'No acute intracranial hemorrhage, mass effect, or acute territorial infarction.',
    createdAt: todayIsoAt(8, 0, -2),
  },
  {
    id: 'preset-ni-3',
    name: 'No Acute Imaging Abnormality',
    category: 'Normal Impression',
    content: 'No acute imaging abnormality identified.',
    createdAt: todayIsoAt(8, 0, -2),
  },
  {
    id: 'preset-cp-1',
    name: 'Correlate Clinically',
    category: 'Common Phrases',
    content: 'Correlate with clinical presentation and laboratory findings.',
    createdAt: todayIsoAt(8, 0, -2),
  },
  {
    id: 'preset-cp-2',
    name: 'No Interval Change',
    category: 'Common Phrases',
    content: 'No significant interval change compared with prior available examination.',
    createdAt: todayIsoAt(8, 0, -2),
  },
  {
    id: 'preset-cp-3',
    name: 'Limited by Motion Artifact',
    category: 'Common Phrases',
    content: 'Diagnostic evaluation partially limited by patient motion artifact.',
    createdAt: todayIsoAt(8, 0, -2),
  },
];

export const DEFAULT_SETTINGS: OctraySettings = {
  radiologistName: 'Dr. Elena Rostova, MD',
  credentials: 'Board-Certified Diagnostic Radiologist',
  licenseId: 'RAD-88412',
  role: 'Attending Radiologist · Thoracic & Neuro',
  email: 'e.rostova@northbridge-imaging.example',
  institutionName: 'Northbridge Diagnostic Imaging Center',
  departmentName: 'Department of Diagnostic Radiology',
  workstationId: 'WS-RAD-04',
  signatureLine: 'Electronically signed by Elena Rostova, MD',
  defaultTemplateId: 'tpl-standard-structured',
  includeComparisonHeader: true,
  showAiAttributionBanner: true,
  autosaveEnabled: true,
  notificationsEnabled: true,
  compactTableRows: false,
};
