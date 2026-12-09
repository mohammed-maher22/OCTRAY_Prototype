import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

interface ExamOption { id: string; accession_number: string }
interface Info {
  datatype: string; orientation: string; rasDims: number[]; spacingMm: number[];
  slices: Record<Plane, number>; valueRange: { min: number; max: number }; looksLikeHounsfield: boolean;
}
type Plane = 'axial' | 'coronal' | 'sagittal';

const field = 'rounded-lg border border-[#DCE2EA] bg-white px-2 py-1.5 text-xs';
const button = 'rounded-lg border border-[#DCE2EA] bg-white px-3 py-1.5 text-xs font-semibold hover:bg-[#F4F6F9] disabled:opacity-40';

async function authorized(path: string): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  return fetch(`/api/agent${path}`, { cache: 'no-store', headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` } });
}

export function StudyDebugPanel() {
  const [exams, setExams] = useState<ExamOption[]>([]);
  const [examId, setExamId] = useState('');
  const [plane, setPlane] = useState<Plane>('axial');
  const [preset, setPreset] = useState('soft');
  const [info, setInfo] = useState<Info | null>(null);
  const [index, setIndex] = useState(0);
  const [image, setImage] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void supabase.from('examinations').select('id, accession_number').eq('upload_status', 'ready')
      .order('created_at', { ascending: false }).limit(50)
      .then(({ data }) => { setExams(data ?? []); if (data?.[0]) setExamId(data[0].id); });
  }, []);
  useEffect(() => () => { if (image) URL.revokeObjectURL(image); }, [image]);

  const show = async (path: string) => {
    setBusy(true);
    setError('');
    try {
      const response = await authorized(path);
      if (!response.ok) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error ?? `Request failed (${response.status})`);
      const next = URL.createObjectURL(await response.blob());
      setImage(next);
      setNote(response.headers.get('X-Slice-Indices') ? `Slices ${response.headers.get('X-Slice-Indices')}` : `Slice ${Number(response.headers.get('X-Slice-Index')) + 1}/${response.headers.get('X-Slice-Total')}`
        + (response.headers.get('X-Window-Fallback') === 'true' ? ' (values are not Hounsfield units, automatic window used)' : ''));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  };

  const loadInfo = async () => {
    setBusy(true);
    setError('');
    setImage('');
    try {
      const response = await authorized(`/debug/info?examId=${examId}`);
      const body = await response.json();
      if (!response.ok) throw new Error((body as { error?: string }).error ?? 'Request failed');
      setInfo(body as Info);
      setIndex(Math.floor((body as Info).slices[plane] / 2));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed');
    } finally {
      setBusy(false);
    }
  };

  const query = `examId=${examId}&plane=${plane}&preset=${preset}`;
  return (
    <section className="space-y-3 rounded-lg border border-[#DCE2EA] bg-white p-4">
      <h2 className="text-sm font-semibold">Study images (AI input check)</h2>
      <div className="flex flex-wrap items-center gap-2">
        <select className={field} aria-label="Examination" value={examId} onChange={(e) => { setExamId(e.target.value); setInfo(null); setImage(''); }}>
          {exams.map((x) => <option key={x.id} value={x.id}>{x.accession_number}</option>)}
        </select>
        <button type="button" className={button} disabled={!examId || busy} onClick={loadInfo}>{busy ? 'Working...' : 'Load study'}</button>
        <select className={field} aria-label="Plane" value={plane} onChange={(e) => { const p = e.target.value as Plane; setPlane(p); if (info) setIndex(Math.floor(info.slices[p] / 2)); }}>
          <option>axial</option><option>coronal</option><option>sagittal</option>
        </select>
        <select className={field} aria-label="Window" value={preset} onChange={(e) => setPreset(e.target.value)}>
          {['soft', 'liver', 'lung', 'bone', 'auto'].map((p) => <option key={p}>{p}</option>)}
        </select>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {info && (
        <>
          <p className="text-xs text-[#475569]">
            {info.rasDims.join(' x ')} voxels, {info.spacingMm.join(' x ')} mm, stored as {info.orientation}, {info.datatype},
            values {Math.round(info.valueRange.min)} to {Math.round(info.valueRange.max)}
            {info.looksLikeHounsfield ? ' (Hounsfield units)' : ' (NOT Hounsfield units)'}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input type="range" aria-label="Slice" className="w-64 accent-teal-600" min={0} max={info.slices[plane] - 1} value={index}
              onChange={(e) => setIndex(Number(e.target.value))} />
            <button type="button" className={button} disabled={busy} onClick={() => show(`/debug/slice?${query}&index=${index}`)}>Show slice {index + 1}</button>
            <button type="button" className={button} disabled={busy} onClick={() => show(`/debug/montage?${query}&count=9`)}>Show 9-slice grid</button>
          </div>
        </>
      )}
      {image && (
        <div className="space-y-1">
          <img src={image} alt="Study slice" className="max-h-[520px] rounded border border-[#DCE2EA] bg-black" />
          <p className="text-xs text-[#64748B]">{note}</p>
        </div>
      )}
    </section>
  );
}

export default StudyDebugPanel;