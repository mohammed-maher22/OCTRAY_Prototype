import type { JSONContent } from '@tiptap/react';

export interface TemplateSection { key: string; title: string; text: string; level: 2 | 3 }
export interface ReportContent { format: 'tiptap-v1'; templateId: string; doc: JSONContent }

const text = (value: string, bold = false): JSONContent =>
  bold ? { type: 'text', text: value, marks: [{ type: 'bold' }] } : { type: 'text', text: value };

const paragraph = (value: string): JSONContent =>
  value ? { type: 'paragraph', content: [text(value)] } : { type: 'paragraph' };

const heading = (title: string): JSONContent =>
  ({ type: 'heading', attrs: { level: 2 }, content: [text(title)] });

const bulletList = (items: JSONContent[][]): JSONContent => ({
  type: 'bulletList',
  content: items.map((content) => ({ type: 'listItem', content: [{ type: 'paragraph', content }] })),
});

/**
 * Level 2 sections become headings. Consecutive level 3 sections (organs) become
 * one bullet list of "LABEL: text". The impression lines are bullets too.
 */
export function templateToDoc(sections: TemplateSection[]): JSONContent {
  const content: JSONContent[] = [];
  let organs: JSONContent[][] = [];
  const flush = () => {
    if (organs.length) content.push(bulletList(organs));
    organs = [];
  };
  for (const s of sections) {
    const lines = s.text.split('\n').map((l) => l.trim()).filter(Boolean);
    if (s.level === 3) {
      const body = lines.join(' ');
      organs.push([text(`${s.title}:`, true), ...(body ? [text(` ${body}`)] : [])]);
      continue;
    }
    flush();
    content.push(heading(s.title));
    if (s.key === 'impression' && lines.length) content.push(bulletList(lines.map((l) => [text(l)])));
    else content.push(...lines.map(paragraph));
  }
  flush();
  return { type: 'doc', content };
}

const textOf = (node: JSONContent): string => {
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  const children = node.content ?? [];
  if (node.type === 'bulletList') return children.map((c) => `• ${textOf(c)}`).join('\n');
  if (node.type === 'orderedList') return children.map((c, i) => `${i + 1}. ${textOf(c)}`).join('\n');
  return children.map(textOf).join(node.type === 'listItem' ? '\n' : '');
};

/** Flat list of headings and their text, for preview and PDF. */
export function docToSections(doc: JSONContent): { title: string; level: number; text: string }[] {
  const out: { title: string; level: number; text: string }[] = [];
  for (const node of doc.content ?? []) {
    if (node.type === 'heading') {
      out.push({ title: textOf(node), level: Number(node.attrs?.level ?? 2), text: '' });
      continue;
    }
    const value = textOf(node);
    if (!value) continue;
    if (!out.length) out.push({ title: '', level: 2, text: '' });
    const last = out[out.length - 1];
    last.text = last.text ? `${last.text}\n${value}` : value;
  }
  return out;
}

/** Template options such as [with / without contrast] that were not resolved. */
export function unresolvedPlaceholders(doc: JSONContent): string[] {
  return docToSections(doc).flatMap((s) => s.text.match(/\[[^\]]*\]/g) ?? []);
}