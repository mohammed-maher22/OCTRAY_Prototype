import { jsPDF } from 'jspdf';
import type { JSONContent } from '@tiptap/react';
import { docToSections } from '../lib/reportDoc';
import { ExaminationRecord } from '../types/octray';

export interface StructuredReportData {
  patientName: string;
  patientId: string;
  dob: string;
  age: number;
  sex: ExaminationRecord['sex'];
  ageSex: string;
  accessionNumber: string;
  examinationType: string;
  modality: string;
  examDateFormatted: string;
  examDateCompact: string;
  radiologistName: string;
  sections: Array<{
    title: string;
    level: number;
    text: string;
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
  radiologistName: string,
  doc: JSONContent
): StructuredReportData {
  return {
    patientName: exam.patientName,
    patientId: exam.patientId,
    dob: exam.dob,
    age: exam.age,
    sex: exam.sex,
    ageSex: `${exam.age}Y / ${exam.sex}`,
    accessionNumber: exam.accessionNumber,
    examinationType: exam.examinationType,
    modality: exam.modality,
    examDateFormatted: formatClinicalDateTime(exam.examDateTime),
    examDateCompact: formatCompactYmd(exam.examDateTime),
    radiologistName,
    sections: docToSections(doc),
  };
}

function createReportPdfDocument(report: StructuredReportData): jsPDF {
  const pdf = new jsPDF({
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
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.5);
      pdf.setTextColor(23, 33, 45);
      pdf.text('OCTRAY', marginX, 12);
      pdf.setFont('helvetica', 'normal');
      pdf.setTextColor(100, 116, 139);
      pdf.text(
        `Patient: ${report.patientName} (${report.patientId})  ·  Acc: ${report.accessionNumber}`,
        pageWidth - marginX,
        12,
        { align: 'right' }
      );
      pdf.setDrawColor(220, 226, 234);
      pdf.setLineWidth(0.3);
      pdf.line(marginX, 14.5, pageWidth - marginX, 14.5);
    }
  };

  const ensureSpace = (requiredHeightMm: number) => {
    if (y + requiredHeightMm > pageHeight - bottomFooterReserve) {
      pdf.addPage();
      y = 21;
      drawPageChrome(true);
    }
  };

  // --- Clean OCTRAY Header ---
  pdf.setFillColor(23, 33, 45);
  pdf.rect(marginX, y, 7, 7, 'F');
  pdf.setDrawColor(15, 118, 110);
  pdf.setLineWidth(0.8);
  pdf.line(marginX + 1.5, y + 3.5, marginX + 5.5, y + 3.5);
  pdf.line(marginX + 3.5, y + 1.5, marginX + 3.5, y + 5.5);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.setTextColor(23, 33, 45);
  pdf.text('OCTRAY', marginX + 9.5, y + 5.2);

  y += 11;
  pdf.setDrawColor(23, 33, 45);
  pdf.setLineWidth(0.6);
  pdf.line(marginX, y, pageWidth - marginX, y);
  y += 6;

  // Patient & Study Demographics Box
  pdf.setFillColor(248, 250, 252);
  pdf.setDrawColor(220, 226, 234);
  pdf.setLineWidth(0.3);
  pdf.roundedRect(marginX, y, contentWidth, 27, 1.5, 1.5, 'FD');

  const colLeftX = marginX + 4;
  const colRightX = marginX + contentWidth / 2 + 4;
  const row1Y = y + 6;
  const row2Y = y + 12.5;
  const row3Y = y + 19;
  const row4Y = y + 24.5;

  const drawMetaPair = (x: number, rowY: number, label: string, val: string) => {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(100, 116, 139);
    pdf.text(label, x, rowY);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.setTextColor(23, 33, 45);
    pdf.text(val, x + 31, rowY);
  };

  drawMetaPair(colLeftX, row1Y, 'Patient Name:', report.patientName);
  drawMetaPair(colLeftX, row2Y, 'Patient ID:', report.patientId);
  drawMetaPair(
    colLeftX,
    row3Y,
    'DOB / Age / Sex:',
    `${report.dob}  (${report.ageSex})`
  );

  drawMetaPair(colRightX, row1Y, 'Examination:', report.examinationType);
  drawMetaPair(colRightX, row2Y, 'Accession No.:', report.accessionNumber);
  drawMetaPair(colRightX, row3Y, 'Exam Date/Time:', report.examDateFormatted);
  drawMetaPair(colRightX, row4Y, 'Radiologist:', report.radiologistName);

  y += 34;

