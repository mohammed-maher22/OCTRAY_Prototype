import { CHECKLIST, type Confidence, type MergedOrgan, type Overview, type OrganKey, type Status, type TaggedObservation, type Visibility } from './types.ts';

const VIS_RANK: Record<Visibility, number> = { not_in_scan: 0, not_seen: 1, partial: 2, seen: 3 };
const CONF_RANK: Record<Confidence, number> = { low: 0, medium: 1, high: 2 };
const CONF_NAME: Confidence[] = ['low', 'medium', 'high'];

/** What the overview said about each organ: true / false when it was explicit, otherwise unknown. */
export function overviewScan(overview: Overview | null): Map<OrganKey, boolean> {
  return new Map((overview?.organs ?? []).map((o) => [o.organ, o.in_scan]));
}

/**
 * Combines every observation of an organ into one verdict.
 * - Status is the most worrying one among observations where the organ was visible.
 * - If a closer look (relook) exists, it decides visibility and confidence.
 * - An organ is covered only when it was clearly seen with at least medium confidence and nothing contradicts it.
 */
export function mergeObservations(all: TaggedObservation[], overview: Overview | null): MergedOrgan[] {
  const scan = overviewScan(overview);
  return CHECKLIST.map((organ): MergedOrgan => {
    const obs = all.filter((o) => o.organ === organ);
    if (!obs.length) {
      if (scan.get(organ) === false) return base(organ, 'out_of_scope', 'not_in_scan');
      return { ...base(organ, 'weak', 'not_seen'), status: 'indeterminate', reason: 'No region reported this organ.' };
    }
    const relook = obs.filter((o) => o.pass === 'relook');
    const basis = relook.length ? relook : obs;
    const best = Math.max(...basis.map((o) => VIS_RANK[o.visibility]));
    const visibility = (Object.keys(VIS_RANK) as Visibility[]).find((k) => VIS_RANK[k] === best)!;

    if (best === 0) {
      if (scan.get(organ) === true) return { ...base(organ, 'weak', 'not_seen'), status: 'indeterminate', reason: 'Reported outside the scan, but the overview placed it inside.' };
      return base(organ, 'out_of_scope', 'not_in_scan');
    }

    const visible = obs.filter((o) => VIS_RANK[o.visibility] >= 2);
    // when a closer look could not see the organ, earlier "normal" statements do not count
    const decisive = best >= 2 ? visible : basis;
    const status: Status = best < 2 ? 'indeterminate' : visible.some((o) => o.status === 'abnormal') ? 'abnormal'
      : !visible.length || visible.some((o) => o.status === 'indeterminate') ? 'indeterminate' : 'normal';
    const confidence = CONF_NAME[Math.max(...basis.filter((o) => VIS_RANK[o.visibility] === best).map((o) => CONF_RANK[o.confidence]))];
    const conflict = !relook.length && best >= 2 && basis.some((o) => o.visibility === 'not_seen');
    const covered = best === 3 && CONF_RANK[confidence] >= 1 && !conflict;

    let reason: string | undefined;
    if (!covered) {
      reason = conflict ? 'One region saw it and another did not.'
        : best === 1 ? 'Not visible where expected.'
        : best === 2 ? 'Only partly visible.' : 'Low confidence.';
    }
    return {
      organ, coverage: covered ? 'covered' : 'weak', visibility, status, confidence, conflict, reason,
      description: [...new Set(decisive.map((o) => o.description.trim()).filter(Boolean))].join(' '),
      slices: [...new Set(decisive.flatMap((o) => o.slices))].sort((a, b) => a - b),
      notEvaluated: [...new Set(decisive.flatMap((o) => o.not_evaluated))],
    };
  });
}

function base(organ: OrganKey, coverage: MergedOrgan['coverage'], visibility: Visibility): MergedOrgan {
  return { organ, coverage, visibility, status: 'normal', confidence: 'high', description: '', slices: [], notEvaluated: [], conflict: false };
}

export const gapsOf = (organs: MergedOrgan[], max = 6) => organs.filter((o) => o.coverage === 'weak').slice(0, max);

export interface SliceRange { lo: number; hi: number }

/** Slice range to look at again for a gap: the overview's estimate, else the slices already cited, else the ROI. */
export function rangeForGap(organ: MergedOrgan, overview: Overview | null, total: number, roi: SliceRange): SliceRange {
  const entry = overview?.organs.find((o) => o.organ === organ.organ);
  if (entry?.in_scan && entry.from_fraction !== undefined && entry.to_fraction !== undefined) {
    const lo = Math.round(Math.min(entry.from_fraction, entry.to_fraction) * (total - 1));
    const hi = Math.round(Math.max(entry.from_fraction, entry.to_fraction) * (total - 1));
    return pad({ lo, hi }, total);
  }
  if (organ.slices.length) return pad({ lo: Math.min(...organ.slices) - 10, hi: Math.max(...organ.slices) + 10 }, total);
  return roi;
}

function pad(r: SliceRange, total: number): SliceRange {
  const extra = Math.max(4, Math.round((r.hi - r.lo) * 0.1));
  return { lo: Math.max(0, r.lo - extra), hi: Math.min(total - 1, r.hi + extra) };
}

/** Groups gap ranges into at most `maxGroups` view ranges; nearby ranges share one. */
export function groupRanges(items: { organ: OrganKey; range: SliceRange }[], total: number, maxGroups = 2) {
  const sorted = [...items].sort((a, b) => a.range.lo - b.range.lo);
  const groups: { organs: OrganKey[]; range: SliceRange }[] = [];
  for (const item of sorted) {
    const last = groups[groups.length - 1];
    if (last && item.range.lo <= last.range.hi + total * 0.15) {
      last.organs.push(item.organ);
      last.range = { lo: last.range.lo, hi: Math.max(last.range.hi, item.range.hi) };
    } else groups.push({ organs: [item.organ], range: { ...item.range } });
  }
  while (groups.length > maxGroups) { // merge the two closest groups
    let at = 0;
    let gap = Infinity;
    for (let i = 0; i < groups.length - 1; i++) {
      const d = groups[i + 1].range.lo - groups[i].range.hi;
      if (d < gap) { gap = d; at = i; }
    }
    const [a, b] = [groups[at], groups[at + 1]];
    groups.splice(at, 2, { organs: [...a.organs, ...b.organs], range: { lo: a.range.lo, hi: Math.max(a.range.hi, b.range.hi) } });
  }
  return groups;
}
