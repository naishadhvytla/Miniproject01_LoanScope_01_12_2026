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
