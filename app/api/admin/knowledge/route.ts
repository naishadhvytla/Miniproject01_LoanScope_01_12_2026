import { NextResponse, type NextRequest } from "next/server";
import { addKnowledgeDocument, adminErrorResponse, AdminError, kbAddSchema, staffFromRequest } from "@/lib/admin/server";
import { writeAudit } from "@/lib/audit";
import { sniffMime } from "@/lib/reports/server";

export const maxDuration = 60;
const MAX_PDF = 10 * 1024 * 1024;

/** Admin: add a document (pasted markdown/text, or a PDF) to the assistant's knowledge base. */
export async function POST(request: NextRequest) {
  const staff = await staffFromRequest({ adminOnly: true });
  if (staff instanceof NextResponse) return staff;
  try {
    const form = await request.formData();
    const file = form.get("file");
    let text = String(form.get("text") ?? "");
    let sourceType: "markdown" | "pdf" | "faq" = form.get("kind") === "faq" ? "faq" : "markdown";
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_PDF) throw new AdminError("The PDF is larger than 10 MB.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (sniffMime(bytes) !== "application/pdf") throw new AdminError("Only PDF files can be uploaded. Paste other text instead.");
      const { extractText, PasswordRequired, Unreadable } = await import("@/lib/reports/extract/text");
      try {
        text = (await extractText(bytes)).lines.join("\n");
      } catch (err) {
        if (err instanceof PasswordRequired) throw new AdminError("The PDF is password-protected. Upload an unlocked copy.");
        if (err instanceof Unreadable) throw new AdminError("The PDF has no text layer (it may be scanned).");
        throw err;
      }
      sourceType = "pdf";
    }
    const input = kbAddSchema.parse({ title: form.get("title"), text, sourceType });
    const doc = await addKnowledgeDocument(staff.id, input);
    await writeAudit({ actorId: staff.id, action: "kb_document.added", entity: "kb_document", entityId: doc.id, diff: { source_type: sourceType, chunks: doc.chunks } });
    return NextResponse.json(doc);
  } catch (err) {
    return adminErrorResponse(err, "kb_add");
  }
}
