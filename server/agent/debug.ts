import type { Request, Response, Router } from 'express';
import { isUuid, loadVolume } from './studyStore.ts';
import {
  PLANES, PRESETS, encodePng, extractSlice, montage, pickIndices, sliceCount, toGray, windowRange,
  type Plane, type Preset,
} from './volume.ts';

const number = (value: unknown, fallback: number, min: number, max: number) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

async function open(req: Request, res: Response) {
  const examId = req.query.examId;
  const plane = (req.query.plane ?? 'axial') as Plane;
  const preset = (req.query.preset ?? 'soft') as Preset;
  if (!isUuid(examId)) throw Object.assign(new Error('Invalid examination id'), { http: 400 });
  if (!PLANES.includes(plane)) throw Object.assign(new Error('Unknown plane'), { http: 400 });
  if (!PRESETS.includes(preset)) throw Object.assign(new Error('Unknown window preset'), { http: 400 });
  const volume = await loadVolume(examId, res.locals.user.id, res.locals.accessToken);
  return { volume, plane, preset };
}

/** Temporary tools to check that studies are decoded correctly. Step C reuses the same functions. */
export function registerStudyDebug(router: Router) {
  const handle = (fn: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (e) {
      const status = (e as { http?: number }).http ?? 500;
      if (status === 500) console.error('[agent] study debug failed', e);
      res.status(status).json({ error: e instanceof Error ? e.message : 'Request failed' });
    }
  };

  router.get('/debug/info', handle(async (req, res) => {
    const { volume: v } = await open(req, res);
    res.json({
      datatype: v.datatype, storedDims: v.dims, orientation: v.orientation,
      rasDims: v.ras.dims, spacingMm: v.ras.spacing.map((s) => Number(s.toFixed(3))),
      slices: { axial: sliceCount(v, 'axial'), coronal: sliceCount(v, 'coronal'), sagittal: sliceCount(v, 'sagittal') },
      valueRange: v.stats, looksLikeHounsfield: v.looksLikeHU,
    });
  }));

  router.get('/debug/slice', handle(async (req, res) => {
    const { volume: v, plane, preset } = await open(req, res);
    const total = sliceCount(v, plane);
    const index = number(req.query.index, Math.floor(total / 2), 0, total - 1);
    const slice = extractSlice(v, plane, index, number(req.query.size, 512, 64, 1024));
    const { low, high, fallback } = windowRange(v, preset);
    res.set({ 'Content-Type': 'image/png', 'X-Slice-Index': String(index), 'X-Slice-Total': String(total), 'X-Window-Fallback': String(fallback) });
    res.send(encodePng(slice.width, slice.height, toGray(slice, low, high)));
  }));

  router.get('/debug/montage', handle(async (req, res) => {
    const { volume: v, plane, preset } = await open(req, res);
    const indices = pickIndices(sliceCount(v, plane), number(req.query.count, 9, 1, 16));
    const result = montage(v, plane, indices, preset, number(req.query.tile, 256, 64, 384));
    res.set({ 'Content-Type': 'image/png', 'X-Slice-Indices': indices.join(','), 'X-Window-Fallback': String(result.fallback) });
    res.send(result.png);
  }));
}