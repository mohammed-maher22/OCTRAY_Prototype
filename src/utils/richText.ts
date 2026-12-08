export interface InlineRun {
  text: string;
  bold: boolean;
  italic: boolean;
}

export type RichBlock =
  | { type: 'paragraph'; runs: InlineRun[] }
  | { type: 'ul'; items: InlineRun[][] }
  | { type: 'ol'; items: InlineRun[][] };

const HTML_TAG_REGEX = /<\/?(?:p|div|br|strong|b|em|i|ul|ol|li)\b[^>]*>/i;

export function isRichHtml(value: string): boolean {
  return HTML_TAG_REGEX.test(value);
}

/**
 * Converts either plain text (with \n) or simple HTML into sanitized, normalized HTML
 * containing only <p>, <br>, <strong>, <em>, <ul>, <ol>, <li>.
 */
export function normalizeToRichHtml(value: string): string {
  if (!value) return '';
  if (!isRichHtml(value)) {
    const lines = value.split('\n');
    return lines
      .map((line) => (line.trim() === '' ? '<p><br></p>' : `<p>${escapeHtml(line)}</p>`))
      .join('');
  }

  const blocks = parseRichBlocks(value);
  return blocksToHtml(blocks);
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function richHtmlToPlainText(value: string): string {
  if (!value) return '';
  if (!isRichHtml(value)) return value;
  const blocks = parseRichBlocks(value);
  return blocks
    .map((block) => {
      if (block.type === 'paragraph') {
        return block.runs.map((r) => r.text).join('');
      }
      if (block.type === 'ul') {
        return block.items.map((runs) => `• ${runs.map((r) => r.text).join('')}`).join('\n');
      }
      return block.items
        .map((runs, idx) => `${idx + 1}. ${runs.map((r) => r.text).join('')}`)
        .join('\n');
    })
    .join('\n');
}

export function stripAiPrefixPreservingFormatting(value: string): string {
  if (!value) return '';
  if (!isRichHtml(value)) {
    return value.replace(/\[Simulated AI Draft[^\]]*\]\s*/gi, '').trim();
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${value}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return value;
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let node = walker.nextNode();
  while (node) {
    textNodes.push(node as Text);
    node = walker.nextNode();
  }
  for (const tn of textNodes) {
    if (tn.textContent) {
      tn.textContent = tn.textContent.replace(/\[Simulated AI Draft[^\]]*\]\s*/gi, '');
    }
  }
  // Remove leading empty paragraphs left over
  const blocks = parseRichBlocks(root.innerHTML).filter((b, idx) => {
    if (idx === 0 && b.type === 'paragraph') {
      return b.runs.map((r) => r.text).join('').trim().length > 0;
    }
    return true;
  });
  return blocksToHtml(blocks);
}

export function transformRichTextNodes(
  value: string,
  transformFn: (text: string) => string
): string {
  if (!value) return '';
  if (!isRichHtml(value)) {
    return transformFn(value);
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${value}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return transformFn(value);
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    if (node.textContent && node.textContent.trim()) {
      node.textContent = transformFn(node.textContent);
    }
    node = walker.nextNode();
  }
  return blocksToHtml(parseRichBlocks(root.innerHTML));
}

function extractInlineRuns(node: Node, bold = false, italic = false): InlineRun[] {
  const runs: InlineRun[] = [];
  node.childNodes.forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.textContent || '';
      if (text) {
        runs.push({ text, bold, italic });
      }
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const el = child as HTMLElement;
      const tag = el.tagName.toLowerCase();
      if (tag === 'br') {
        runs.push({ text: '\n', bold, italic });
      } else {
        const nextBold =
          bold ||
          tag === 'strong' ||
          tag === 'b' ||
          el.style.fontWeight === 'bold' ||
          Number(el.style.fontWeight) >= 600;
        const nextItalic = italic || tag === 'em' || tag === 'i' || el.style.fontStyle === 'italic';
        runs.push(...extractInlineRuns(el, nextBold, nextItalic));
      }
    }
  });
  return mergeAdjacentRuns(runs);
}

