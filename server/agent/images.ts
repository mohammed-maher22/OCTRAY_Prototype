import { PRESETS, encodePng, extractSlice, montage, sliceCount, toGray, windowRange, type Plane, type Preset, type Volume } from './volume.ts';

export const dataUrl = (png: Buffer) => `data:image/png;base64,${png.toString('base64')}`;
export { PRESETS };

/** n slice numbers spread evenly from lo to hi, both included, without duplicates. */
export function spread(lo: number, hi: number, n: number): number[] {
  if (hi <= lo) return [Math.round(lo)];
  const count = Math.min(n, Math.round(hi) - Math.round(lo) + 1);
  const out = Array.from({ length: count }, (_, i) => Math.round(lo + ((hi - lo) * i) / Math.max(1, count - 1)));
  return [...new Set(out)];
}

export interface ViewImage { url: string; description: string }

/** Whole-scan views. Their full height is the full scan height, so the model can give positions as fractions. */
export function overviewImages(v: Volume): ViewImage[] {
  const view = (plane: Plane, fraction: number, description: string): ViewImage => {
    const index = Math.round(fraction * (sliceCount(v, plane) - 1));
    const slice = extractSlice(v, plane, index, 512);
    const { low, high } = windowRange(v, 'soft');
    return { url: dataUrl(encodePng(slice.width, slice.height, toGray(slice, low, high))), description };
  };
  return [
    view('coronal', 0.5, 'Image 1: coronal slice at mid-depth (soft tissue window)'),
    view('coronal', 0.4, 'Image 2: coronal slice slightly posterior (soft tissue window)'),
    view('sagittal', 0.5, 'Image 3: sagittal slice at the midline (soft tissue window)'),
  ];
}

export function gridImage(v: Volume, plane: Plane, indices: number[], preset: Preset, tile: number): ViewImage & { indices: number[]; fallback: boolean } {
  const result = montage(v, plane, indices, preset, tile);
  return {
    url: dataUrl(result.png), indices, fallback: result.fallback,
    description: `A ${result.cols} by ${result.rows} grid of ${plane} slices (${preset} window). Slice numbers in reading order: ${indices.join(', ')}.`,
  };
}
