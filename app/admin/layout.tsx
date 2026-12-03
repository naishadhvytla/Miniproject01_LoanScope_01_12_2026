import Link from "next/link";
import { adminLinks } from "@/components/admin/admin-nav";
import { Container } from "@/components/layout/container";
import { requireStaff } from "@/lib/auth/staff";

export const metadata = { robots: { index: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const profile = await requireStaff("/admin");
  const links = adminLinks.filter((l) => !l.adminOnly || profile.role === "admin");
  return (
    <Container className="py-8 md:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-medium uppercase tracking-wide text-muted-foreground">
          LoanScope {profile.role === "admin" ? "admin" : "loan officer"}
        </p>
      </div>
      <nav aria-label="Admin" className="relative mt-3 overflow-x-auto border-b border-line">
        <ul className="flex gap-1">
          {links.map((l) => (
            <li key={l.href}>
              <Link href={l.href} className="inline-flex h-10 items-center whitespace-nowrap px-3 text-sm font-medium text-muted-foreground hover:text-accent">
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="mt-8">{children}</div>
    </Container>
  );
}
