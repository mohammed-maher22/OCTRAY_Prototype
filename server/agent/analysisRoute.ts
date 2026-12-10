import type { Request, Response, Router } from 'express';
import { AnalysisError, runAnalysis, type AnalysisContext } from './analysis.ts';
import { openRouterClient, type LlmClient } from './llm.ts';
import { isUuid, loadVolume, userClient } from './studyStore.ts';
import type { AnalysisEvent, Contrast, PatientContext } from './types.ts';

export interface AnalysisDeps {
  llm: LlmClient;
  load: (examId: string, userId: string, token: string, contrast: Contrast) => Promise<Omit<AnalysisContext, 'signal'>>;
}

const ageFrom = (dob?: string) => {
  if (!dob) return undefined;
  const born = new Date(dob);
  if (Number.isNaN(born.getTime())) return undefined;
  const now = new Date();
  let age = now.getFullYear() - born.getFullYear();
  if (now < new Date(now.getFullYear(), born.getMonth(), born.getDate())) age--;
  return age >= 0 && age < 130 ? age : undefined;
};

const defaultDeps: AnalysisDeps = {
  llm: openRouterClient,
  async load(examId, userId, token, contrast) {
    const volume = await loadVolume(examId, userId, token);
    const { data, error } = await userClient(token)
      .from('examinations').select('clinical_indication, patients(dob, sex)').eq('id', examId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new Error('Examination not found.');
    const patient = (Array.isArray(data.patients) ? data.patients[0] : data.patients) as { dob?: string; sex?: 'M' | 'F' | 'Other' } | null;
    // only age, sex and the indication leave the server: no name and no ID
    const context: PatientContext = { age: ageFrom(patient?.dob), sex: patient?.sex, indication: data.clinical_indication ?? '' };
    return { volume, patient: context, contrast };
  },
};

let running = false; // one analysis at a time for the whole server protects the shared free daily requests

/** Temporary test route. The orchestrator in step E reuses runAnalysis and stores the events. */
export function registerAnalysisDebug(router: Router, deps: AnalysisDeps = defaultDeps) {
  router.get('/debug/analyze', async (req: Request, res: Response) => {
    const examId = req.query.examId;
    const contrast = req.query.contrast as Contrast;
    if (!isUuid(examId)) return res.status(400).json({ error: 'Invalid examination id' });
    if (!['with', 'without', 'unknown'].includes(contrast)) return res.status(400).json({ error: 'Contrast must be with, without or unknown' });
    const userId = res.locals.user.id as string;
    if (running) return res.status(409).json({ error: 'An analysis is already running. Try again in a minute.' });
    running = true;

    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    const abort = new AbortController();
    res.on('close', () => abort.abort());
    const send = (event: AnalysisEvent) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`); };
    const heartbeat = setInterval(() => { if (!res.writableEnded) res.write(': keep-alive\n\n'); }, 15_000);

    try {
      send({ type: 'step.started', step: 'intake', label: 'Loading the study' });
      const base = await deps.load(examId, userId, res.locals.accessToken, contrast);
      send({ type: 'step.finished', step: 'intake', label: `Study loaded (${base.volume.ras.dims.join(' x ')} voxels)` });
      await runAnalysis({ ...base, signal: abort.signal }, deps.llm, send);
    } catch (e) {
      const cancelled = e instanceof AnalysisError && e.message === 'Cancelled';
      if (!cancelled) console.error('[agent] analysis failed', e);
      send({ type: 'error', message: cancelled ? 'Cancelled' : e instanceof Error ? e.message.slice(0, 300) : 'Analysis failed' });
    } finally {
      clearInterval(heartbeat);
      running = false;
      res.end();
    }
  });
}