import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { parseNifti } from './volume.ts';
import { runAnalysis, MAX_REQUESTS } from './analysis.ts';
import type { LlmClient, LlmRequest, LlmReply } from './llm.ts';
import type { AnalysisEvent } from './types.ts';

// synthetic CT: 64 x 64 x 200 voxels of 3 mm, HU values
function makeNifti(nx: number, ny: number, nz: number) {
  const h = Buffer.alloc(352);
  h.writeInt32LE(348, 0); h.writeInt16LE(3, 40); [nx, ny, nz].forEach((d, n) => h.writeInt16LE(d, 42 + 2 * n));
  h.writeInt16LE(4, 70); h.writeInt16LE(16, 72); h.writeFloatLE(1, 76); [3, 3, 3].forEach((p, n) => h.writeFloatLE(p, 80 + 4 * n));
  h.writeFloatLE(352, 108); h.writeFloatLE(1, 112); h.writeInt16LE(1, 254);
  [[3, 0, 0, 0], [0, 3, 0, 0], [0, 0, 3, 0]].forEach((row, r) => row.forEach((v, n) => h.writeFloatLE(v, 280 + 16 * r + 4 * n)));
  h.write('n+1\0', 344, 'latin1');
  const img = Buffer.alloc(nx * ny * nz * 2);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++)
    img.writeInt16LE(Math.hypot(i - 32, j - 32) < 25 ? 40 : -1000, 2 * (i + j * nx + k * nx * ny));
  const b = Buffer.concat([h, img]);
  return gzipSync(b);
}
const gz = makeNifti(64, 64, 200);
const volume = parseNifti(gz.buffer.slice(gz.byteOffset, gz.byteOffset + gz.byteLength) as ArrayBuffer);

const call = (id: string, name: string, args: unknown) => ({ id, name, arguments: typeof args === 'string' ? args : JSON.stringify(args) });
const obs = (organ: string, o: Record<string, unknown> = {}) => ({ organ, visibility: 'seen', status: 'normal', confidence: 'high', description: `${organ} ok`, slices: [], not_evaluated: [], ...o });

// scripted model: decides the answer from what the prompt asks for
function fake(options: { badJsonOnce?: boolean; failOverview?: boolean } = {}) {
  const log: { purpose: string; images: number; tools: string[]; choice?: string }[] = [];
  let badSent = false; let zoomedUpper = false;
  const client: LlmClient = {
    async complete(req: LlmRequest): Promise<LlmReply> {
      const sys = String(req.messages[0].content);
      const user = req.messages[1].content as { type: string; text?: string }[];
      const text = user[0].text ?? '';
      const images = user.filter((p) => p.type === 'image_url').length;
      const purpose = sys.includes('closer views') ? 'relook' : sys.includes('Image conventions') && text.includes('overview images') ? 'overview' : 'region';
      log.push({ purpose, images, tools: (req.tools ?? []).map((t) => t.name), choice: req.toolChoice });
      const reply = (tc: ReturnType<typeof call>[]): LlmReply => ({ text: '', toolCalls: tc, model: 'fake', ms: 1 });
      if (purpose === 'overview') {
        if (options.failOverview) return reply([call('1', 'submit_overview', '{not json')]);
        return reply([call('1', 'submit_overview', {
          organs: [
            { organ: 'liver', in_scan: true, from_fraction: 0.25, to_fraction: 0.7 },
            { organ: 'pancreas', in_scan: true, from_fraction: 0.2, to_fraction: 0.3 },
            { organ: 'adrenals', in_scan: true, from_fraction: 0.28, to_fraction: 0.35 },
            { organ: 'gallbladder', in_scan: true, from_fraction: 0.1, to_fraction: 0.2 },
            { organ: 'kidneys', in_scan: true, from_fraction: 0.0, to_fraction: 0.25 },
            { organ: 'lower_chest', in_scan: true, from_fraction: 0.6, to_fraction: 0.75 },
            { organ: 'bladder', in_scan: false }, { organ: 'reproductive', in_scan: false },
          ],
          lung_bases_top_fraction: 0.62, pelvis_included: false, notes: '',
        })]);
      }
      const marker = text.match(/Region "(\w+)"/)?.[1];
      if (purpose === 'region' && marker === 'upper' && !zoomedUpper && req.toolChoice === 'auto') {
        zoomedUpper = true;
        return reply([call('z', 'get_slices', { plane: 'axial', from_slice: 100, to_slice: 110, window: 'lung', reason: 'nodule check' })]);
      }
      if (purpose === 'region' && options.badJsonOnce && !badSent && marker === 'lower') { badSent = true; return reply([call('b', 'submit_observations', { observations: [{ organ: 'liver' }] })]); }
      if (purpose === 'region') {
        if (marker === 'lower') return reply([call('r', 'submit_observations', { observations: [obs('kidneys'), obs('bowel', { confidence: 'medium' }), obs('gallbladder', { description: 'gallbladder seen' }), obs('vessels')], flags: [] })]);
        if (marker === 'middle') return reply([call('r', 'submit_observations', { observations: [obs('liver'), obs('spleen'), obs('gallbladder', { visibility: 'not_seen', status: 'indeterminate', confidence: 'low', description: 'not identified' }), obs('pancreas', { visibility: 'partial', confidence: 'low' }), obs('adrenals', { visibility: 'partial', confidence: 'low' })], flags: [] })]);
        return reply([call('r', 'submit_observations', { observations: [obs('lower_chest', { status: 'abnormal', confidence: 'low', description: 'small nodule right lower lobe', slices: [105, 9999] })], flags: [{ severity: 'important', message: 'Possible nodule', organ: 'lower_chest', slice: 105 }] })]);
      }
      // closer look: pancreas resolved, gallbladder seen, adrenals still weak
      return reply([call('l', 'submit_observations', { observations: [obs('pancreas', { confidence: 'medium' }), obs('gallbladder', { visibility: 'not_seen', status: 'indeterminate', confidence: 'low', description: 'still not identified' }), obs('adrenals', { visibility: 'partial', confidence: 'low' }), obs('liver')], flags: [] })]);
    },
  };
  return { client, log };
}

