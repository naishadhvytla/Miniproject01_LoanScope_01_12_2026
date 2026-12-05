import type { Metadata } from "next";
import { ApiForm } from "@/components/admin/api-form";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { requireStaff } from "@/lib/auth/staff";
import { sql } from "@/lib/db";

export const metadata: Metadata = { title: "Knowledge base" };
export const dynamic = "force-dynamic";

export default async function KnowledgeAdminPage() {
  await requireStaff("/admin/knowledge", { adminOnly: true });
  const docs = await sql<{ id: string; title: string; slug: string; source_type: string; chunks: number; updated_at: string; added_by: string | null; custom: boolean }>(
    `select d.id, d.title, d.slug, d.source_type, d.updated_at, p.full_name as added_by, d.created_by is not null as custom,
            (select count(*)::int from public.kb_chunks c where c.document_id = d.id) as chunks
       from public.kb_documents d left join public.profiles p on p.id = d.created_by
      order by d.created_by is null, d.source_type, d.title`,
  );
  const totalChunks = docs.reduce((s, d) => s + d.chunks, 0);
  return (
    <div className="grid grid-cols-1 gap-8">
      <div>
        <h1 className="text-2xl font-semibold">Knowledge base</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          What the assistant can cite: {docs.length} documents in {totalChunks} searchable sections. Guides and product pages load on every deploy; documents you add here stay until you delete them.
        </p>
      </div>

      <section aria-labelledby="add" className="max-w-3xl rounded-xl border border-line bg-surface p-5">
        <h2 id="add" className="font-semibold">Add a document</h2>
        <p className="mt-1 text-sm text-muted-foreground">Paste markdown or text, or upload a PDF with a text layer. Use &ldquo;## &rdquo; headings to split long documents into sections.</p>
        <ApiForm action="/api/admin/knowledge" multipart reset submitLabel="Add to knowledge base" busyLabel="Indexing…" successText="Added. The assistant can use it now." className="mt-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
            <Field id="kb-title" label="Title">
              <Input id="kb-title" name="title" required maxLength={150} />
            </Field>
            <Field id="kb-kind" label="Type">
              <Select id="kb-kind" name="kind" defaultValue="markdown">
                <option value="markdown">Guide</option>
                <option value="faq">FAQ</option>
              </Select>
            </Field>
          </div>
          <Field id="kb-text" label="Text" optional hint="Leave empty when uploading a PDF.">
            <textarea id="kb-text" name="text" rows={8} className="rounded-lg border border-line-strong bg-surface p-3 text-sm" />
          </Field>
          <Field id="kb-file" label="PDF" optional hint="Up to 10 MB.">
            <input id="kb-file" name="file" type="file" accept="application/pdf" className="text-sm" />
          </Field>
        </ApiForm>
      </section>

      <section aria-labelledby="docs">
        <h2 id="docs" className="font-semibold">Documents</h2>
        <div className="relative mt-3 overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="bg-rail text-left">
              <tr>
                <th scope="col" className="p-3">Title</th>
                <th scope="col" className="p-3">Source</th>
                <th scope="col" className="p-3 text-right">Sections</th>
                <th scope="col" className="p-3">Updated</th>
                <th scope="col" className="p-3"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr key={d.id} className="border-t border-line">
                  <th scope="row" className="p-3 text-left font-medium">{d.title}</th>
                  <td className="p-3">{d.custom ? `Added by ${d.added_by ?? "an admin"}` : d.source_type === "product_page" ? "Product page" : "Built-in guide"} · {d.source_type}</td>
                  <td className="p-3 text-right tabular-nums">{d.chunks}</td>
                  <td className="p-3 whitespace-nowrap">{new Date(d.updated_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
                  <td className="p-3">
                    {d.custom && (
                      <ApiForm action={`/api/admin/knowledge/${d.id}`} method="DELETE" submitLabel="Delete" busyLabel="Deleting…" variant="ghost" confirmText={`Delete “${d.title}” from the knowledge base?`} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
