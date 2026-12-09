import { supabase } from '../lib/supabase';
import type { JSONContent } from '@tiptap/react';
import { templateToDoc, type TemplateSection } from '../lib/reportDoc';

export interface ReportTemplate {
  id: string;
  org_id: string | null; // null = built-in
  name: string;
  description: string;
  sections: TemplateSection[];
  doc: JSONContent | null; // set once the template is edited
}

/** The document a template opens with. */
export const templateDoc = (t: ReportTemplate): JSONContent => t.doc ?? templateToDoc(t.sections);

export async function fetchTemplates(): Promise<ReportTemplate[]> {
  const { data, error } = await supabase
    .from('templates')
    .select('id, org_id, name, description, sections, doc')
    .order('sort_order')
    .order('created_at');
  if (error) throw new Error(error.message);
  return data as ReportTemplate[];
}

export async function updateTemplate(
  id: string,
  changes: Pick<ReportTemplate, 'name' | 'description' | 'doc'>,
): Promise<void> {
  const { data, error } = await supabase.from('templates').update(changes).eq('id', id).select('id');
  if (error) throw new Error(error.message);
  if (!data.length) throw new Error('Template was not found or cannot be edited.');
}

export async function deleteTemplate(id: string): Promise<void> {
  const { data, error } = await supabase.from('templates').delete().eq('id', id).select('id');
  if (error) throw new Error(error.message);
  if (!data.length) throw new Error('Template was not found or cannot be deleted.');
}