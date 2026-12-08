import { jsPDF } from 'jspdf';
import {
  ExaminationRecord,
  OctraySettings,
  ReportFields,
  ReportSectionKey,
  ReportTemplate,
} from '../types/octray';
import { InlineRun, parseRichBlocks } from '../utils/richText';

export interface StructuredReportData {
  patientName: string;
  patientId: string;
  dob: string;
  ageSex: string;
  accessionNumber: string;
  examinationType: string;
  modality: string;
  examDateFormatted: string;
  examDateCompact: string;
  referringPhysician: string;
  assignedRadiologist: string;
  sections: Array<{
    key: ReportSectionKey;
    label: string;
    content: string;
  }>;
}

export function formatClinicalDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatCompactYmd(iso?: string): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '20261121';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}${mm}${dd}`;
}

export function getReportingDurationSeconds(
  startedAt?: string,
  completedAt?: string,
  nowMs?: number
): number | null {
  if (!startedAt) return null;
  const startMs = new Date(startedAt).getTime();
  if (Number.isNaN(startMs)) return null;
  const endMs = completedAt ? new Date(completedAt).getTime() : nowMs ?? Date.now();
  if (Number.isNaN(endMs)) return null;
  return Math.max(0, Math.floor((endMs - startMs) / 1000));
}

export function formatReportingDuration(
  startedAt?: string,
  completedAt?: string,
  nowMs?: number
): string {
  const secs = getReportingDurationSeconds(startedAt, completedAt, nowMs);
  if (secs === null) return '—';
  const hrs = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const remSecs = secs % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${String(mins).padStart(2, '0')}m ${String(remSecs).padStart(2, '0')}s`;
}

export function buildStructuredReportData(
  exam: ExaminationRecord,
  _settings: OctraySettings,
  _template?: ReportTemplate,
  fieldsOverride?: ReportFields
): StructuredReportData {
  const fields = fieldsOverride ?? exam.currentFields;

  // Fixed clinical report order independent of Templates section reordering
  const fixedOrder: Array<{ key: ReportSectionKey; label: string }> = [
    { key: 'findings', label: 'Findings' },
    { key: 'impression', label: 'Impression' },
    { key: 'comparison', label: 'Comparison' },
    { key: 'technique', label: 'Technique' },
    { key: 'clinicalIndication', label: 'Clinical Indication' },
  ];

  const sections = fixedOrder.map((s) => {
    const rawVal =
      s.key === 'technique'
        ? fields.technique || exam.currentFields.technique
        : s.key === 'clinicalIndication'
        ? fields.clinicalIndication || exam.clinicalIndication
        : fields[s.key] || '';
    return {
      key: s.key,
      label: s.label,
      content: rawVal.trim(),
    };
  });

  return {
    patientName: exam.patientName,
    patientId: exam.patientId,
    dob: exam.dob,
    ageSex: `${exam.age}Y / ${exam.sex}`,
    accessionNumber: exam.accessionNumber,
    examinationType: exam.examinationType,
    modality: exam.modality,
    examDateFormatted: formatClinicalDateTime(exam.examDateTime),
    examDateCompact: formatCompactYmd(exam.examDateTime),
    referringPhysician: exam.referringPhysician,
    assignedRadiologist: exam.assignedRadiologist,
    sections,
  };
}

interface StyledSegment {
  text: string;
  bold: boolean;
  italic: boolean;
}

