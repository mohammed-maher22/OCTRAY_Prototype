import { OctraySettings } from '../types/octray';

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
  includeComparisonHeader: true,
  autosaveEnabled: true,
  notificationsEnabled: true,
  compactTableRows: false,
};