const ctx = { volume, patient: { age: 50, sex: 'M' as const, indication: 'pain' }, contrast: 'with' as const };

// scenario 1: the full flow
{
  const events: AnalysisEvent[] = [];
  const { client, log } = fake({ badJsonOnce: true });
  const r = await runAnalysis(ctx, client, (e) => events.push(e));
  const by = Object.fromEntries(r.organs.map((o) => [o.organ, o]));
  console.log('requests', r.requestsUsed, '| ROI', r.roi, '| purposes', log.map((l) => l.purpose).join(','));
  assert.deepEqual(by.bladder.coverage, 'out_of_scope');
  assert.equal(by.reproductive.coverage, 'out_of_scope');
  assert.equal(by.pancreas.coverage, 'covered', 'pancreas resolved by closer look');
  assert.equal(by.gallbladder.coverage, 'weak');
  assert.equal(by.adrenals.coverage, 'weak');
  assert.equal(by.lower_chest.status, 'abnormal');
  assert.ok(by.lower_chest.slices.every((s) => s <= 199), 'slice numbers are clamped');
  assert.equal(by.liver.coverage, 'covered');
  assert.equal(r.flags.length, 1);
  assert.ok(events.some((e) => e.type === 'tool.call'), 'zoom happened');
  assert.equal(events.at(-1)?.type, 'done');
  // requests: overview 1 + lower 2 (bad json retry) + middle 1 + upper 2 (zoom) + relook 1 = 7
  assert.equal(r.requestsUsed, 7);
  assert.ok(log.find((l) => l.purpose === 'relook')!.images >= 1);
  const first = events.findIndex((e) => e.type === 'coverage'); const last = events.findLastIndex((e) => e.type === 'coverage');
  assert.ok(first !== last, 'coverage reported before and after the closer look');
  console.log('weak after relook:', r.organs.filter((o) => o.coverage === 'weak').map((o) => `${o.organ} (${o.reason})`));
}
// scenario 2: overview fails, analysis still runs
{
  const events: AnalysisEvent[] = [];
  const r = await runAnalysis(ctx, fake({ failOverview: true }).client, (e) => events.push(e));
  assert.ok(r.warnings.some((w) => /overview failed/.test(w)));
  assert.equal(r.roi.high, 199);
  console.log('overview failure handled, requests', r.requestsUsed);
}
// scenario 3: cancel
{
  const ac = new AbortController(); ac.abort();
  await assert.rejects(runAnalysis({ ...ctx, signal: ac.signal }, fake().client, () => {}), /Cancelled/);
  console.log('cancel ok');
}
// scenario 4: a model that never calls a tool must not crash or exceed the budget
{
  const mute: LlmClient = { complete: async () => ({ text: 'I see a CT scan.', toolCalls: [], model: 'mute', ms: 1 }) };
  const r = await runAnalysis(ctx, mute, () => {});
  assert.ok(r.requestsUsed <= MAX_REQUESTS && r.warnings.length > 0);
  assert.ok(r.organs.every((o) => o.coverage !== 'covered'), 'nothing is claimed as covered without evidence');
  console.log('mute model handled, requests', r.requestsUsed, 'warnings', r.warnings.length);
}
// scenario 4b: a model that runs out of tokens while thinking gets a second try with more room
{
  const inner = fake().client;
  let truncated = 0;
  const model: LlmClient = {
    async complete(req) {
      if ((req.maxTokens ?? 0) < 12000) { truncated++; return { text: '', toolCalls: [], model: 'thinker', ms: 1, finishReason: 'length', completionTokens: req.maxTokens }; }
      return inner.complete(req);
    },
  };
  const events: AnalysisEvent[] = [];
  const r = await runAnalysis(ctx, model, (e) => events.push(e));
  const by = Object.fromEntries(r.organs.map((o) => [o.organ, o]));
  assert.equal(truncated, 1, 'only the first call wastes a request; later calls start with more room');
  assert.equal(by.liver.coverage, 'covered', 'results arrive after the retry with more tokens');
  assert.ok(events.some((e) => e.type === 'llm.request' && e.finishReason === 'length'), 'truncation is visible in the log');
  console.log('truncation recovered, requests', r.requestsUsed, 'truncated', truncated);
}
// scenario 4c: a model that writes the JSON in plain text instead of calling the tool
{
  const inner = fake().client;
  const model: LlmClient = {
    async complete(req) {
      const reply = await inner.complete(req);
      const tc = reply.toolCalls.find((t) => t.name.startsWith('submit_'));
      return tc ? { ...reply, text: 'Here is my answer:\n```json\n' + tc.arguments + '\n```', toolCalls: [] } : reply;
    },
  };
  const r = await runAnalysis(ctx, model, () => {});
  const by = Object.fromEntries(r.organs.map((o) => [o.organ, o]));
  assert.equal(by.liver.coverage, 'covered'); assert.equal(by.bladder.coverage, 'out_of_scope');
  assert.equal(r.warnings.length, 0);
  console.log('json-in-text accepted, requests', r.requestsUsed);
}
// scenario 4d: the failure message explains what the model did
{
  const mute: LlmClient = { complete: async () => ({ text: 'I see a CT scan of the abdomen.', toolCalls: [], model: 'mute', ms: 1, finishReason: 'stop', completionTokens: 12 }) };
  const r = await runAnalysis(ctx, mute, () => {});
  assert.ok(r.warnings.some((w) => /finish stop, 12 tokens, said: "I see a CT scan/.test(w)), r.warnings.join(' | '));
  console.log('diagnostic warning:', r.warnings[0]);
}
// scenario 5: the streaming route
{
  const express = (await import('express')).default;
  const { registerAnalysisDebug } = await import('./analysisRoute.ts');
  const app = express(); const router = express.Router();
  router.use((_q, res, next) => { res.locals.user = { id: 'u1' }; res.locals.accessToken = 't'; next(); });
  registerAnalysisDebug(router, { llm: fake().client, load: async (_e, _u, _t, contrast) => ({ ...ctx, contrast }) });
  app.use('/api/agent', router);
  const server = app.listen(3057);
  const id = '00000000-0000-0000-0000-000000000001';
  const bad = await fetch(`http://localhost:3057/api/agent/debug/analyze?examId=x&contrast=with`);
  assert.equal(bad.status, 400);
  const res = await fetch(`http://localhost:3057/api/agent/debug/analyze?examId=${id}&contrast=with`);
  assert.match(res.headers.get('content-type') ?? '', /text\/event-stream/);
  const body = await res.text();
  const events = body.split('\n\n').filter((c) => c.startsWith('data: ')).map((c) => JSON.parse(c.slice(6)));
  assert.equal(events[0].step, 'intake');
  assert.equal(events.at(-1).type, 'done');
  console.log('stream ok:', events.length, 'events, first:', events[0].label);
  server.close();
}
const gb = (await runAnalysis(ctx, fake().client, () => {})).organs.find((o) => o.organ === 'gallbladder')!;
assert.equal(gb.status, 'indeterminate'); assert.equal(gb.reason, 'Not visible where expected.');
console.log('all analysis checks passed');