function wrapStyledRuns(
  doc: jsPDF,
  runs: InlineRun[],
  maxWidth: number
): StyledSegment[][] {
  // Tokenize runs into words + spaces preserving bold/italic flags
  const tokens: StyledSegment[] = [];
  for (const run of runs) {
    const parts = run.text.split(/(\s+)/);
    for (const part of parts) {
      if (part) {
        tokens.push({ text: part, bold: run.bold, italic: run.italic });
      }
    }
  }

  const lines: StyledSegment[][] = [];
  let currentLine: StyledSegment[] = [];
  let currentWidth = 0;

  const setFontFor = (seg: StyledSegment) => {
    const style =
      seg.bold && seg.italic
        ? 'bolditalic'
        : seg.bold
        ? 'bold'
        : seg.italic
        ? 'italic'
        : 'normal';
    doc.setFont('helvetica', style);
  };

  for (const token of tokens) {
    setFontFor(token);
    const w = doc.getTextWidth(token.text);

    // Trim leading whitespace on a fresh line
    if (currentLine.length === 0 && /^\s+$/.test(token.text)) {
      continue;
    }

    if (currentWidth + w > maxWidth && currentLine.length > 0) {
      lines.push(currentLine);
      currentLine = [];
      currentWidth = 0;
      if (/^\s+$/.test(token.text)) {
        continue;
      }
    }

    currentLine.push(token);
    currentWidth += w;
  }

  if (currentLine.length > 0) {
    lines.push(currentLine);
  }
  return lines;
}

