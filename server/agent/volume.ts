import * as nifti from 'nifti-reader-js';
import { PNG } from 'pngjs';

export type Plane = 'axial' | 'coronal' | 'sagittal';
export const PLANES: Plane[] = ['axial', 'coronal', 'sagittal'];

type Samples = Int8Array | Uint8Array | Int16Array | Uint16Array | Int32Array | Uint32Array | Float32Array | Float64Array;

export interface Volume {
  data: Samples;
  dims: [number, number, number];      // voxel axes as stored
  /** For each RAS axis (x right, y anterior, z superior): the stored axis and whether it runs backwards. */
  axes: { axis: number; flip: boolean }[];
  ras: { dims: [number, number, number]; spacing: [number, number, number] };
  slope: number;
  inter: number;
  stats: { min: number; max: number; p1: number; p99: number };
  looksLikeHU: boolean;
  orientation: string;
  datatype: string;
}

const MAX_BYTES = 700 * 1024 * 1024;

function typedArray(code: number, buffer: ArrayBuffer): { data: Samples; name: string } {
  switch (code) {
    case 2: return { data: new Uint8Array(buffer), name: 'uint8' };
    case 4: return { data: new Int16Array(buffer), name: 'int16' };
    case 8: return { data: new Int32Array(buffer), name: 'int32' };
    case 16: return { data: new Float32Array(buffer), name: 'float32' };
    case 64: return { data: new Float64Array(buffer), name: 'float64' };
    case 256: return { data: new Int8Array(buffer), name: 'int8' };
    case 512: return { data: new Uint16Array(buffer), name: 'uint16' };
    case 768: return { data: new Uint32Array(buffer), name: 'uint32' };
    default: throw new Error(`Unsupported voxel type (code ${code})`);
  }
}

export function parseNifti(input: ArrayBuffer): Volume {
  let buffer = input;
  if (nifti.isCompressed(buffer)) buffer = nifti.decompress(buffer) as ArrayBuffer;
  if (buffer.byteLength > MAX_BYTES) throw new Error('The study is too large to process.');
  if (!nifti.isNIFTI(buffer)) throw new Error('The file is not a NIfTI image.');
  const header = nifti.readHeader(buffer);
  if (!header) throw new Error('The NIfTI header could not be read.');
  if (!header.littleEndian) throw new Error('Big-endian NIfTI files are not supported.');
  const dims: [number, number, number] = [header.dims[1], header.dims[2], header.dims[3]];
  if (header.dims[0] < 3 || dims.some((d) => !(d > 0))) throw new Error('The study is not a 3D volume.');

  const voxels = dims[0] * dims[1] * dims[2];
  const { data: all, name } = typedArray(header.datatypeCode, nifti.readImage(header, buffer));
  const data = all.subarray(0, voxels) as Samples; // first volume only if 4D

  // map every RAS axis to a stored axis using the affine
  const A = header.affine;
  const used = new Set<number>();
  const axes = [0, 1, 2].map((world) => {
    let best = -1;
    let size = -1;
    for (let a = 0; a < 3; a++) {
      const value = Math.abs(A[world][a]);
      if (!used.has(a) && value > size) { best = a; size = value; }
    }
    used.add(best);
    return { axis: best, flip: A[world][best] < 0 };
  });
  const spacing = axes.map(({ axis }) =>
    Math.hypot(A[0][axis], A[1][axis], A[2][axis]) || 1) as [number, number, number];
  const rasDims = axes.map(({ axis }) => dims[axis]) as [number, number, number];
  const letters = [['R', 'L'], ['A', 'P'], ['S', 'I']];
  const orientation = [0, 1, 2].map((a) => {
    const world = axes.findIndex((m) => m.axis === a);
    return letters[world][axes[world].flip ? 1 : 0];
  }).join('');

  const slope = header.scl_slope && header.scl_slope !== 0 ? header.scl_slope : 1;
  const inter = header.scl_inter || 0;

  // statistics from a sample of voxels
  const step = Math.max(1, Math.floor(voxels / 400_000));
  const sample: number[] = [];
  for (let i = 0; i < voxels; i += step) sample.push(data[i] * slope + inter);
  sample.sort((a, b) => a - b);
  const at = (q: number) => sample[Math.min(sample.length - 1, Math.floor(q * sample.length))];
  const stats = { min: sample[0], max: sample[sample.length - 1], p1: at(0.01), p99: at(0.99) };

  return {
    data, dims, axes, ras: { dims: rasDims, spacing }, slope, inter, stats,
    looksLikeHU: stats.min <= -200 && stats.max >= 200,
    orientation, datatype: name,
  };
}

/** Value at integer RAS indices. */
function sampleRas(v: Volume, x: number, y: number, z: number): number {
  const c = [x, y, z];
  const idx = [0, 0, 0];
  for (let w = 0; w < 3; w++) {
    const { axis, flip } = v.axes[w];
    idx[axis] = flip ? v.dims[axis] - 1 - c[w] : c[w];
  }
  return v.data[idx[0] + idx[1] * v.dims[0] + idx[2] * v.dims[0] * v.dims[1]] * v.slope + v.inter;
}

export interface Slice { width: number; height: number; values: Float32Array }

export function sliceCount(v: Volume, plane: Plane): number {
  return v.ras.dims[plane === 'axial' ? 2 : plane === 'coronal' ? 1 : 0];
}

