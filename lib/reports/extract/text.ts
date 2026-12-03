/**
 * Turn a report PDF into lines of text, keeping its visual layout.
 *
 * Bureau PDFs print labels and values side by side ("Current Balance    ₹0").
 * pdf.js returns text runs with coordinates; we rebuild each visual line and
 * mark wide horizontal gaps with two spaces so parsers can split label from
 * value. Rotated text (diagonal watermarks) is dropped.
 *
 * Scanned PDFs and photos have no text layer. OCR is too heavy for a small
 * server, so those are reported as unreadable with a clear message.
 */
export class PasswordRequired extends Error {}
export class Unreadable extends Error {}

export type ExtractedText = {
  lines: string[];
  pageCount: number;
  metadata: { producer?: string; creator?: string; creationDate?: string; modDate?: string };
  /** [text, font name] for each run, used by the tamper checks. */
  spans: [string, string][];
};

const GAP_POINTS = 12; // a horizontal gap wider than this separates columns
const LINE_TOLERANCE = 3; // runs within this many points vertically share a line

type Run = { x0: number; x1: number; y: number; text: string };

export async function extractText(data: Uint8Array, password?: string | null): Promise<ExtractedText> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: new Uint8Array(data), password: password ?? undefined, isEvalSupported: false, verbosity: 0 }).promise;
  } catch (err) {
    if (err instanceof Error && err.name === "PasswordException") throw new PasswordRequired();
    console.error("pdf open failed:", err instanceof Error ? `${err.name}: ${err.message}` : err);
    throw new Unreadable("not a valid PDF");
  }
  try {
    const info = ((await doc.getMetadata().catch(() => null))?.info ?? {}) as Record<string, string>;
    const lines: string[] = [];
    const spans: [string, string][] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      await page.getOperatorList(); // loads fonts so their real names are known
      const content = await page.getTextContent();
      const rows: { y: number; runs: Run[] }[] = [];
      for (const item of content.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const [a, b, , , e, f] = item.transform as number[];
        let font = "";
        try {
          font = (page.commonObjs.get(item.fontName) as { name?: string })?.name ?? "";
        } catch {
          font = item.fontName;
        }
        spans.push([item.str.trim(), font]);
        if (Math.abs(b!) > 0.05 * Math.abs(a!) || a! <= 0) continue; // rotated text
        const run = { x0: e!, x1: e! + item.width, y: f!, text: item.str.trim() };
        const row = rows.find((r) => Math.abs(r.y - f!) <= LINE_TOLERANCE);
        if (row) row.runs.push(run);
        else rows.push({ y: f!, runs: [run] });
      }
      // PDF coordinates grow upwards: top of the page first.
      rows.sort((p, q) => q.y - p.y);
      for (const row of rows) {
        const parts = row.runs.sort((p, q) => p.x0 - q.x0);
        let out = parts[0]!.text;
        for (let i = 1; i < parts.length; i++) {
          out += (parts[i]!.x0 - parts[i - 1]!.x1 > GAP_POINTS ? "  " : " ") + parts[i]!.text;
        }
        if (out.trim()) lines.push(out);
      }
      page.cleanup();
    }
    return {
      lines,
      pageCount: doc.numPages,
      metadata: { producer: info.Producer, creator: info.Creator, creationDate: info.CreationDate, modDate: info.ModDate },
      spans,
    };
  } finally {
    await doc.destroy();
  }
}
