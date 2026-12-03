import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ApiForm } from "@/components/admin/api-form";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Field } from "@/components/ui/field";
import { requireStaff } from "@/lib/auth/staff";
import { sqlOne } from "@/lib/db";

export const metadata: Metadata = { title: "Edit product" };
export const dynamic = "force-dynamic";

export default async function EditProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await requireStaff(`/admin/products/${slug}`, { adminOnly: true });
  const p = await sqlOne<{ name: string; kind: string; description: string; active: boolean; rules: Record<string, unknown>; category: string; updated_at: string }>(
    `select p.name, p.kind, p.description, p.active, p.rules, c.slug as category, p.updated_at
       from public.loan_products p join public.loan_categories c on c.id = p.category_id where p.slug = $1`,
    [slug],
  );
  if (!p) notFound();
  return (
    <div className="max-w-3xl">
      <Breadcrumbs items={[{ href: "/admin/products", label: "Products" }, { label: p.name }]} />
      <h1 className="mt-3 text-2xl font-semibold">{p.name}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        <a href={`/loans/${p.category}/${slug}`} className="text-accent hover:underline">View the public page</a> · last changed{" "}
        {new Date(p.updated_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
      </p>
      <ApiForm action={`/api/admin/products/${slug}`} method="PATCH" booleans={["active"]} submitLabel="Save changes" successText="Saved. The public page and the assistant's knowledge base are updated." className="mt-6">
        <Field id="description" label="Description" hint="Shown on the product page and used by the assistant.">
          <textarea id="description" name="description" rows={3} required defaultValue={p.description} className="rounded-lg border border-line-strong bg-surface p-3 text-sm" />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={p.active} className="size-4 accent-[var(--color-accent)]" />
          Live (shown on the site and open for eligibility checks)
        </label>
        <Field
          id="rules"
          label="Eligibility rules (JSON)"
          hint={p.kind === "product" ? "Checked against the rules schema: ages, income, credit score, FOIR, amounts, tenure, rates and fees." : "Guide pages carry no eligibility rules."}
        >
          <textarea id="rules" name="rules" rows={22} spellCheck={false} defaultValue={JSON.stringify(p.rules, null, 2)} className="rounded-lg border border-line-strong bg-surface p-3 font-mono text-xs" />
        </Field>
      </ApiForm>
    </div>
  );
}