/**
 * Radiological display: patient right on the left of the screen, anterior up (axial),
 * superior up (coronal, sagittal), anterior on the left (sagittal). Pixels are square in mm.
 */
export function extractSlice(v: Volume, plane: Plane, index: number, maxSize = 512): Slice {
  const [nx, ny, nz] = v.ras.dims;
  const [sx, sy, sz] = v.ras.spacing;
  const count = sliceCount(v, plane);
  const k = Math.min(count - 1, Math.max(0, Math.round(index)));
  const [cols, rows, colMm, rowMm] =
    plane === 'axial' ? [nx, ny, sx, sy] : plane === 'coronal' ? [nx, nz, sx, sz] : [ny, nz, sy, sz];
  const widthMm = cols * colMm;
  const heightMm = rows * rowMm;
  const scale = maxSize / Math.max(widthMm, heightMm);
  const width = Math.max(1, Math.round(widthMm * scale));
  const height = Math.max(1, Math.round(heightMm * scale));
  const values = new Float32Array(width * height);

  const read = (sc: number, sr: number): number => {
    if (plane === 'axial') return sampleRas(v, nx - 1 - sc, ny - 1 - sr, k);
    if (plane === 'coronal') return sampleRas(v, nx - 1 - sc, k, nz - 1 - sr);
    return sampleRas(v, k, ny - 1 - sc, nz - 1 - sr);
  };
  for (let r = 0; r < height; r++) {
    const fr = Math.min(rows - 1, Math.max(0, ((r + 0.5) * heightMm) / height / rowMm - 0.5));
    const r0 = Math.floor(fr);
    const r1 = Math.min(rows - 1, r0 + 1);
    const wr = fr - r0;
    for (let c = 0; c < width; c++) {
      const fc = Math.min(cols - 1, Math.max(0, ((c + 0.5) * widthMm) / width / colMm - 0.5));
      const c0 = Math.floor(fc);
      const c1 = Math.min(cols - 1, c0 + 1);
      const wc = fc - c0;
      values[r * width + c] =
        read(c0, r0) * (1 - wc) * (1 - wr) + read(c1, r0) * wc * (1 - wr) +
        read(c0, r1) * (1 - wc) * wr + read(c1, r1) * wc * wr;
    }
  }
  return { width, height, values };
}

export const PRESETS = ['soft', 'liver', 'lung', 'bone', 'auto'] as const;
export type Preset = (typeof PRESETS)[number];
const CT_WINDOWS: Record<Exclude<Preset, 'auto'>, [number, number]> = {
  soft: [400, 50], liver: [150, 70], lung: [1500, -600], bone: [1800, 400],
};

/** [low, high]. Falls back to the 1st-99th percentile when values are not Hounsfield units. */
export function windowRange(v: Volume, preset: Preset): { low: number; high: number; fallback: boolean } {
  if (preset !== 'auto' && v.looksLikeHU) {
    const [width, level] = CT_WINDOWS[preset];
    return { low: level - width / 2, high: level + width / 2, fallback: false };
  }
  return { low: v.stats.p1, high: Math.max(v.stats.p99, v.stats.p1 + 1), fallback: preset !== 'auto' };
}

export function toGray(slice: Slice, low: number, high: number): Uint8Array {
  const out = new Uint8Array(slice.values.length);
  const span = high - low || 1;
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.max(0, Math.min(255, Math.round(((slice.values[i] - low) / span) * 255)));
  }
  return out;
}

export function encodePng(width: number, height: number, gray: Uint8Array): Buffer {
  const png = new PNG({ width, height });
  for (let i = 0; i < gray.length; i++) {
    png.data[i * 4] = png.data[i * 4 + 1] = png.data[i * 4 + 2] = gray[i];
    png.data[i * 4 + 3] = 255;
  }
  return PNG.sync.write(png);
}

/** Evenly spaced slice numbers inside the central 90% of the stack. */
export function pickIndices(total: number, count: number): number[] {
  const lo = Math.floor(total * 0.05);
  const hi = Math.ceil(total * 0.95) - 1;
  if (count <= 1 || hi <= lo) return [Math.round((lo + hi) / 2)];
  return Array.from({ length: count }, (_, i) => Math.round(lo + ((hi - lo) * i) / (count - 1)));
}

/** Row-major grid of slices (first slice top-left) separated by a 2 px gap. */
export function montage(v: Volume, plane: Plane, indices: number[], preset: Preset, tile = 256) {
  const { low, high, fallback } = windowRange(v, preset);
  const cols = Math.ceil(Math.sqrt(indices.length));
  const rows = Math.ceil(indices.length / cols);
  const gap = 2;
  const width = cols * tile + (cols - 1) * gap;
  const height = rows * tile + (rows - 1) * gap;
  const canvas = new Uint8Array(width * height).fill(60);
  indices.forEach((index, n) => {
    const slice = extractSlice(v, plane, index, tile);
    const gray = toGray(slice, low, high);
    const ox = (n % cols) * (tile + gap) + Math.floor((tile - slice.width) / 2);
    const oy = Math.floor(n / cols) * (tile + gap) + Math.floor((tile - slice.height) / 2);
    for (let r = 0; r < slice.height; r++) {
      canvas.set(gray.subarray(r * slice.width, (r + 1) * slice.width), (oy + r) * width + ox);
    }
  });
  return { png: encodePng(width, height, canvas), cols, rows, fallback };
}