function createReportPdfDocument(report: StructuredReportData): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const marginX = 18;
  const contentWidth = pageWidth - marginX * 2;
  const topHeaderMargin = 16;
  const bottomFooterReserve = 20;

  let y = topHeaderMargin;

  const drawPageChrome = (isContinuation: boolean) => {
    if (isContinuation) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(23, 33, 45);
      doc.text('OCTRAY', marginX, 12);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(100, 116, 139);
      doc.text(
        `Patient: ${report.patientName} (${report.patientId})  ·  Acc: ${report.accessionNumber}`,
        pageWidth - marginX,
        12,
        { align: 'right' }
      );
      doc.setDrawColor(220, 226, 234);
      doc.setLineWidth(0.3);
      doc.line(marginX, 14.5, pageWidth - marginX, 14.5);
    }
  };

  const ensureSpace = (requiredHeightMm: number) => {
    if (y + requiredHeightMm > pageHeight - bottomFooterReserve) {
      doc.addPage();
      y = 21;
      drawPageChrome(true);
    }
  };

  // --- Clean OCTRAY Header ---
  doc.setFillColor(23, 33, 45);
  doc.rect(marginX, y, 7, 7, 'F');
  doc.setDrawColor(15, 118, 110);
  doc.setLineWidth(0.8);
  doc.line(marginX + 1.5, y + 3.5, marginX + 5.5, y + 3.5);
  doc.line(marginX + 3.5, y + 1.5, marginX + 3.5, y + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(23, 33, 45);
  doc.text('OCTRAY', marginX + 9.5, y + 5.2);

  y += 11;
  doc.setDrawColor(23, 33, 45);
  doc.setLineWidth(0.6);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 6;

  // Patient & Study Demographics Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(220, 226, 234);
  doc.setLineWidth(0.3);
  doc.roundedRect(marginX, y, contentWidth, 27, 1.5, 1.5, 'FD');

  const colLeftX = marginX + 4;
  const colRightX = marginX + contentWidth / 2 + 4;
  const row1Y = y + 6;
  const row2Y = y + 12.5;
  const row3Y = y + 19;
  const row4Y = y + 24.5;

  const drawMetaPair = (x: number, rowY: number, label: string, val: string) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(label, x, rowY);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(23, 33, 45);
    doc.text(val, x + 31, rowY);
  };

  drawMetaPair(colLeftX, row1Y, 'Patient Name:', report.patientName);
  drawMetaPair(colLeftX, row2Y, 'Patient ID:', report.patientId);
  drawMetaPair(colLeftX, row3Y, 'DOB / Age / Sex:', `${report.dob}  (${report.ageSex})`);
  drawMetaPair(colLeftX, row4Y, 'Referring MD:', report.referringPhysician);

  drawMetaPair(colRightX, row1Y, 'Examination:', report.examinationType);
  drawMetaPair(colRightX, row2Y, 'Accession No.:', report.accessionNumber);
  drawMetaPair(colRightX, row3Y, 'Exam Date/Time:', report.examDateFormatted);
  drawMetaPair(colRightX, row4Y, 'Radiologist:', report.assignedRadiologist);

  y += 34;

  const renderStyledLine = (segments: StyledSegment[], startX: number, lineY: number) => {
    let cursorX = startX;
    for (const seg of segments) {
      const style =
        seg.bold && seg.italic
          ? 'bolditalic'
          : seg.bold
          ? 'bold'
          : seg.italic
          ? 'italic'
          : 'normal';
      doc.setFont('helvetica', style);
      doc.setFontSize(9.5);
      doc.setTextColor(23, 33, 45);
      doc.text(seg.text, cursorX, lineY);
      cursorX += doc.getTextWidth(seg.text);
    }
  };

  // --- Structured Sections (Preserving Bold, Italic, Bulleted Lists, Numbered Lists) ---
  for (const section of report.sections) {
    const blocks = section.content
      ? parseRichBlocks(section.content)
      : [{ type: 'paragraph' as const, runs: [{ text: 'Not specified.', bold: false, italic: false }] }];

    const lineHeightMm = 4.6;
    const headingHeightMm = 6;
    ensureSpace(headingHeightMm + lineHeightMm * 2 + 4);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 118, 110);
    doc.text(section.label.toUpperCase(), marginX, y);
    y += 1.8;
    doc.setDrawColor(220, 226, 234);
    doc.setLineWidth(0.25);
    doc.line(marginX, y, pageWidth - marginX, y);
    y += 4.8;

    doc.setFontSize(9.5);

    for (const block of blocks) {
      if (block.type === 'paragraph') {
        if (block.runs.length === 0) {
          y += 2.2;
          continue;
        }
        const wrapped = wrapStyledRuns(doc, block.runs, contentWidth);
        for (const lineSegs of wrapped) {
          ensureSpace(lineHeightMm + 2);
          renderStyledLine(lineSegs, marginX, y);
          y += lineHeightMm;
        }
      } else {
        const listIndent = 6;
        const listWidth = contentWidth - listIndent;
        block.items.forEach((itemRuns, itemIdx) => {
          const marker = block.type === 'ul' ? '•' : `${itemIdx + 1}.`;
          const wrapped = wrapStyledRuns(doc, itemRuns, listWidth);
          if (wrapped.length === 0) {
            ensureSpace(lineHeightMm + 2);
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(23, 33, 45);
            doc.text(marker, marginX + 1.5, y);
            y += lineHeightMm;
          } else {
            wrapped.forEach((lineSegs, lineIdx) => {
              ensureSpace(lineHeightMm + 2);
              if (lineIdx === 0) {
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(9.5);
                doc.setTextColor(23, 33, 45);
                doc.text(marker, marginX + 1.5, y);
              }
              renderStyledLine(lineSegs, marginX + listIndent, y);
              y += lineHeightMm;
            });
          }
        });
        y += 1.2;
      }
    }

    y += 4.5;
  }

  // --- Clean Page Footer ---
  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page++) {
    doc.setPage(page);
    const footerY = pageHeight - 10;
    doc.setDrawColor(220, 226, 234);
    doc.setLineWidth(0.25);
    doc.line(marginX, footerY - 4, pageWidth - marginX, footerY - 4);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`Page ${page} of ${totalPages}`, pageWidth - marginX, footerY, {
      align: 'right',
    });
  }

  return doc;
}

export function getPdfFilename(exam: ExaminationRecord): string {
  const cleanPatientId = exam.patientId.replace(/[^a-zA-Z0-9_-]/g, '');
  const dateStr = formatCompactYmd(exam.examDateTime);
  return `OCTRAY_Report_${cleanPatientId}_${dateStr}.pdf`;
}

export function downloadReportPdf(
  exam: ExaminationRecord,
  settings: OctraySettings,
  template?: ReportTemplate,
  fieldsOverride?: ReportFields
): string {
  const structured = buildStructuredReportData(exam, settings, template, fieldsOverride);
  const doc = createReportPdfDocument(structured);
  const filename = getPdfFilename(exam);
  doc.save(filename);
  return filename;
}
