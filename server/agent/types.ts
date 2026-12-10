import { z } from 'zod';

export const ORGAN_KEYS = [
  'lower_chest', 'liver', 'gallbladder', 'pancreas', 'spleen', 'adrenals', 'kidneys', 'bladder',
  'reproductive', 'bowel', 'peritoneum', 'vessels', 'abdominal_wall', 'bones', 'other',
] as const;
export type OrganKey = (typeof ORGAN_KEYS)[number];
export const CHECKLIST = ORGAN_KEYS.filter((k) => k !== 'other');

export const Organ = z.enum(ORGAN_KEYS);
export const Visibility = z.enum(['seen', 'partial', 'not_seen', 'not_in_scan']);
export const Status = z.enum(['normal', 'abnormal', 'indeterminate']);
export const Confidence = z.enum(['low', 'medium', 'high']);
export type Visibility = z.infer<typeof Visibility>;
export type Status = z.infer<typeof Status>;
export type Confidence = z.infer<typeof Confidence>;

export const ObservationSchema = z.object({
  organ: Organ,
  visibility: Visibility,
  status: Status,
  confidence: Confidence,
  description: z.string().max(400),
  slices: z.array(z.number().int()).max(6).default([]),
  not_evaluated: z.array(z.string().max(80)).max(6).default([]),
});
export type Observation = z.infer<typeof ObservationSchema>;
export type TaggedObservation = Observation & { pass: 'overview' | 'region' | 'relook'; region?: string };

export const FlagSchema = z.object({
  severity: z.enum(['critical', 'important']),
  message: z.string().max(300),
  organ: Organ.optional(),
  slice: z.number().int().optional(),
});
export type Flag = z.infer<typeof FlagSchema>;

export const SubmitObservationsSchema = z.object({
  observations: z.array(ObservationSchema).max(20),
  flags: z.array(FlagSchema).max(6).default([]),
});

const fraction = z.number().min(0).max(1);
export const OverviewSchema = z.object({
  organs: z.array(z.object({
    organ: Organ,
    in_scan: z.boolean(),
    from_fraction: fraction.optional(),
    to_fraction: fraction.optional(),
  })).max(20),
  lung_bases_top_fraction: fraction.nullable(),
  pelvis_included: z.boolean(),
  notes: z.string().max(400).default(''),
});
export type Overview = z.infer<typeof OverviewSchema>;

export const GetSlicesSchema = z.object({
  plane: z.enum(['axial', 'coronal', 'sagittal']),
  from_slice: z.number().int(),
  to_slice: z.number().int(),
  window: z.enum(['soft', 'liver', 'lung', 'bone']),
  reason: z.string().max(200).default(''),
});

export type Contrast = 'with' | 'without' | 'unknown';

export interface PatientContext { age?: number; sex?: 'M' | 'F' | 'Other'; indication: string }

export interface MergedOrgan {
  organ: OrganKey;
  coverage: 'covered' | 'weak' | 'out_of_scope';
  visibility: Visibility;
  status: Status;
  confidence: Confidence;
  description: string;
  slices: number[];
  notEvaluated: string[];
  conflict: boolean;
  /** Why the organ is weak, in plain words. */
  reason?: string;
}

export type AnalysisEvent =
  | { type: 'step.started'; step: string; label: string }
  | { type: 'step.finished'; step: string; label: string }
  | { type: 'llm.request'; role: string; model: string; purpose: string; used: number; max: number; ms: number; finishReason?: string; completionTokens?: number; reasoningTokens?: number; note?: string }
  | { type: 'tool.call'; tool: string; summary: string }
  | { type: 'observation'; organ: OrganKey; status: Status; visibility: Visibility; confidence: Confidence; slices: number[]; pass: string }
  | { type: 'flag'; severity: 'critical' | 'important'; message: string; organ?: OrganKey; slice?: number }
  | { type: 'coverage'; covered: OrganKey[]; weak: OrganKey[]; outOfScope: OrganKey[] }
  | { type: 'warning'; message: string }
  | { type: 'done'; result: AnalysisResult }
  | { type: 'error'; message: string };

export interface AnalysisResult {
  contrast: Contrast;
  roi: { low: number; high: number };
  sliceCount: number;
  overview: Overview | null;
  organs: MergedOrgan[];
  incidental: TaggedObservation[];
  flags: Flag[];
  requestsUsed: number;
  warnings: string[];
}