function mergeAdjacentRuns(runs: InlineRun[]): InlineRun[] {
  const merged: InlineRun[] = [];
  for (const run of runs) {
    const prev = merged[merged.length - 1];
    if (prev && prev.bold === run.bold && prev.italic === run.italic) {
      prev.text += run.text;
    } else {
      merged.push({ ...run });
    }
  }
  return merged;
}

export function parseRichBlocks(value: string): RichBlock[] {
  if (!value || !value.trim()) return [];
  if (!isRichHtml(value)) {
    return value.split('\n').map((line) => ({
      type: 'paragraph' as const,
      runs: line ? [{ text: line, bold: false, italic: false }] : [],
    }));
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${value}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return [];

  const blocks: RichBlock[] = [];
  let inlineBuffer: InlineRun[] = [];

  const flushInlineBuffer = () => {
    if (inlineBuffer.length > 0) {
      // Split inlineBuffer on explicit \n characters into separate paragraphs
      let currentRuns: InlineRun[] = [];
      for (const run of inlineBuffer) {
        const parts = run.text.split('\n');
        parts.forEach((part, i) => {
          if (i > 0) {
            blocks.push({ type: 'paragraph', runs: mergeAdjacentRuns(currentRuns) });
            currentRuns = [];
          }
          if (part) {
            currentRuns.push({ ...run, text: part });
          }
        });
      }
      blocks.push({ type: 'paragraph', runs: mergeAdjacentRuns(currentRuns) });
      inlineBuffer = [];
    }
  };

  root.childNodes.forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      const t = child.textContent || '';
      if (t) inlineBuffer.push({ text: t, bold: false, italic: false });
      return;
    }

    if (child.nodeType !== Node.ELEMENT_NODE) return;
    const el = child as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (tag === 'ul' || tag === 'ol') {
      flushInlineBuffer();
      const items: InlineRun[][] = [];
      el.querySelectorAll(':scope > li').forEach((li) => {
        items.push(extractInlineRuns(li));
      });
      if (items.length > 0) {
        blocks.push({ type: tag, items });
      }
    } else if (tag === 'p' || tag === 'div') {
      flushInlineBuffer();
      const runs = extractInlineRuns(el);
      // Split on internal newlines from <br>
      let currentRuns: InlineRun[] = [];
      for (const run of runs) {
        const parts = run.text.split('\n');
        parts.forEach((part, i) => {
          if (i > 0) {
            blocks.push({ type: 'paragraph', runs: mergeAdjacentRuns(currentRuns) });
            currentRuns = [];
          }
          if (part) {
            currentRuns.push({ ...run, text: part });
          }
        });
      }
      blocks.push({ type: 'paragraph', runs: mergeAdjacentRuns(currentRuns) });
    } else if (tag === 'br') {
      flushInlineBuffer();
      blocks.push({ type: 'paragraph', runs: [] });
    } else {
      inlineBuffer.push(...extractInlineRuns(el));
    }
  });

  flushInlineBuffer();
  return blocks;
}

function runsToHtml(runs: InlineRun[]): string {
  if (runs.length === 0) return '<br>';
  return runs
    .map((r) => {
      let content = escapeHtml(r.text);
      if (r.bold) content = `<strong>${content}</strong>`;
      if (r.italic) content = `<em>${content}</em>`;
      return content;
    })
    .join('');
}

export function blocksToHtml(blocks: RichBlock[]): string {
  return blocks
    .map((block) => {
      if (block.type === 'paragraph') {
        return `<p>${runsToHtml(block.runs)}</p>`;
      }
      if (block.type === 'ul') {
        return `<ul>${block.items.map((it) => `<li>${runsToHtml(it)}</li>`).join('')}</ul>`;
      }
      return `<ol>${block.items.map((it) => `<li>${runsToHtml(it)}</li>`).join('')}</ol>`;
    })
    .join('');
}
