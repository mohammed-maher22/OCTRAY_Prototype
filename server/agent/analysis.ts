import { z, type ZodType } from 'zod';
import type { LlmClient, LlmReply, Msg, Part, ToolDef } from './llm.ts';
import { gridImage, overviewImages, spread, type ViewImage } from './images.ts';
import { gapsOf, groupRanges, mergeObservations, overviewScan, rangeForGap } from './coverage.ts';
import { ORGANS } from './organs.ts';
import {
  OVERVIEW_SYSTEM, REGION_SYSTEM, RELOOK_SYSTEM, overviewTask, regionTask, relookTask,
} from './prompts.ts';
import {
  CHECKLIST, GetSlicesSchema, OverviewSchema, SubmitObservationsSchema,
  type AnalysisEvent, type AnalysisResult, type Contrast, type Flag, type Observation, type OrganKey,
  type Overview, type PatientContext, type TaggedObservation,
} from './types.ts';
import { sliceCount, type Volume } from './volume.ts';

export const MAX_REQUESTS = 14;

export class AnalysisError extends Error {}

export interface AnalysisContext {
  volume: Volume;
  patient: PatientContext;
  contrast: Contrast;
  signal?: AbortSignal;
}
export type Emit = (event: AnalysisEvent) => void;

function toolDef(name: string, description: string, schema: ZodType): ToolDef {
  const { $schema: _ignored, ...parameters } = z.toJSONSchema(schema, { io: 'input' }) as Record<string, unknown>;
  return { name, description, parameters };
}

const SUBMIT_OVERVIEW = toolDef('submit_overview', 'Submit the overview of the scan.', OverviewSchema);
const SUBMIT_OBSERVATIONS = toolDef('submit_observations', 'Submit the observations and any flags for the radiologist.', SubmitObservationsSchema);
const GET_SLICES = toolDef('get_slices', 'Look closer: get a 3 by 3 grid of slices between two slice numbers. Allowed once.', GetSlicesSchema);

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const parts = (text: string, images: ViewImage[]): Part[] => [
  { type: 'text', text },
  ...images.map((i): Part => ({ type: 'image_url', imageUrl: { url: i.url } })),
];

/** Counts every request, enforces the budget, and reports each request as an event. */
function countedClient(llm: LlmClient, ctx: AnalysisContext, emit: Emit) {
  // grows once a model runs out of tokens, so later calls do not waste a request on the same mistake
  const state = { used: 0, maxTokens: 4000 };
  return {
    state,
    async complete(request: Parameters<LlmClient['complete']>[0], purpose: string): Promise<LlmReply> {
      if (ctx.signal?.aborted) throw new AnalysisError('Cancelled');
      if (state.used >= MAX_REQUESTS) throw new AnalysisError('Request budget for one analysis was reached.');
      state.used++;
      const reply = await llm.complete({ ...request, signal: ctx.signal });
      emit({
        type: 'llm.request', role: request.role, model: reply.model, purpose, used: state.used, max: MAX_REQUESTS, ms: reply.ms,
        finishReason: reply.finishReason, completionTokens: reply.completionTokens, reasoningTokens: reply.reasoningTokens,
        // when the model gave no tool call, show what it said so the cause is visible
        ...(reply.toolCalls.length || !reply.text ? {} : { note: `answered in text: "${reply.text.slice(0, 140).replace(/\s+/g, ' ')}"` }),
      });
      return reply;
    },
  };
}
type Counted = ReturnType<typeof countedClient>;

interface Conversation<T> {
  system: string;
  user: Part[];
  finalTool: ToolDef;
  schema: ZodType<T>;
  purpose: string;
  /** Lets the model look closer once. */
  zoom?: (args: z.infer<typeof GetSlicesSchema>) => { text: string; images: ViewImage[] };
}

