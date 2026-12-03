import "server-only";
import { sql } from "@/lib/db";

export type KbHit = { id: string; title: string; content: string; slug: string; url: string | null; rank: number };

const STOP = new Set(
  "a an and are as at be by can do does for from how i if in is it me my of on or should so than that the this to what when which who why will with would you your about am".split(" "),
);

/** Words worth searching for, lower-case, letters and digits only. */
export function searchTerms(question: string): string[] {
  const words = question.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return [...new Set(words.filter((w) => w.length > 2 && !STOP.has(w)))].slice(0, 12);
}

/**
 * Full-text search over the knowledge base (Postgres, English stemming). Any
 * of the words may match; chunks matching more of them rank higher.
 */
export async function searchKb(question: string, limit = 4): Promise<KbHit[]> {
  const terms = searchTerms(question);
  if (terms.length === 0) return [];
  return sql<KbHit>(
    `with q as (select to_tsquery('english', $1) as q)
     select c.id, c.title, c.content, d.slug, d.metadata ->> 'url' as url, ts_rank(c.search, q.q) as rank
       from public.kb_chunks c join public.kb_documents d on d.id = c.document_id, q
      where c.search @@ q.q and d.status = 'embedded'
      order by rank desc limit $2`,
    [terms.join(" | "), limit],
  );
}
