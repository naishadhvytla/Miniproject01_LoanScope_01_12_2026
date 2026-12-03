import type { Metadata } from "next";
import Link from "next/link";
import { requireStaff } from "@/lib/auth/staff";
import { sql } from "@/lib/db";

export const metadata: Metadata = { title: "Products" };
export const dynamic = "force-dynamic";

export default async function ProductsAdminPage() {
  await requireStaff("/admin/products", { adminOnly: true });
  const products = await sql<{ slug: string; name: string; kind: string; active: boolean; category: string; min_score: number | null; rate: string | null }>(
    `select p.slug, p.name, p.kind, p.active, c.name as category, (p.rules->>'min_credit_score')::int as min_score,
            case when p.kind = 'product' then (p.rules->>'base_rate_min') || '–' || (p.rules->>'base_rate_max') || '%' end as rate
       from public.loan_products p join public.loan_categories c on c.id = p.category_id
      order by c.sort_order, p.sort_order`,
  );
  return (
    <div>
      <h1 className="text-2xl font-semibold">Products</h1>
      <p className="mt-2 text-sm text-muted-foreground">Edit eligibility rules, descriptions and visibility. Changes apply to new eligibility checks at once.</p>
      <div className="relative mt-6 overflow-x-auto rounded-xl border border-line">
        <table className="w-full min-w-[40rem] text-sm">
          <thead className="bg-rail text-left">
            <tr>
              <th scope="col" className="p-3">Product</th>
              <th scope="col" className="p-3">Category</th>
              <th scope="col" className="p-3">Type</th>
              <th scope="col" className="p-3 text-right">Min score</th>
              <th scope="col" className="p-3 text-right">Rate</th>
              <th scope="col" className="p-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {products.map((p) => (
              <tr key={p.slug} className="border-t border-line">
                <th scope="row" className="p-3 text-left font-medium">
                  <Link href={`/admin/products/${p.slug}`} className="text-accent hover:underline">{p.name}</Link>
                </th>
                <td className="p-3">{p.category}</td>
                <td className="p-3 capitalize">{p.kind}</td>
                <td className="p-3 text-right tabular-nums">{p.min_score ?? "—"}</td>
                <td className="p-3 text-right tabular-nums">{p.rate ?? "—"}</td>
                <td className="p-3">{p.active ? "Live" : <span className="text-muted-foreground">Hidden</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
