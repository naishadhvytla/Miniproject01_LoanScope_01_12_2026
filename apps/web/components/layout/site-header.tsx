import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { buttonVariants } from "@/components/ui/button";
import { getCatalogue } from "@/lib/catalogue/queries";
import { Container } from "./container";
import { MegaMenu } from "./mega-menu";
import { MobileNav } from "./mobile-nav";
import { primaryLinks } from "./nav-links";

export async function SiteHeader() {
  const catalogue = await getCatalogue();

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-surface/95 backdrop-blur supports-[backdrop-filter]:bg-surface/85">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <div className="relative">
        <Container className="flex h-16 items-center gap-6">
          <Link href="/" className="rounded-md" aria-label="LoanScope home">
            <Logo />
          </Link>

          <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
            <MegaMenu catalogue={catalogue} />
            {primaryLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="inline-flex h-10 items-center rounded-md px-3 text-[0.95rem] font-medium hover:text-accent"
              >
                {link.label}
              </Link>
            ))}
          </nav>

          <div className="ml-auto hidden items-center gap-2 lg:flex">
            <Link href="/login" className={buttonVariants({ variant: "ghost", size: "sm" })}>
              Log in
            </Link>
            <Link href="/credit-report/upload" className={buttonVariants({ size: "sm" })}>
              Check my eligibility
            </Link>
          </div>

          <div className="ml-auto lg:hidden">
            <MobileNav catalogue={catalogue} />
          </div>
        </Container>
      </div>
    </header>
  );
}
