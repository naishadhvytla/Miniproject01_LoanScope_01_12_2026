import type { Metadata } from "next";
import Link from "next/link";
import { Input, Select } from "@/components/ui/input";
import { buttonVariants } from "@/components/ui/button";
import { requireStaff } from "@/lib/auth/staff";
import { sql } from "@/lib/db";

export const metadata: Metadata = { title: "Audit log" };
export const dynamic = "force-dynamic";

const PAGE = 50;

type Search = { entity?: string; action?: string; actor?: string; page?: string };

export default async function AuditPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireStaff("/admin/audit", { adminOnly: true });
  const q = await searchParams;
  const page = Math.max(1, Math.min(1000, Number.parseInt(q.page ?? "1", 10) || 1));
  const entity = (q.entity ?? "").slice(0, 60);
  const action = (q.action ?? "").slice(0, 80);
  const actor = (q.actor ?? "").trim().toLowerCase().slice(0, 120);
  const [entities, rows] = await Promise.all([
    sql<{ entity: string }>("select distinct entity from public.audit_logs order by entity"),
    sql<{ id: string; created_at: string; action: string; entity: string; entity_id: string | null; diff: Record<string, unknown>; ip: string | null; actor: string | null; actor_email: string | null }>(
      `select l.id, l.created_at, l.action, l.entity, l.entity_id, l.diff, host(l.ip) as ip, p.full_name as actor, p.email as actor_email
         from public.audit_logs l left join public.profiles p on p.id = l.actor_id
        where ($1 = '' or l.entity = $1)
          and ($2 = '' or l.action ilike '%' || $2 || '%')
          and ($3 = '' or p.email ilike '%' || $3 || '%')
        order by l.created_at desc limit $4 offset $5`,
      [entity, action, actor, PAGE + 1, (page - 1) * PAGE],
    ),
  ]);
  const more = rows.length > PAGE;
  const link = (p: number) => `/admin/audit?${new URLSearchParams({ entity, action, actor, page: String(p) })}`;

  return (
    <div>
      <h1 className="text-2xl font-semibold">Audit log</h1>
      <p className="mt-2 text-sm text-muted-foreground">Every sensitive action: sign-ins, consents, report views, decisions, payments, role and product changes. Entries cannot be edited.</p>
      <form className="mt-4 flex flex-wrap items-end gap-3 text-sm" role="search" aria-label="Filter the audit log">
        <label className="grid gap-1">
          <span className="font-medium">Entity</span>
          <Select name="entity" defaultValue={entity} className="w-48">
            <option value="">All</option>
            {entities.map((e) => (
              <option key={e.entity} value={e.entity}>{e.entity}</option>
            ))}
          </Select>
        </label>
        <label className="grid gap-1">
          <span className="font-medium">Action contains</span>
          <Input name="action" defaultValue={action} className="w-48" />
        </label>
        <label className="grid gap-1">
          <span className="font-medium">Actor email contains</span>
          <Input name="actor" defaultValue={actor} className="w-56" />
        </label>
        <button type="submit" className={buttonVariants({ variant: "secondary" })}>Filter</button>
      </form>

      {rows.length === 0 ? (
        <p className="mt-8 text-muted-foreground">No entries match.</p>
      ) : (
        <div className="relative mt-6 overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[52rem] text-sm">
            <thead className="bg-rail text-left">
              <tr>
                <th scope="col" className="p-3">When (IST)</th>
                <th scope="col" className="p-3">Actor</th>
                <th scope="col" className="p-3">Action</th>
                <th scope="col" className="p-3">Entity</th>
                <th scope="col" className="p-3">Details</th>
                <th scope="col" className="p-3">IP</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, PAGE).map((r) => (
                <tr key={r.id} className="border-t border-line align-top">
                  <td className="p-3 whitespace-nowrap tabular-nums">{new Date(r.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
                  <td className="p-3">{r.actor ?? r.actor_email ?? <span className="text-muted-foreground">system</span>}</td>
                  <td className="p-3 font-mono text-xs">{r.action}</td>
                  <td className="p-3">
                    {r.entity}
                    {r.entity_id && <span className="block font-mono text-xs text-muted-foreground">{r.entity_id.slice(0, 13)}</span>}
                  </td>
                  <td className="max-w-xs break-words p-3 font-mono text-xs">{Object.keys(r.diff ?? {}).length ? JSON.stringify(r.diff) : "—"}</td>
                  <td className="p-3 font-mono text-xs">{r.ip ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <nav aria-label="Pages" className="mt-4 flex gap-3 text-sm">
        {page > 1 && <Link href={link(page - 1)} className="text-accent hover:underline">Newer</Link>}
        <span className="text-muted-foreground">Page {page}</span>
        {more && <Link href={link(page + 1)} className="text-accent hover:underline">Older</Link>}
      </nav>
    </div>
  );
}
