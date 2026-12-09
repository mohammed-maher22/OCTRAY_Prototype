import type { JSONContent } from '@tiptap/react';
import type { ReportContent } from './reportDoc';
import {
  InlineRun,
  parseRichBlocks,
  stripAiPrefixPreservingFormatting,
} from '../utils/richText';

function runsToTiptapTextNodes(runs: InlineRun[]): JSONContent[] {
  return runs
    .filter((run) => run.text.length > 0)
    .map((run) => {
      const marks: Array<{ type: string }> = [];
      if (run.bold) marks.push({ type: 'bold' });
      if (run.italic) marks.push({ type: 'italic' });
      return marks.length > 0
        ? { type: 'text', text: run.text, marks }
        : { type: 'text', text: run.text };
    });
}

function fieldValueToTiptapNodes(rawValue: string): JSONContent[] {
  const cleaned = stripAiPrefixPreservingFormatting(rawValue || '');
  if (!cleaned.trim()) {
    return [{ type: 'paragraph' }];
  }

  const blocks = parseRichBlocks(cleaned);
  if (blocks.length === 0) {
    return [{ type: 'paragraph' }];
  }

  const nodes: JSONContent[] = [];
  for (const block of blocks) {
    if (block.type === 'paragraph') {
      const content = runsToTiptapTextNodes(block.runs);
      nodes.push(
        content.length > 0 ? { type: 'paragraph', content } : { type: 'paragraph' }
      );
    } else {
      const listType = block.type === 'ul' ? 'bulletList' : 'orderedList';
      nodes.push({
        type: listType,
        content: block.items.map((itemRuns) => {
          const content = runsToTiptapTextNodes(itemRuns);
          return {
            type: 'listItem',
            content: [
              content.length > 0
                ? { type: 'paragraph', content }
                : { type: 'paragraph' },
            ],
          };
        }),
      });
    }
  }

  return nodes.length > 0 ? nodes : [{ type: 'paragraph' }];
}

/**
 * Converts a legacy field-based report ({ technique, comparison, findings, impression })
 * into a Tiptap JSONContent document with matching headings.
 */
export function legacyFieldsToDoc(
  fields: Record<string, unknown>
): JSONContent {
  const sections: Array<{ key: string; heading: string }> = [
    { key: 'technique', heading: 'Technique' },
    { key: 'comparison', heading: 'Comparison' },
    { key: 'findings', heading: 'Findings' },
    { key: 'impression', heading: 'Impression' },
  ];

  const content: JSONContent[] = sections.flatMap(({ key, heading }) => {
    const rawVal = typeof fields[key] === 'string' ? (fields[key] as string) : '';
    return [
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: heading }],
      },
      ...fieldValueToTiptapNodes(rawVal),
    ];
  });

  return {
    type: 'doc',
    content,
  };
}

export function isTiptapReportContent(raw: unknown): raw is ReportContent {
  if (!raw || typeof raw !== 'object') return false;
  const rec = raw as Record<string, unknown>;
  if (rec.format !== 'tiptap-v1') return false;
  if (!rec.doc || typeof rec.doc !== 'object') return false;
  return true;
}

export function normalizeToReportContent(
  raw: unknown,
  fallbackTemplateId = ''
): ReportContent {
  if (isTiptapReportContent(raw)) {
    return {
      format: 'tiptap-v1',
      templateId:
        typeof raw.templateId === 'string' ? raw.templateId : fallbackTemplateId,
      doc: raw.doc,
    };
  }

  if (raw && typeof raw === 'object') {
    const rec = raw as Record<string, unknown>;
    const tplId =
      typeof rec.templateId === 'string' ? rec.templateId : fallbackTemplateId;
    return {
      format: 'tiptap-v1',
      templateId: tplId,
      doc: legacyFieldsToDoc(rec),
    };
  }

  return {
    format: 'tiptap-v1',
    templateId: fallbackTemplateId,
    doc: { type: 'doc', content: [{ type: 'paragraph' }] },
  };
}
