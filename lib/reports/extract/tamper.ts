/**
 * Signals that a report file may have been edited (PRD §5.2 step 5).
 * Genuine bureau downloads are usually browser "print to PDF" files, so a
 * browser producer is normal. What matters is evidence of editing after
 * creation: PDF editor producers, a modification date later than the creation
 * date, incremental saves, a score typed in a different font, and numbers that
 * cannot be right.
 */
import type { ExtractedText } from "./text";
import type { ExtractedReport, Flag } from "./types";

const EDITOR_PRODUCERS =
  /ilovepdf|smallpdf|sejda|pdfescape|pdf-xchange|foxit phantom|nitro|pdfelement|pdffiller|acrobat pro|adobe acrobat \d|soda pdf|pdf candy|pdf24|libreoffice|microsoft.*word|google docs|canva/i;

function pdfDate(value: string | undefined): number | null {
  const m = value?.match(/^D:(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
  return Number.isNaN(t) ? null : t;
}

function countOccurrences(data: Uint8Array, needle: string): number {
  const bytes = Buffer.from(needle, "latin1");
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  let count = 0;
  let i = buf.indexOf(bytes);
  while (i !== -1) {
    count++;
    i = buf.indexOf(bytes, i + bytes.length);
  }
  return count;
}

export function tamperFlags(data: Uint8Array, text: ExtractedText, report: ExtractedReport, statedTotals: Record<string, number>): Flag[] {
  const flags: Flag[] = [];
  const producer = `${text.metadata.producer ?? ""} ${text.metadata.creator ?? ""}`;
  if (EDITOR_PRODUCERS.test(producer)) {
    flags.push({ code: "edited_with_pdf_editor", severity: "warning", message: "The file was saved by a PDF editing tool, not downloaded from a bureau." });
  }
  const created = pdfDate(text.metadata.creationDate);
  const modified = pdfDate(text.metadata.modDate);
  if (created !== null && modified !== null && modified - created > 120_000) {
    flags.push({ code: "modified_after_creation", severity: "warning", message: "The file was changed after it was first created." });
  }
  // Each incremental save appends a new "%%EOF". Bureau downloads have one.
  if (countOccurrences(data, "%%EOF") > 1) {
    flags.push({ code: "incremental_update", severity: "warning", message: "The file contains later edits on top of the original." });
  }
  if (report.credit_score != null && (report.credit_score < 300 || report.credit_score > 900)) {
    flags.push({ code: "score_out_of_range", severity: "critical", message: "The credit score is outside the 300–900 range." });
  }
  // The score printed in a font used almost nowhere else: a number typed over the original.
  if (report.credit_score != null && text.spans.length >= 20) {
    const fonts = new Map<string, number>();
    for (const [, font] of text.spans) fonts.set(font, (fonts.get(font) ?? 0) + 1);
    const scoreFonts = new Set(text.spans.filter(([content]) => content.trim() === String(report.credit_score)).map(([, f]) => f));
    if (scoreFonts.size && [...scoreFonts].every((f) => (fonts.get(f) ?? 0) <= 2)) {
      flags.push({ code: "font_inconsistency", severity: "warning", message: "The credit score is printed in a different font from the rest of the report." });
    }
  }
  const stated = statedTotals.total_balance;
  if (stated !== undefined && report.accounts.length) {
    const parsed = report.accounts.filter((a) => a.status === "open").reduce((s, a) => s + (a.balance ?? 0), 0);
    if (Math.abs(parsed - stated) > Math.max(1000, 0.01 * stated)) {
      flags.push({ code: "totals_mismatch", severity: "warning", message: "The total balance on the report does not add up to its accounts." });
    }
  }
  return flags;
}
