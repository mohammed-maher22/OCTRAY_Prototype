import React from 'react';
import { InlineRun, parseRichBlocks } from '../../utils/richText';

interface RichTextDisplayProps {
  value: string;
}

function renderInlineRuns(runs: InlineRun[]): React.ReactNode {
  return runs.map((run, idx) => {
    let node: React.ReactNode = run.text;
    if (run.italic) {
      node = <em key={`em-${idx}`}>{node}</em>;
    }
    if (run.bold) {
      node = (
        <strong key={`b-${idx}`} className="font-semibold text-[#17212D]">
          {node}
        </strong>
      );
    }
    return <React.Fragment key={idx}>{node}</React.Fragment>;
  });
}

export const RichTextDisplay: React.FC<RichTextDisplayProps> = ({ value }) => {
  if (!value || !value.trim()) {
    return <span className="italic text-[#94A3B8]">Not entered.</span>;
  }

  const blocks = parseRichBlocks(value);

  return (
    <div className="space-y-1.5 text-[13.5px] leading-relaxed text-[#17212D]">
      {blocks.map((block, bIdx) => {
        if (block.type === 'paragraph') {
          if (block.runs.length === 0) {
            return <div key={bIdx} className="h-2" />;
          }
          return <p key={bIdx}>{renderInlineRuns(block.runs)}</p>;
        }
        if (block.type === 'ul') {
          return (
            <ul key={bIdx} className="list-disc pl-5 space-y-1">
              {block.items.map((itemRuns, iIdx) => (
                <li key={iIdx}>{renderInlineRuns(itemRuns)}</li>
              ))}
            </ul>
          );
        }
        return (
          <ol key={bIdx} className="list-decimal pl-5 space-y-1">
            {block.items.map((itemRuns, iIdx) => (
              <li key={iIdx}>{renderInlineRuns(itemRuns)}</li>
            ))}
          </ol>
        );
      })}
    </div>
  );
};
