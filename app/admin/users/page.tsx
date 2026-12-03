import type { Metadata } from "next";
import { ApiForm } from "@/components/admin/api-form";
import { buttonVariants } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { requireStaff } from "@/lib/auth/staff";
import { sql } from "@/lib/db";

export const metadata: Metadata = { title: "Users" };
export const dynamic = "force-dynamic";

const ROLE_LABEL: Record<string, string> = { customer: "Customer", loan_officer: "Loan officer", admin: "Admin" };

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ q?: string; role?: string }> }) {
  const me = await requireStaff("/admin/users", { adminOnly: true });
  const { q = "", role = "" } = await searchParams;
  const query = q.trim().toLowerCase().slice(0, 120);
  const users = await sql<{ id: string; email: string; full_name: string | null; role: string; created_at: string; last_active: string | null }>(
    `select p.id, p.email, p.full_name, p.role, p.created_at,
            (select max(last_active_at) from public.sessions s where s.user_id = p.id) as last_active
       from public.profiles p
      where ($1 = '' or p.email ilike '%' || $1 || '%' or p.full_name ilike '%' || $1 || '%')
        and ($2 = '' or p.role = $2)
      order by (p.role = 'customer'), p.created_at desc limit 100`,
    [query, ROLE_LABEL[role] ? role : ""],
  );
  return (
    <div>
      <h1 className="text-2xl font-semibold">Users</h1>
      <p className="mt-2 text-sm text-muted-foreground">Give staff access by changing a role. The user is signed out everywhere so the change applies at once. You cannot change your own role.</p>
      <form className="mt-4 flex flex-wrap items-end gap-3 text-sm" role="search" aria-label="Find users">
        <label className="grid gap-1">
          <span className="font-medium">Name or email</span>
          <Input name="q" defaultValue={query} className="w-64" />
        </label>
        <label className="grid gap-1">
          <span className="font-medium">Role</span>
          <Select name="role" defaultValue={role} className="w-44">
            <option value="">All</option>
            {Object.entries(ROLE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </Select>
        </label>
        <button type="submit" className={buttonVariants({ variant: "secondary" })}>Search</button>
      </form>
      <div className="relative mt-6 overflow-x-auto rounded-xl border border-line">
        <table className="w-full min-w-[48rem] text-sm">
          <thead className="bg-rail text-left">
            <tr>
              <th scope="col" className="p-3">User</th>
              <th scope="col" className="p-3">Joined</th>
              <th scope="col" className="p-3">Last active</th>
              <th scope="col" className="p-3">Role</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-t border-line align-top">
                <th scope="row" className="p-3 text-left font-medium">
                  {u.full_name ?? "—"}
                  <span className="block font-normal text-muted-foreground">{u.email}</span>
                </th>
                <td className="p-3 whitespace-nowrap">{new Date(u.created_at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</td>
                <td className="p-3 whitespace-nowrap">{u.last_active ? new Date(u.last_active).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }) : "—"}</td>
                <td className="p-3">
                  {u.id === me.id ? (
                    <span>{ROLE_LABEL[u.role]} (you)</span>
                  ) : (
                    <ApiForm action={`/api/admin/users/${u.id}`} method="PATCH" submitLabel="Save role" busyLabel="Saving…" variant="secondary" className="flex flex-wrap items-start gap-2">
                      <label className="sr-only" htmlFor={`role-${u.id}`}>Role for {u.email}</label>
                      <Select id={`role-${u.id}`} name="role" defaultValue={u.role} className="w-40">
                        {Object.entries(ROLE_LABEL).map(([k, v]) => (
                          <option key={k} value={k}>{v}</option>
                        ))}
                      </Select>
                    </ApiForm>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
