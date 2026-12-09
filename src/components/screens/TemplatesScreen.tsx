import { useCallback, useEffect, useState } from 'react';
import type { JSONContent } from '@tiptap/react';
import { deleteTemplate, fetchTemplates, templateDoc, updateTemplate, type ReportTemplate } from '../../services/templates';
import { ReportEditor } from '../workspace/ReportEditor';
import { ConfirmDialog } from '../common/ConfirmDialog';

interface Edit { name: string; description: string; doc: JSONContent }
type Pending = { type: 'save' } | { type: 'delete' } | { type: 'switch'; id: string };

const input = 'w-full rounded-lg border border-[#DCE2EA] px-3 py-2 text-sm focus:border-[#0F766E] focus:outline-none';
const button = 'rounded-lg border border-[#DCE2EA] bg-white px-4 py-1.5 text-xs font-semibold hover:bg-[#F4F6F9] disabled:opacity-40';

export function TemplatesScreen({ onChanged }: { onChanged?: () => void }) {
  const [templates, setTemplates] = useState<ReportTemplate[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null); // null = no unsaved changes
  const [pending, setPending] = useState<Pending | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try {
      setTemplates(await fetchTemplates());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load templates.');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const selected = templates.find((t) => t.id === selectedId) ?? templates[0];
  const current: Edit | null = selected
    ? edit ?? { name: selected.name, description: selected.description, doc: templateDoc(selected) }
    : null;
  const change = (patch: Partial<Edit>) => {
    if (!current) return;
    setEdit((previous) => ({ ...(previous ?? current), ...patch }));
    setMessage('');
  };
  const open = (id: string) => {
    setSelectedId(id);
    setEdit(null);
    setError('');
    setMessage('');
    setResetKey((k) => k + 1);
  };

  const confirm = async () => {
    const action = pending;
    setPending(null);
    if (!action || !selected || !current) return;
    if (action.type === 'switch') return open(action.id);
    setBusy(true);
    setError('');
    try {
      if (action.type === 'save') {
        await updateTemplate(selected.id, {
          name: current.name.trim(), description: current.description.trim(), doc: current.doc,
        });
      } else {
        await deleteTemplate(selected.id);
        setSelectedId(null);
      }
      await load();
      setEdit(null);
      setResetKey((k) => k + 1);
      setMessage(action.type === 'save' ? 'Template saved.' : 'Template deleted.');
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  };

  const dialog = {
    save: { title: 'Save changes?', description: 'New reports will use the updated template. Existing reports do not change.', label: 'Save', tone: 'info' as const },
    delete: { title: 'Delete template?', description: `"${selected?.name}" will be permanently deleted.`, label: 'Delete', tone: 'danger' as const },
    switch: { title: 'Discard unsaved changes?', description: 'Your edits to this template have not been saved.', label: 'Discard', tone: 'warning' as const },
  }[pending?.type ?? 'save'];

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 p-6">
      <h1 className="text-2xl font-bold text-[#17212D]">Report Templates</h1>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="rounded-lg bg-teal-50 p-3 text-sm text-teal-800">{message}</p>}

      {loading ? <p className="text-sm">Loading templates...</p> : !selected || !current ? (
        <p className="text-sm text-[#64748B]">No templates yet.</p>
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          <aside className="overflow-hidden rounded-lg border border-[#DCE2EA] bg-white lg:col-span-4">
            <h2 className="border-b border-[#DCE2EA] bg-[#F8FAFC] px-4 py-3 text-xs font-semibold">Available templates</h2>
            <ul className="max-h-[640px] divide-y divide-[#DCE2EA] overflow-y-auto">
              {templates.map((t) => (
                <li key={t.id}>
                  <button type="button" disabled={busy}
                    className={`w-full px-4 py-3 text-left ${t.id === selected.id ? 'bg-[#F0FDFA]' : 'hover:bg-[#F8FAFC]'}`}
                    onClick={() => {
                      if (t.id === selected.id) return;
                      if (edit) setPending({ type: 'switch', id: t.id });
                      else open(t.id);
                    }}>
                    <span className="block text-sm font-semibold">{t.name}</span>
                    <span className="block text-xs text-[#64748B]">{t.description}</span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          <section className="overflow-hidden rounded-lg border border-[#DCE2EA] bg-white lg:col-span-8">
            <div className="space-y-2 border-b border-[#DCE2EA] bg-[#F8FAFC] p-4">
              <input className={`${input} font-semibold`} aria-label="Template name" value={current.name}
                onChange={(e) => change({ name: e.target.value })} />
              <input className={input} aria-label="Template description" value={current.description}
                onChange={(e) => change({ description: e.target.value })} />
            </div>
            <div className="h-[560px]">
              <ReportEditor key={`${selected.id}-${resetKey}`} initialDoc={current.doc} editable={!busy}
                onChange={(doc) => change({ doc })} />
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-[#DCE2EA] p-3">
              <button type="button" className={`${button} text-red-700`} disabled={busy || templates.length === 1}
                title={templates.length === 1 ? 'Keep at least one template' : undefined}
                onClick={() => setPending({ type: 'delete' })}>Delete</button>
              <button type="button" className={`${button} !bg-[#0F766E] text-white`}
                disabled={busy || !edit || !current.name.trim()}
                onClick={() => setPending({ type: 'save' })}>{busy ? 'Working...' : 'Save'}</button>
            </div>
          </section>
        </div>
      )}

      <ConfirmDialog
        open={pending !== null}
        title={dialog.title}
        description={dialog.description}
        tone={dialog.tone}
        onClose={() => setPending(null)}
        actions={[
          { label: 'Cancel', variant: 'secondary', onClick: () => setPending(null) },
          { label: dialog.label, variant: pending?.type === 'delete' ? 'danger' : 'primary', onClick: () => void confirm() },
        ]}
      />
    </div>
  );
}

export default TemplatesScreen;