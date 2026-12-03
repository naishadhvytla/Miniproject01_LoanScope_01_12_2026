/**
 * Split a markdown document into search chunks: one per "##" section, with
 * long sections split on paragraphs (about 1,200 characters each). Plain
 * TypeScript with no imports, so the migration script can run it too.
 */
export type KbChunk = { heading: string; content: string };

const MAX = 1200;

export function chunkMarkdown(markdown: string): { title: string; chunks: KbChunk[] } {
  const text = markdown.replace(/\r\n/g, "\n").trim();
  const titleMatch = text.match(/^#\s+(.+)$/m);
  const title = titleMatch ? titleMatch[1]!.trim() : "Untitled";
  const body = titleMatch ? text.replace(titleMatch[0], "").trim() : text;
  // "## " starts a section; any text before the first one is an intro under the title.
  const parts = `\n${body}`.split(/\n##\s+/);
  const sections: KbChunk[] = [];
  if (parts[0]!.trim()) sections.push({ heading: title, content: parts[0]!.trim() });
  for (const part of parts.slice(1)) {
    const nl = part.indexOf("\n");
    sections.push({ heading: (nl < 0 ? part : part.slice(0, nl)).trim(), content: nl < 0 ? "" : part.slice(nl + 1).trim() });
  }
  const chunks: KbChunk[] = [];
  for (const { heading, content } of sections) {
    if (!content) continue;
    let current = "";
    for (const para of content.split(/\n{2,}/)) {
      if (current && current.length + para.length > MAX) {
        chunks.push({ heading, content: current.trim() });
        current = "";
      }
      current += `${para}\n\n`;
    }
    if (current.trim()) chunks.push({ heading, content: current.trim() });
  }
  return { title, chunks };
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

type ProductLike = {
  slug: string;
  name: string;
  description: string;
  content: { tagline?: string; highlights?: string[]; ideal_for?: string; documents?: string[]; faqs?: { q: string; a: string }[] };
};

/** A loan product page as a markdown document for the knowledge base. */
export function productToMarkdown(p: ProductLike): string {
  const c = p.content ?? {};
  const out = [`# ${p.name}`, "", c.tagline ?? "", "", p.description];
  if (c.highlights?.length) out.push("", "## Highlights", "", ...c.highlights.map((h) => `- ${h}`));
  if (c.ideal_for) out.push("", "## Who it suits", "", c.ideal_for);
  if (c.documents?.length) out.push("", "## Documents usually needed", "", ...c.documents.map((d) => `- ${d}`));
  for (const f of c.faqs ?? []) out.push("", `## ${f.q}`, "", f.a);
  return out.join("\n");
}

type Query = { query: (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]> };

/**
 * Index (or re-index) one document inside the caller's transaction. Skips the
 * work when the text has not changed. Returns true when the index changed.
 */
export async function indexDocument(
  tx: Query,
  doc: { slug: string; sourceType: "markdown" | "pdf" | "product_page" | "faq"; markdown: string; url?: string | null; createdBy?: string | null; title?: string },
  hash: string,
): Promise<boolean> {
  const [existing] = await tx.query("select id, metadata from public.kb_documents where slug = $1", [doc.slug]);
  if ((existing?.metadata as { hash?: string } | undefined)?.hash === hash) return false;
  const parsed = chunkMarkdown(doc.markdown);
  const title = doc.title?.trim() || parsed.title;
  const [row] = await tx.query(
    `insert into public.kb_documents (title, slug, source_type, status, metadata, created_by)
     values ($1, $2, $3, 'embedded', $4, $5)
     on conflict (slug) do update set title = excluded.title, source_type = excluded.source_type, status = 'embedded', metadata = excluded.metadata
     returning id`,
    [title, doc.slug, doc.sourceType, JSON.stringify({ hash, url: doc.url ?? null }), doc.createdBy ?? null],
  );
  const id = row!.id as string;
  await tx.query("delete from public.kb_chunks where document_id = $1", [id]);
  for (const [i, chunk] of parsed.chunks.entries()) {
    await tx.query("insert into public.kb_chunks (document_id, chunk_index, title, content, metadata) values ($1, $2, $3, $4, $5)", [
      id, i, chunk.heading === parsed.title ? title : `${title}: ${chunk.heading}`, chunk.content, JSON.stringify({ heading: chunk.heading }),
    ]);
  }
  return true;
}
