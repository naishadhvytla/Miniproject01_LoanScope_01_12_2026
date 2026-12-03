import type { Metadata } from "next";
import Link from "next/link";
import { ApiForm } from "@/components/admin/api-form";
import { Field } from "@/components/ui/field";
import { Select } from "@/components/ui/input";
import { sql } from "@/lib/db";

export const metadata: Metadata = { title: "Support" };
export const dynamic = "force-dynamic";

type Ticket = {
  id: string; subject: string; body: string; status: string; created_at: string; reply: string | null; replied_at: string | null;
  customer: string | null; officer: string | null;
};

export default async function SupportQueuePage({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  const { show = "open" } = await searchParams;
  const open = show !== "closed";
  const tickets = await sql<Ticket>(
    `select t.id, t.subject, t.body, t.status, t.created_at, t.reply, t.replied_at, p.full_name as customer, o.full_name as officer
       from public.support_tickets t
       left join public.profiles p on p.id = t.user_id
       left join public.profiles o on o.id = t.assigned_to
      where t.status = any($1) order by t.created_at ${open ? "asc" : "desc"} limit 100`,
    [open ? ["open", "in_progress"] : ["resolved", "closed"]],
  );
  return (
    <div>
      <h1 className="text-2xl font-semibold">Support tickets</h1>
      <p className="mt-2 text-sm text-muted-foreground">Raised from the assistant&apos;s &ldquo;Talk to a loan officer&rdquo;. Personal numbers are masked before they are stored.</p>
      <nav aria-label="Filter" className="mt-4 flex gap-2 text-sm">
        {(["open", "closed"] as const).map((k) => (
          <Link
            key={k}
            href={`/admin/support?show=${k}`}
            aria-current={k === show ? "page" : undefined}
            className={`rounded-full border px-3 py-1 ${k === show ? "border-accent text-accent" : "border-line text-muted-foreground"}`}
          >
            {k === "open" ? "Open" : "Resolved"}
          </Link>
        ))}
      </nav>
      {tickets.length === 0 ? (
        <p className="mt-8 text-muted-foreground">{open ? "No open tickets." : "No resolved tickets yet."}</p>
      ) : (
        <ul className="mt-6 grid gap-4">
          {tickets.map((t) => (
            <li key={t.id} className="rounded-xl border border-line bg-surface p-5">
              <article aria-labelledby={`t-${t.id}`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 id={`t-${t.id}`} className="font-semibold">{t.subject}</h2>
                  <span className="text-xs text-muted-foreground">
                    {t.customer ?? "Customer"} · {new Date(t.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} · {t.status.replace("_", " ")}
                  </span>
                </div>
                <p className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg bg-rail p-3 text-sm">{t.body}</p>
                {t.reply && (
                  <div className="mt-3 text-sm">
                    <p className="font-medium">Reply from {t.officer ?? "an officer"}</p>
                    <p className="mt-1 whitespace-pre-wrap">{t.reply}</p>
                  </div>
                )}
                {open && (
                  <ApiForm action={`/api/admin/support/${t.id}`} submitLabel="Send reply" busyLabel="Sending…" className="mt-4">
                    <Field id={`reply-${t.id}`} label="Reply">
                      <textarea id={`reply-${t.id}`} name="reply" rows={3} required className="rounded-lg border border-line-strong bg-surface p-3 text-sm" />
                    </Field>
                    <Field id={`status-${t.id}`} label="Then mark as">
                      <Select id={`status-${t.id}`} name="status" defaultValue="resolved" className="max-w-xs">
                        <option value="resolved">Resolved</option>
                        <option value="in_progress">In progress (keep open)</option>
                        <option value="closed">Closed</option>
                      </Select>
                    </Field>
                  </ApiForm>
                )}
              </article>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
