/**
 * Loads the assistant's knowledge base: db/kb/*.md plus every loan product
 * page. A document is re-indexed only when its text changed; documents that
 * admins added in the portal are left alone.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { indexDocument, productToMarkdown, slugify } from "../lib/kb/chunk.ts";

async function upsert(client, doc) {
  const hash = createHash("sha256").update(doc.markdown).digest("hex").slice(0, 16);
  await client.query("begin");
  try {
    const changed = await indexDocument({ query: async (text, params) => (await client.query(text, params)).rows }, doc, hash);
    await client.query("commit");
    return changed;
  } catch (err) {
    await client.query("rollback");
    throw err;
  }
}

export async function loadKnowledgeBase(client, root) {
  let changed = 0;
  const dir = join(root, "db/kb");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".md")).sort()) {
    const doc = { slug: slugify(file.replace(/\.md$/, "")), sourceType: "markdown", markdown: readFileSync(join(dir, file), "utf8") };
    if (await upsert(client, doc)) changed++;
  }
  const { rows } = await client.query(
    `select p.slug, p.name, p.description, p.content, c.slug as category
       from public.loan_products p join public.loan_categories c on c.id = p.category_id where p.active`,
  );
  for (const p of rows) {
    const doc = { slug: `product-${p.slug}`, sourceType: "product_page", markdown: productToMarkdown(p), url: `/loans/${p.category}/${p.slug}` };
    if (await upsert(client, doc)) changed++;
  }
  const { rows: count } = await client.query("select count(*)::int as docs, (select count(*)::int from public.kb_chunks) as chunks from public.kb_documents");
  return { changed, ...count[0] };
}
