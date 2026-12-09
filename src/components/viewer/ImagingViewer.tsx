import { useEffect, useRef, useState } from 'react';
import { DRAG_MODE, Niivue } from '@niivue/niivue';
import { supabase } from '../../lib/supabase';

type View = 'Axial' | 'Coronal' | 'Sagittal' | 'MPR' | '3D';
type Tool = 'Scroll' | 'W/L' | 'Pan/Zoom';

const VIEWS: View[] = ['Axial', 'Coronal', 'Sagittal', 'MPR', '3D'];
const TOOLS: Tool[] = ['Scroll', 'W/L', 'Pan/Zoom'];
// CT presets as [window width, window level] in HU
const PRESETS: Record<string, [number, number]> = {
  'Soft tissue': [400, 50],
  Liver: [150, 70],
  Lung: [1500, -600],
  Bone: [1800, 400],
};
// voxel axis that each single-plane view scrolls through
const AXIS: Partial<Record<View, number>> = { Sagittal: 0, Coronal: 1, Axial: 2 };

function applyWindow(nv: Niivue, preset: string) {
  const [width, level] = PRESETS[preset];
  nv.volumes[0].cal_min = level - width / 2;
  nv.volumes[0].cal_max = level + width / 2;
  nv.updateGLVolume();
}

export interface ImagingViewerProps {
  storagePath?: string | null;
}

export function ImagingViewer({ storagePath }: ImagingViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const nvRef = useRef<Niivue | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState<View>('Axial');
  const [tool, setTool] = useState<Tool>('Scroll');
  const [preset, setPreset] = useState('Soft tissue');
  const [vox, setVox] = useState([0, 0, 0]);
  const [dims, setDims] = useState([1, 1, 1]);

  // one NiiVue instance and canvas per study
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    const nv = new Niivue({ backColor: [0, 0, 0, 1], crosshairWidth: 0.5 });
    nvRef.current = null;
    setStatus('loading');
    setError('');
    setView('Axial');
    setTool('Scroll');
    setPreset('Soft tissue');

    (async () => {
      try {
        if (!storagePath) throw new Error('This examination has no study file.');
        const { data, error: urlError } = await supabase.storage
          .from('studies')
          .createSignedUrl(storagePath, 600);
        if (urlError) throw urlError;
        if (cancelled) return;
        await nv.attachToCanvas(canvas);
        if (cancelled) return;
        nv.onLocationChange = (location) => {
          const next = (location as { vox?: number[] }).vox;
          if (next && !cancelled) setVox([next[0], next[1], next[2]].map(Math.round));
        };
        await nv.loadVolumes([{ url: data.signedUrl, name: 'study.nii.gz' }]);
        if (cancelled) return;
        const volume = nv.volumes[0];
        if (!volume?.dimsRAS) throw new Error('The study could not be read.');
        nv.setRadiologicalConvention(true);
        nvRef.current = nv;
        setDims(volume.dimsRAS.slice(1, 4));
        setStatus('ready');
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : 'Unable to load the study.');
        setStatus('error');
      }
    })();

    return () => {
      cancelled = true;
      nvRef.current = null;
      nv.cleanup();
    };
  }, [storagePath, attempt]);

  useEffect(() => {
    const nv = nvRef.current;
    if (status !== 'ready' || !nv) return;
    nv.setSliceType({
      Axial: nv.sliceTypeAxial,
      Coronal: nv.sliceTypeCoronal,
      Sagittal: nv.sliceTypeSagittal,
      MPR: nv.sliceTypeMultiplanar,
      '3D': nv.sliceTypeRender,
    }[view]);
  }, [view, status]);

  useEffect(() => {
    const nv = nvRef.current;
    if (status !== 'ready' || !nv) return;
    const primary = { Scroll: DRAG_MODE.crosshair, 'W/L': DRAG_MODE.windowing, 'Pan/Zoom': DRAG_MODE.pan }[tool];
    nv.setMouseEventConfig({ leftButton: { primary }, rightButton: DRAG_MODE.pan, centerButton: DRAG_MODE.pan });
  }, [tool, status]);

  useEffect(() => {
    const nv = nvRef.current;
    if (status === 'ready' && nv) applyWindow(nv, preset);
  }, [preset, status]);

  const axis = AXIS[view];
  const goToSlice = (slice: number) => {
    if (axis === undefined) return;
    const delta = [0, 0, 0];
    delta[axis] = slice - vox[axis];
    nvRef.current?.moveCrosshairInVox(delta[0], delta[1], delta[2]);
  };
  const reset = () => {
    const nv = nvRef.current;
    if (!nv) return;
    nv.setPan2Dxyzmm([0, 0, 0, 1]);
    setPreset('Soft tissue');
    applyWindow(nv, 'Soft tissue');
  };

  const button = (active: boolean) =>
    `rounded px-2.5 py-1 text-xs font-medium ${active ? 'bg-teal-700 text-white' : 'text-slate-300 hover:bg-slate-700'}`;

  return (
    <div className="flex h-full min-h-0 w-full flex-col bg-slate-950">
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-800 p-2">
        {VIEWS.map((v) => (
          <button key={v} type="button" className={button(view === v)} aria-pressed={view === v} onClick={() => setView(v)}>{v}</button>
        ))}
        <span className="mx-1 h-4 w-px bg-slate-700" />
        {TOOLS.map((t) => (
          <button key={t} type="button" className={button(tool === t)} aria-pressed={tool === t} onClick={() => setTool(t)}>{t}</button>
        ))}
        <select
          aria-label="Window preset"
          className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200"
          value={preset}
          onChange={(e) => setPreset(e.target.value)}
        >
          {Object.keys(PRESETS).map((name) => <option key={name}>{name}</option>)}
        </select>
        <button type="button" className={button(false)} onClick={reset}>Reset</button>
      </div>

      <div className="relative min-h-0 flex-1">
        <canvas key={`${storagePath}-${attempt}`} ref={canvasRef} className="h-full w-full outline-none" />
        {status !== 'ready' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950 p-4 text-center text-sm text-slate-300">
            {status === 'loading' ? 'Loading study...' : (
              <>
                <span>{error}</span>
                <button type="button" className={button(true)} onClick={() => setAttempt((n) => n + 1)}>Retry</button>
              </>
            )}
          </div>
        )}
      </div>

      {status === 'ready' && axis !== undefined && (
        <div className="flex items-center gap-3 border-t border-slate-800 px-3 py-2 text-xs text-slate-300">
          <input
            type="range" aria-label="Slice" className="flex-1 accent-teal-600"
            min={0} max={dims[axis] - 1} value={vox[axis]}
            onChange={(e) => goToSlice(Number(e.target.value))}
          />
          <span className="tabular-nums">Slice {vox[axis] + 1}/{dims[axis]}</span>
        </div>
      )}
    </div>
  );
}

export default ImagingViewer;