/** Some free models answer with JSON in plain text instead of calling the tool. Accept it when it fits the schema. */
function jsonFromText<T>(text: string, schema: ZodType<T>): T | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = schema.safeParse(JSON.parse(text.slice(start, end + 1)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const GROWN_MAX_TOKENS = 12000;

/** Runs one model conversation until it returns valid data for the final tool. */
async function converse<T>(client: Counted, c: Conversation<T>): Promise<T> {
  const messages: Msg[] = [{ role: 'system', content: c.system }, { role: 'user', content: c.user }];
  const tools = c.zoom ? [GET_SLICES, c.finalTool] : [c.finalTool];
  let zoomed = false;
  let corrected = false;
  let nudged = false;
  let forceFinal = !c.zoom;
  let grown = client.state.maxTokens >= GROWN_MAX_TOKENS;
  let last = '';
  for (let round = 0; round < 7; round++) {
    const reply = await client.complete(
      { role: 'analyst', messages, tools, toolChoice: forceFinal ? c.finalTool.name : 'auto', maxTokens: client.state.maxTokens }, c.purpose);
    last = `finish ${reply.finishReason ?? 'unknown'}, ${reply.completionTokens ?? '?'} tokens${reply.reasoningTokens ? ` (${reply.reasoningTokens} thinking)` : ''}${reply.text ? `, said: "${reply.text.slice(0, 80).replace(/\s+/g, ' ')}"` : ''}`;

    // the model ran out of tokens (usually while thinking): ask again with more room, once
    if (reply.finishReason === 'length' && !grown) {
      grown = true;
      client.state.maxTokens = GROWN_MAX_TOKENS;
      continue;
    }
    const final = reply.toolCalls.find((t) => t.name === c.finalTool.name);
    const zoom = reply.toolCalls.find((t) => t.name === GET_SLICES.name);
    if (!final && !zoom) {
      const fromText = jsonFromText(reply.text, c.schema);
      if (fromText) return fromText;
    }

    if (final) {
      let parsed: ReturnType<ZodType<T>['safeParse']>;
      try { parsed = c.schema.safeParse(JSON.parse(final.arguments)); }
      catch { parsed = { success: false, error: new z.ZodError([{ code: 'custom', path: [], message: 'Invalid JSON' }]) } as never; }
      if (parsed.success) return parsed.data;
      if (corrected) throw new AnalysisError('The model returned invalid data twice.');
      corrected = true;
      forceFinal = true;
      messages.push(
        { role: 'assistant', content: null, toolCalls: [{ id: final.id, type: 'function', function: { name: final.name, arguments: final.arguments } }] },
        { role: 'tool', toolCallId: final.id, content: `Invalid arguments: ${parsed.error.message.slice(0, 600)}. Call ${c.finalTool.name} again with valid arguments.` },
      );
      continue;
    }
    if (zoom) {
      messages.push({ role: 'assistant', content: null, toolCalls: [{ id: zoom.id, type: 'function', function: { name: zoom.name, arguments: zoom.arguments } }] });
      if (!c.zoom || zoomed) {
        forceFinal = true;
        messages.push({ role: 'tool', toolCallId: zoom.id, content: `No more views are available. Call ${c.finalTool.name} now.` });
        continue;
      }
      let result: { text: string; images: ViewImage[] };
      try {
        result = c.zoom(GetSlicesSchema.parse(JSON.parse(zoom.arguments)));
      } catch {
        forceFinal = true;
        messages.push({ role: 'tool', toolCallId: zoom.id, content: `The request was invalid. Call ${c.finalTool.name} now.` });
        continue;
      }
      zoomed = true;
      forceFinal = true;
      messages.push(
        { role: 'tool', toolCallId: zoom.id, content: 'The images follow in the next message.' },
        { role: 'user', content: parts(`${result.text} Now call ${c.finalTool.name}.`, result.images) },
      );
      continue;
    }
    if (nudged) throw new AnalysisError(`The model did not call the required tool (${last}).`);
    nudged = true;
    forceFinal = true;
    messages.push({ role: 'assistant', content: reply.text || '(no answer)' }, { role: 'user', content: `Call ${c.finalTool.name} now.` });
  }
  throw new AnalysisError(`The model did not finish (${last}).`);
}

export async function runAnalysis(ctx: AnalysisContext, llm: LlmClient, emit: Emit): Promise<AnalysisResult> {
  const v = ctx.volume;
  const total = sliceCount(v, 'axial');
  const client = countedClient(llm, ctx, emit);
  const warnings: string[] = [];
  const warn = (message: string) => { warnings.push(message); emit({ type: 'warning', message }); };
  const observations: TaggedObservation[] = [];
  const flags: Flag[] = [];
  const check = () => { if (ctx.signal?.aborted) throw new AnalysisError('Cancelled'); };

  const record = (data: { observations: Observation[]; flags: Flag[] }, pass: TaggedObservation['pass'], region?: string) => {
    for (const o of data.observations) {
      const slices = [...new Set(o.slices.map((s) => clamp(s, 0, total - 1)))];
      observations.push({ ...o, slices, pass, region });
      emit({ type: 'observation', organ: o.organ, status: o.status, visibility: o.visibility, confidence: o.confidence, slices, pass });
    }
    for (const f of data.flags) {
      flags.push(f);
      emit({ type: 'flag', ...f });
    }
  };

  const zoomFor = (): Conversation<never>['zoom'] => (args) => {
    const lo = clamp(Math.min(args.from_slice, args.to_slice), 0, total - 1);
    const hi = clamp(Math.max(args.from_slice, args.to_slice), 0, total - 1);
    const image = gridImage(v, args.plane, spread(lo, hi, 9), args.window, 384);
    emit({ type: 'tool.call', tool: 'get_slices', summary: `${args.plane} ${lo}-${hi}, ${args.window} window${args.reason ? `: ${args.reason}` : ''}` });
    return { text: `Closer views as requested. ${image.description}`, images: [image] };
  };

  // 1. overview of the whole scan
  emit({ type: 'step.started', step: 'overview', label: 'Looking at the whole scan' });
  let overview: Overview | null = null;
  try {
    const images = overviewImages(v);
    overview = await converse(client, {
      system: OVERVIEW_SYSTEM, user: parts(overviewTask(ctx.patient, ctx.contrast, images.map((i) => i.description)), images),
      finalTool: SUBMIT_OVERVIEW, schema: OverviewSchema, purpose: 'overview',
    });
  } catch (e) {
    if (e instanceof AnalysisError && e.message === 'Cancelled') throw e;
    warn(`The overview failed, so the whole study is analysed without organ positions. ${e instanceof Error ? e.message : ''}`.trim());
  }
  const scan = overviewScan(overview);
  const lungTop = overview?.lung_bases_top_fraction;
  let roi = { low: 0, high: total - 1 };
  if (typeof lungTop === 'number') {
    const high = clamp(Math.round(lungTop * (total - 1)), 0, total - 1);
    if (high - roi.low >= 40) roi = { low: 0, high };
  }
  emit({ type: 'step.finished', step: 'overview', label: `Region of interest: slices ${roi.low} to ${roi.high}${overview?.pelvis_included === false ? ', pelvis not included' : ''}` });

  // 2. region by region
  emit({ type: 'step.started', step: 'regions', label: 'Reading the study region by region' });
  const size = roi.high - roi.low + 1;
  const count = size >= 90 ? 3 : size >= 45 ? 2 : 1;
  const names = count === 3 ? ['lower', 'middle', 'upper'] : count === 2 ? ['lower', 'upper'] : ['whole'];
  const margin = Math.round(total * 0.08);
  for (let i = 0; i < count; i++) {
    check();
    const from = roi.low + Math.round((size * i) / count);
    const to = roi.low + Math.round((size * (i + 1)) / count) - 1;
    const expected = CHECKLIST.filter((organ) => {
      if (scan.get(organ) === false) return false;
      const e = overview?.organs.find((o) => o.organ === organ);
      if (!e || e.from_fraction === undefined || e.to_fraction === undefined) return true;
      const lo = Math.min(e.from_fraction, e.to_fraction) * (total - 1);
      const hi = Math.max(e.from_fraction, e.to_fraction) * (total - 1);
      return hi >= from - margin && lo <= to + margin;
    }) as OrganKey[];
    if (!expected.length) continue;
    const indices = spread(from, to, 9);
    const images = [gridImage(v, 'axial', indices, 'soft', 320)];
    if (i === count - 1 && typeof lungTop === 'number') images.push(gridImage(v, 'axial', indices, 'lung', 256));
    emit({ type: 'step.started', step: `region-${names[i]}`, label: `Region ${i + 1} of ${count}: slices ${from} to ${to}` });
    try {
      const data = await converse(client, {
        system: REGION_SYSTEM,
        user: parts(regionTask({ patient: ctx.patient, contrast: ctx.contrast, name: names[i], from, to, gridDescriptions: images.map((x) => x.description), organs: expected }), images),
        finalTool: SUBMIT_OBSERVATIONS, schema: SubmitObservationsSchema, purpose: `region ${names[i]}`, zoom: zoomFor(),
      });
      record(data, 'region', names[i]);
    } catch (e) {
      if (e instanceof AnalysisError && /Cancelled|budget/.test(e.message)) throw e;
      warn(`Region ${i + 1} could not be analysed: ${e instanceof Error ? e.message : 'unknown error'}`);
    }
    emit({ type: 'step.finished', step: `region-${names[i]}`, label: `Region ${i + 1} done` });
  }
  emit({ type: 'step.finished', step: 'regions', label: 'All regions read' });

  // 3. coverage check, and one closer look at the gaps
  const report = (organs: ReturnType<typeof mergeObservations>) => emit({
    type: 'coverage',
    covered: organs.filter((o) => o.coverage === 'covered').map((o) => o.organ),
    weak: organs.filter((o) => o.coverage === 'weak').map((o) => o.organ),
    outOfScope: organs.filter((o) => o.coverage === 'out_of_scope').map((o) => o.organ),
  });
  emit({ type: 'step.started', step: 'coverage', label: 'Checking that every organ was assessed' });
  let organs = mergeObservations(observations, overview);
  report(organs);
  const gaps = gapsOf(organs);
  if (gaps.length && client.state.used < MAX_REQUESTS) {
    check();
    emit({ type: 'step.started', step: 'relook', label: `Taking a closer look at: ${gaps.map((g) => ORGANS[g.organ].label).join(', ')}` });
    const groups = groupRanges(gaps.map((g) => ({ organ: g.organ, range: rangeForGap(g, overview, total, { lo: roi.low, hi: roi.high }) })), total);
    const images = groups.map((g) => gridImage(v, 'axial', spread(g.range.lo, g.range.hi, 9), g.organs.includes('lower_chest') ? 'lung' : 'soft', 384));
    try {
      const data = await converse(client, {
        system: RELOOK_SYSTEM,
        user: parts(relookTask({
          patient: ctx.patient, contrast: ctx.contrast, gridDescriptions: images.map((x) => x.description),
          gaps: gaps.map((g) => ({ organ: g.organ, reason: g.reason ?? '', previous: g.description })),
        }), images),
        finalTool: SUBMIT_OBSERVATIONS, schema: SubmitObservationsSchema, purpose: 'closer look',
      });
      const wanted = new Set<OrganKey>(gaps.map((g) => g.organ));
      record({ observations: data.observations.filter((o) => wanted.has(o.organ) || o.organ === 'other'), flags: data.flags }, 'relook');
    } catch (e) {
      if (e instanceof AnalysisError && /Cancelled/.test(e.message)) throw e;
      warn(`The closer look failed: ${e instanceof Error ? e.message : 'unknown error'}`);
    }
    organs = mergeObservations(observations, overview);
    report(organs);
    emit({ type: 'step.finished', step: 'relook', label: 'Closer look done' });
  }
  emit({ type: 'step.finished', step: 'coverage', label: `${organs.filter((o) => o.coverage === 'weak').length} organ(s) still need the radiologist's attention` });

  const result: AnalysisResult = {
    contrast: ctx.contrast, roi, sliceCount: total, overview, organs,
    incidental: observations.filter((o) => o.organ === 'other'),
    flags, requestsUsed: client.state.used, warnings,
  };
  emit({ type: 'done', result });
  return result;
}