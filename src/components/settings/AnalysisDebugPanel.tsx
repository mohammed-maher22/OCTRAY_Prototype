import { useEffect, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';

interface Organ {
  organ: string; coverage: 'covered' | 'weak' | 'out_of_scope'; visibility: string; status: string;
  confidence: string; description: string; slices: number[]; reason?: string;
}
interface Result { requestsUsed: number; roi: { low: number; high: number }; organs: Organ[]; flags: { severity: string; message: string }[]; warnings: string[] }
type AgentEvent = { type: string; [key: string]: unknown };

const field = 'rounded-lg border border-[#DCE2EA] bg-white px-2 py-1.5 text-xs';
const button = 'rounded-lg border border-[#DCE2EA] bg-white px-3 py-1.5 text-xs font-semibold hover:bg-[#F4F6F9] disabled:opacity-40';
const badge: Record<Organ['coverage'], string> = {
  covered: 'bg-teal-50 text-teal-800', weak: 'bg-amber-50 text-amber-800', out_of_scope: 'bg-slate-100 text-slate-600',
};

function describe(e: AgentEvent): string | null {
  const text = (k: string) => String(e[k] ?? '');
  switch (e.type) {
    case 'step.started': return `> ${text('label')}`;
    case 'step.finished': return `  done: ${text('label')}`;
    case 'llm.request': return `  request ${text('used')}/${text('max')} (${text('purpose')}, ${text('model')}, ${text('ms')} ms, ${text('finishReason') || 'no finish reason'}, ${text('completionTokens') || '?'} tokens${e.reasoningTokens ? `, ${text('reasoningTokens')} thinking` : ''})${e.note ? `\n    ${text('note')}` : ''}`;
    case 'tool.call': return `  ${text('tool')}: ${text('summary')}`;
    case 'observation': return `  ${text('organ')}: ${text('status')}, ${text('visibility')}, ${text('confidence')} confidence${(e.slices as number[]).length ? `, slices ${(e.slices as number[]).join(', ')}` : ''}`;
    case 'flag': return `  FLAG (${text('severity')}): ${text('message')}`;
    case 'coverage': return `  covered ${(e.covered as string[]).length}, needs attention ${(e.weak as string[]).join(', ') || 'none'}, outside scan ${(e.outOfScope as string[]).join(', ') || 'none'}`;
    case 'warning': return `  warning: ${text('message')}`;
    case 'error': return `ERROR: ${text('message')}`;
    default: return null;
  }
}

export function AnalysisDebugPanel() {
  const [exams, setExams] = useState<{ id: string; accession_number: string }[]>([]);
  const [examId, setExamId] = useState('');
  const [contrast, setContrast] = useState('with');
  const [lines, setLines] = useState<string[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [running, setRunning] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    void supabase.from('examinations').select('id, accession_number').eq('upload_status', 'ready')
      .order('created_at', { ascending: false }).limit(50)
      .then(({ data }) => { setExams(data ?? []); if (data?.[0]) setExamId(data[0].id); });
    return () => abort.current?.abort();
  }, []);

  const run = async () => {
    setRunning(true);
    setLines([]);
    setResult(null);
    const controller = new AbortController();
    abort.current = controller;
    try {
      const { data } = await supabase.auth.getSession();
      const response = await fetch(`/api/agent/debug/analyze?examId=${examId}&contrast=${contrast}`, {
        cache: 'no-store', signal: controller.signal, headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` },
      });
      if (!response.ok || !response.body) throw new Error(((await response.json().catch(() => ({}))) as { error?: string }).error ?? `Request failed (${response.status})`);
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() ?? '';
        for (const chunk of chunks) {
          if (!chunk.startsWith('data: ')) continue;
          const event = JSON.parse(chunk.slice(6)) as AgentEvent;
          if (event.type === 'done') setResult(event.result as Result);
          const line = describe(event);
          if (line) setLines((previous) => [...previous, line]);
        }
      }
    } catch (e) {
      if (!controller.signal.aborted) setLines((previous) => [...previous, `ERROR: ${e instanceof Error ? e.message : 'Connection lost'}`]);
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="space-y-3 rounded-lg border border-[#DCE2EA] bg-white p-4">
      <h2 className="text-sm font-semibold">AI analysis (test)</h2>
      <div className="flex flex-wrap items-center gap-2">
        <select className={field} aria-label="Examination" value={examId} onChange={(e) => setExamId(e.target.value)} disabled={running}>
          {exams.map((x) => <option key={x.id} value={x.id}>{x.accession_number}</option>)}
        </select>
        <select className={field} aria-label="IV contrast" value={contrast} onChange={(e) => setContrast(e.target.value)} disabled={running}>
          <option value="with">With IV contrast</option>
          <option value="without">Without IV contrast</option>
          <option value="unknown">Not sure</option>
        </select>
        {running
          ? <button type="button" className={button} onClick={() => abort.current?.abort()}>Cancel</button>
          : <button type="button" className={button} disabled={!examId} onClick={run}>Run analysis</button>}
        <span className="text-xs text-[#64748B]">Uses about 7 to 12 of the 50 free daily requests.</span>
      </div>
      {lines.length > 0 && (
        <pre className="max-h-72 overflow-auto rounded border border-[#DCE2EA] bg-[#F8FAFC] p-3 text-xs leading-5" aria-live="polite">{lines.join('\n')}</pre>
      )}
      {result && (
        <div className="space-y-2">
          <p className="text-xs text-[#475569]">{result.requestsUsed} requests used. Region of interest: slices {result.roi.low} to {result.roi.high}.</p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead><tr className="text-[#64748B]"><th className="py-1 pr-3">Organ</th><th className="pr-3">Coverage</th><th className="pr-3">Status</th><th className="pr-3">Confidence</th><th>Description</th></tr></thead>
              <tbody>
                {result.organs.map((o) => (
                  <tr key={o.organ} className="border-t border-[#DCE2EA] align-top">
                    <td className="py-2 pr-3 font-semibold">{o.organ}</td>
                    <td className="pr-3"><span className={`rounded px-1.5 py-0.5 ${badge[o.coverage]}`}>{o.coverage.replace('_', ' ')}</span></td>
                    <td className="pr-3">{o.coverage === 'out_of_scope' ? '-' : o.status}</td>
                    <td className="pr-3">{o.coverage === 'out_of_scope' ? '-' : o.confidence}</td>
                    <td>{o.description || o.reason || ''}{o.slices.length > 0 && <span className="text-[#64748B]"> (slices {o.slices.join(', ')})</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

export default AnalysisDebugPanel;