  const lineHeightMm = 4.6;
  const bulletX = marginX + 1.5;
  const textIndentX = marginX + 5.5;
  const indentedWidth = contentWidth - 5.5;

  const ensureBodyLineSpace = () => {
    ensureSpace(lineHeightMm + 2);
    pdf.setFontSize(9.5);
    pdf.setTextColor(23, 33, 45);
  };

  const wrapWordsWithFirstLineWidth = (
    text: string,
    firstLineMaxWidth: number,
    nextLineMaxWidth: number
  ): string[] => {
    const words = text.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    const lines: string[] = [];
    let currentLine = '';
    let currentLimit = firstLineMaxWidth;

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (pdf.getTextWidth(candidate) <= currentLimit) {
        currentLine = candidate;
      } else {
        if (currentLine) {
          lines.push(currentLine);
          currentLine = word;
          currentLimit = nextLineMaxWidth;
        } else {
          const broken = pdf.splitTextToSize(word, currentLimit) as string[];
          for (let i = 0; i < broken.length - 1; i++) {
            lines.push(broken[i]);
            currentLimit = nextLineMaxWidth;
          }
          currentLine = broken[broken.length - 1] ?? '';
          currentLimit = nextLineMaxWidth;
        }
      }
    }

    if (currentLine) {
      lines.push(currentLine);
    }
    return lines;
  };

  for (let sIdx = 0; sIdx < report.sections.length; sIdx++) {
    const section = report.sections[sIdx];
    const isMajorHeading = section.level <= 2;

    if (sIdx > 0 && isMajorHeading) {
      y += lineHeightMm;
    }

    if (section.title) {
      ensureSpace(isMajorHeading ? 14 : 10);

      if (isMajorHeading) {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(9.5);
        pdf.setTextColor(15, 118, 110);
        pdf.text(section.title.toUpperCase(), marginX, y);
        y += 1.8;
        pdf.setDrawColor(220, 226, 234);
        pdf.setLineWidth(0.25);
        pdf.line(marginX, y, pageWidth - marginX, y);
        y += 4.8;
      } else {
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(9.5);
        pdf.setTextColor(23, 33, 45);
        pdf.text(section.title, marginX, y);
        y += 4.8;
      }
    }

    if (section.text) {
      pdf.setFontSize(9.5);
      pdf.setTextColor(23, 33, 45);

      const paragraphs = section.text.split('\n');
      for (const para of paragraphs) {
        if (!para.trim()) {
          y += lineHeightMm * 0.7;
          continue;
        }

        if (para.startsWith('• ')) {
          const afterBullet = para.slice(2);
          const labelMatch = afterBullet.match(
            /^([^\n:.;?!]{1,60}:)(?:\s+(.*)|$)$/
          );

          if (labelMatch) {
            const label = labelMatch[1];
            const rest = labelMatch[2] ?? '';

            pdf.setFont('helvetica', 'bold');
            pdf.setFontSize(9.5);
            const labelWidth = pdf.getTextWidth(rest ? `${label} ` : label);

            if (labelWidth <= indentedWidth) {
              const remainingFirstLine = indentedWidth - labelWidth;
              pdf.setFont('helvetica', 'normal');

              if (!rest) {
                ensureBodyLineSpace();
                pdf.setFont('helvetica', 'normal');
                pdf.text('•', bulletX, y);
                pdf.setFont('helvetica', 'bold');
                pdf.text(label, textIndentX, y);
                y += lineHeightMm;
              } else if (remainingFirstLine >= 16) {
                const restLines = wrapWordsWithFirstLineWidth(
                  rest,
                  remainingFirstLine,
                  indentedWidth
                );
                ensureBodyLineSpace();
                pdf.setFont('helvetica', 'normal');
                pdf.text('•', bulletX, y);
                pdf.setFont('helvetica', 'bold');
                pdf.text(label, textIndentX, y);
                if (restLines.length > 0) {
                  pdf.setFont('helvetica', 'normal');
                  pdf.text(restLines[0], textIndentX + labelWidth, y);
                }
                y += lineHeightMm;

                for (let i = 1; i < restLines.length; i++) {
                  ensureBodyLineSpace();
                  pdf.setFont('helvetica', 'normal');
                  pdf.text(restLines[i], textIndentX, y);
                  y += lineHeightMm;
                }
              } else {
                ensureBodyLineSpace();
                pdf.setFont('helvetica', 'normal');
                pdf.text('•', bulletX, y);
                pdf.setFont('helvetica', 'bold');
                pdf.text(label, textIndentX, y);
                y += lineHeightMm;

                pdf.setFont('helvetica', 'normal');
                const restLines = pdf.splitTextToSize(
                  rest,
                  indentedWidth
                ) as string[];
                for (const line of restLines) {
                  ensureBodyLineSpace();
                  pdf.setFont('helvetica', 'normal');
                  pdf.text(line, textIndentX, y);
                  y += lineHeightMm;
                }
              }
            } else {
              pdf.setFont('helvetica', 'bold');
              const labelLines = pdf.splitTextToSize(
                label,
                indentedWidth
              ) as string[];
              for (let i = 0; i < labelLines.length; i++) {
                ensureBodyLineSpace();
                if (i === 0) {
                  pdf.setFont('helvetica', 'normal');
                  pdf.text('•', bulletX, y);
                }
                pdf.setFont('helvetica', 'bold');
                pdf.text(labelLines[i], textIndentX, y);
                y += lineHeightMm;
              }
              if (rest) {
                pdf.setFont('helvetica', 'normal');
                const restLines = pdf.splitTextToSize(
                  rest,
                  indentedWidth
                ) as string[];
                for (const line of restLines) {
                  ensureBodyLineSpace();
                  pdf.setFont('helvetica', 'normal');
                  pdf.text(line, textIndentX, y);
                  y += lineHeightMm;
                }
              }
            }
          } else {
            pdf.setFont('helvetica', 'normal');
            pdf.setFontSize(9.5);
            const wrappedLines = pdf.splitTextToSize(
              afterBullet,
              indentedWidth
            ) as string[];
            for (let i = 0; i < wrappedLines.length; i++) {
              ensureBodyLineSpace();
              pdf.setFont('helvetica', 'normal');
              if (i === 0) {
                pdf.text('•', bulletX, y);
              }
              pdf.text(wrappedLines[i], textIndentX, y);
              y += lineHeightMm;
            }
          }
          continue;
        }

        const numMatch = para.match(/^(\d+\.)\s+(.*)$/);
        if (numMatch) {
          const marker = numMatch[1];
          const rest = numMatch[2];
          pdf.setFont('helvetica', 'normal');
          pdf.setFontSize(9.5);
          const markerWidth = Math.max(
            5.5,
            pdf.getTextWidth(`${marker} `) + 0.5
          );
          const numTextX = bulletX + markerWidth;
          const numMaxWidth = pageWidth - marginX - numTextX;
          const wrappedLines = pdf.splitTextToSize(rest, numMaxWidth) as string[];
          for (let i = 0; i < wrappedLines.length; i++) {
            ensureBodyLineSpace();
            pdf.setFont('helvetica', 'normal');
            if (i === 0) {
              pdf.text(marker, bulletX, y);
            }
            pdf.text(wrappedLines[i], numTextX, y);
            y += lineHeightMm;
          }
          continue;
        }

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(9.5);
        const wrappedLines = pdf.splitTextToSize(para, contentWidth) as string[];
        for (const line of wrappedLines) {
          ensureBodyLineSpace();
          pdf.setFont('helvetica', 'normal');
          pdf.text(line, marginX, y);
          y += lineHeightMm;
        }
      }
      y += 1.5;
    } else if (isMajorHeading) {
      y += 1.5;
    }
  }

  // --- Clean Page Footer ---
  const totalPages = pdf.getNumberOfPages();
  for (let page = 1; page <= totalPages; page++) {
    pdf.setPage(page);
    const footerY = pageHeight - 10;
    pdf.setDrawColor(220, 226, 234);
    pdf.setLineWidth(0.25);
    pdf.line(marginX, footerY - 4, pageWidth - marginX, footerY - 4);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(100, 116, 139);
    pdf.text(`Page ${page} of ${totalPages}`, pageWidth - marginX, footerY, {
      align: 'right',
    });
  }

  return pdf;
}

export function getPdfFilename(exam: ExaminationRecord): string {
  const cleanPatientId = exam.patientId.replace(/[^a-zA-Z0-9_-]/g, '');
  const dateStr = formatCompactYmd(exam.examDateTime);
  return `OCTRAY_Report_${cleanPatientId}_${dateStr}.pdf`;
}

export function downloadReportPdf(
  exam: ExaminationRecord,
  radiologistName: string,
  doc: JSONContent
): string {
  const structured = buildStructuredReportData(exam, radiologistName, doc);
  const pdf = createReportPdfDocument(structured);
  const filename = getPdfFilename(exam);
  pdf.save(filename);
  return filename;
}
