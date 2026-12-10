import { CHECKLIST, type Contrast, type OrganKey, type PatientContext } from './types.ts';
import { ORGANS } from './organs.ts';

const CONVENTIONS = `Image conventions: radiological display. The patient's RIGHT is on the LEFT side of every image. Axial images: anterior is up. Coronal and sagittal images: superior (head) is up. Tiles in a grid are in reading order (left to right, top to bottom) and the slice numbers are given in that order.`;

const RULES = `Rules:
- You assist a radiologist who will review everything. You do not diagnose and you give no recommendations.
- Describe only what you can actually see. If a structure is not visible in the images, say so. Never guess.
- Do not give measurements or sizes. The radiologist measures.
- Confidence: high = clearly seen, medium = reasonably seen, low = uncertain or partly seen.
- visibility: seen = clearly in the images; partial = only partly visible; not_seen = it should be in these images but is not visible; not_in_scan = outside the scanned region.
- Use status abnormal for any finding that is not normal, indeterminate when you cannot tell.
- Call the requested tool to answer. Do not write the answer as plain text.`;

export const patientLine = (p: PatientContext, contrast: Contrast) =>
  `Patient: ${p.age !== undefined ? `${p.age} years` : 'age unknown'}, sex ${p.sex ?? 'unknown'}. Clinical indication: ${p.indication || 'not given'}. IV contrast: ${contrast === 'with' ? 'given' : contrast === 'without' ? 'not given' : 'unknown'}.`;

export const OVERVIEW_SYSTEM = `You are a radiology assistant preparing a CT abdomen and pelvis report.\n${CONVENTIONS}\n${RULES}`;

export const overviewTask = (p: PatientContext, contrast: Contrast, images: string[]) => `${patientLine(p, contrast)}

You are given overview images of the whole scan: ${images.join('; ')}.
Each image shows the full scan height, so a position on the vertical axis can be given as a fraction of the image height, from 0 at the bottom (inferior) to 1 at the top (superior).

Call submit_overview with:
- organs: for each of these keys, whether it is in the scan, and if so its approximate vertical extent (from_fraction, to_fraction): ${CHECKLIST.map((k) => `${k} (${ORGANS[k].label})`).join(', ')}.
- lung_bases_top_fraction: the fraction where the lung bases end at the top of the abdominal region (the highest level a CT abdomen report needs), or null if no lung is visible.
- pelvis_included: true only if the pelvis down to the pubic symphysis is in the scan.
- notes: anything unusual about the scan (artifacts, positioning, missing parts).`;

export const REGION_SYSTEM = `You are a radiology assistant preparing a CT abdomen and pelvis report.\n${CONVENTIONS}\n${RULES}
You may call get_slices once to look closer at a range of slices. Then you must call submit_observations.`;

export function regionTask(args: {
  patient: PatientContext; contrast: Contrast; name: string; from: number; to: number;
  gridDescriptions: string[]; organs: OrganKey[];
}) {
  return `${patientLine(args.patient, args.contrast)}

Region "${args.name}": axial slices ${args.from} to ${args.to}.
Images: ${args.gridDescriptions.join(' ')}

Evaluate these organs and report only those that are visible, fully or partly, in these images:
${args.organs.map((k) => `- ${k}: ${ORGANS[k].label}. Check: ${ORGANS[k].criteria.join('; ')}`).join('\n')}

For every organ you report, list in not_evaluated any check above that you could not judge. Use organ "other" for an important incidental finding. For each abnormal or indeterminate finding give the slice numbers where it is best seen, using only slice numbers from the images.
Raise a flag with severity critical only for findings that need immediate attention (for example free air, active bleeding, aortic dissection), otherwise important.
Call submit_observations.`;
}

export const RELOOK_SYSTEM = `You are a radiology assistant preparing a CT abdomen and pelvis report. A first pass could not judge some organs well, and you now get closer views.\n${CONVENTIONS}\n${RULES}
Call submit_observations.`;

export function relookTask(args: {
  patient: PatientContext; contrast: Contrast; gridDescriptions: string[];
  gaps: { organ: OrganKey; reason: string; previous: string }[];
}) {
  return `${patientLine(args.patient, args.contrast)}

Images: ${args.gridDescriptions.join(' ')}

Re-evaluate only these organs. If you still cannot see an organ, say not_seen or partial with low confidence. Do not assume it is normal.
${args.gaps.map((g) => `- ${g.organ}: ${ORGANS[g.organ].label}. Check: ${ORGANS[g.organ].criteria.join('; ')}. First pass: ${g.reason}${g.previous ? ` (${g.previous})` : ''}`).join('\n')}

Call submit_observations.`;
}
