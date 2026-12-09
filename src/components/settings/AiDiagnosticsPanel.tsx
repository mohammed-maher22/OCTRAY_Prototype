import { useState } from 'react';
import { supabase } from '../../lib/supabase';

interface ModelCheck { model: string; found: boolean; free?: boolean; images?: boolean; tools?: boolean; json?: boolean; problems: string[] }
interface RoleCheck { role: string; primary: ModelCheck; fallbacks: ModelCheck[] }
interface Report { keyConfigured: boolean; roles: RoleCheck[] }
interface Ping { ok: boolean; model?: string; ms?: number; text?: string; error?: string; status?: number }

async function api<T>(path: string, body?: unknown): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const response = await fetch(`/api/agent${path}`, {
    cache: 'no-store',
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((json as { error?: string }).error ?? `Request failed (${response.status})`);
  return json as T;
}

const flag = (value?: boolean) => (value ? 'Yes' : 'No');
const button = 'rounded-lg border border-[#DCE2EA] bg-white px-3 py-1.5 text-xs font-semibold hover:bg-[#F4F6F9] disabled:opacity-40';

export function AiDiagnosticsPanel() {
  const [report, setReport] = useState<Report | null>(null);
  const [pings, setPings] = useState<Record<string, Ping | 'running'>>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const run = async () => {
    setLoading(true);
    setError('');
    try {
      setReport(await api<Report>('/diagnostics'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Check failed');
    } finally {
      setLoading(false);
    }
  };
  const ping = async (role: string) => {
    setPings((p) => ({ ...p, [role]: 'running' }));
    try {
      const result = await api<Ping>(`/diagnostics/ping?role=${role}`);
      setPings((p) => ({ ...p, [role]: result }));
    } catch (e) {
      const dropped = e instanceof TypeError;
      setPings((p) => ({
        ...p,
        [role]: { ok: false, error: dropped ? 'The server connection dropped. Check the server logs.' : e instanceof Error ? e.message : 'Failed' },
      }));
    }
  };

  return (
    <section className="space-y-3 rounded-lg border border-[#DCE2EA] bg-white p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">AI connection</h2>
        <button type="button" className={button} disabled={loading} onClick={run}>{loading ? 'Checking...' : 'Check models'}</button>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {report && (
        <>
          <p className={`text-sm ${report.keyConfigured ? 'text-teal-800' : 'text-red-700'}`}>
            {report.keyConfigured ? 'OpenRouter key found on the server.' : 'OpenRouter key is missing on the server.'}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead><tr className="text-[#64748B]">
                <th className="py-1 pr-3">Role</th><th className="pr-3">Model</th><th className="pr-3">Free</th>
                <th className="pr-3">Images</th><th className="pr-3">Tools</th><th className="pr-3">JSON</th><th>Live test</th>
              </tr></thead>
              <tbody>
                {report.roles.map((r) => {
                  const test = pings[r.role];
                  return (
                    <tr key={r.role} className="border-t border-[#DCE2EA] align-top">
                      <td className="py-2 pr-3 font-semibold capitalize">{r.role}</td>
                      <td className="pr-3">
                        <div>{r.primary.model}</div>
                        {r.primary.problems.length > 0 && <div className="text-red-700">{r.primary.problems.join(', ')}</div>}
                        {r.fallbacks.map((f) => (
                          <div key={f.model} className="text-[#64748B]">Fallback: {f.model}{f.problems.length > 0 && ` (${f.problems.join(', ')})`}</div>
                        ))}
                      </td>
                      <td className="pr-3">{flag(r.primary.free)}</td>
                      <td className="pr-3">{flag(r.primary.images)}</td>
                      <td className="pr-3">{flag(r.primary.tools)}</td>
                      <td className="pr-3">{flag(r.primary.json)}</td>
                      <td>
                        <button type="button" className={button} disabled={test === 'running' || !report.keyConfigured} onClick={() => ping(r.role)}>
                          {test === 'running' ? 'Testing...' : 'Test'}
                        </button>
                        {test && test !== 'running' && (
                          <div className={test.ok ? 'text-teal-800' : 'text-red-700'}>
                            {test.ok ? `OK (${test.ms} ms, ${test.model})` : `Failed${test.status ? ` ${test.status}` : ''}: ${test.error}`}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-[#64748B]">Each live test uses one of the free daily requests.</p>
        </>
      )}
    </section>
  );
}

export default AiDiagnosticsPanel;