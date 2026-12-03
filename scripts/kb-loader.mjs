/**
 * Loads the assistant's knowledge base: db/kb/*.md plus every loan product
 * page. A document is re-indexed only when its text changed (hash in metadata);
 * documents added by admins (created_by set) are left alone.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chunkMarkdown, productToMarkdown, slugify } from "../lib/kb/chunk.ts";

async function upsertDocument(client, { slug, sourceType, markdown, url }) {
  const hash = createHash("sha256").update(markdown).digest("hex").slice(0, 16);
  const { rows } = await client.query("select id, metadata from public.kb_documents where slug = $1", [slug]);
  if (rows[0]?.metadata?.hash === hash) return false;
  const { title, chunks } = chunkMarkdown(markdown);
  await client.query("begin");
  try {
    const doc = await client.query(
      `insert into public.kb_documents (title, slug, source_type, status, metadata)
       values ($1, $2, $3, 'embedded', $4)
       on conflict (slug) do update set title = excluded.title, status = 'embedded', metadata = excluded.metadata
       returning id`,
      [title, slug, sourceType, JSON.stringify({ hash, url })],
    );
    const id = doc.rows[0].id;
    await client.query("delete from public.kb_chunks where document_id = $1", [id]);
    for (const [i, chunk] of chunks.entries()) {
      await client.query("insert into public.kb_chunks (document_id, chunk_index, title, content, metadata) values ($1, $2, $3, $4, $5)", [
        id, i, chunk.heading === title ? title : `${title}: ${chunk.heading}`, chunk.content, JSON.stringify({ heading: chunk.heading }),
      ]);
    }
    await client.query("commit");
    return true;
  } catch (err) {
    await client.query("rollback");
    throw err;
  }
}

export async function loadKnowledgeBase(client, root) {
  let changed = 0;
  const dir = join(root, "db/kb");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".md")).sort()) {
    const slug = slugify(file.replace(/\.md$/, ""));
    if (await upsertDocument(client, { slug, sourceType: "markdown", markdown: readFileSync(join(dir, file), "utf8"), url: null })) changed++;
  }
  const { rows } = await client.query(
    `select p.slug, p.name, p.description, p.content, c.slug as category
       from public.loan_products p join public.loan_categories c on c.id = p.category_id where p.active`,
  );
  for (const p of rows) {
    if (await upsertDocument(client, { slug: `product-${p.slug}`, sourceType: "product_page", markdown: productToMarkdown(p), url: `/loans/${p.category}/${p.slug}` })) changed++;
  }
  const { rows: count } = await client.query("select count(*)::int as docs, (select count(*)::int from public.kb_chunks) as chunks from public.kb_documents");
  return { changed, ...count[0] };
}
