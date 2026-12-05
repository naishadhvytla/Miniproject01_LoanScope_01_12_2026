import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { getCatalogue } from "@/lib/catalogue/queries";
import { categoryPath } from "@/lib/catalogue/paths";
import { Container } from "./container";

// Disclaimers required by PRD §22.
export const DISCLAIMER_GUIDANCE =
  "LoanScope provides indicative eligibility and guidance using AI models. It is not a bank or an RBI-registered NBFC. Final loan sanction is subject to lender policies.";
export const DISCLAIMER_REPORT =
  "Your credit report is used only to assess eligibility, kept privately (never shared with lenders) and deleted after 180 days. You can delete it anytime.";

export async function SiteFooter() {
  const catalogue = await getCatalogue();

  return (
    <footer className="mt-24 border-t border-line bg-rail print:hidden">
      <Container className="grid gap-10 py-12 md:grid-cols-[1.4fr_repeat(3,1fr)]">
        <div className="max-w-sm">
          <Logo />
          <p className="mt-4 text-sm text-muted-foreground">
            Know what you can safely borrow, and why, before you apply.
          </p>
        </div>

        <nav aria-label="Loans">
          <h2 className="font-sans text-sm font-semibold">Loans</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {catalogue.map((c) => (
              <li key={c.slug}>
                <Link href={categoryPath(c.slug)} className="text-muted-foreground hover:text-accent">
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label="Tools">
          <h2 className="font-sans text-sm font-semibold">Tools</h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li><Link href="/calculators" className="text-muted-foreground hover:text-accent">Calculators</Link></li>
            <li><Link href="/credit-report/upload" className="text-muted-foreground hover:text-accent">Upload credit report</Link></li>
            <li><Link href="/assistant" className="text-muted-foreground hover:text-accent">LoanScope Assistant</Link></li>
          </ul>
        </nav>

        <nav aria-label="Company">
          <h2 className="font-sans text-sm font-semibold">Your data</h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li><Link href="/privacy" className="text-muted-foreground hover:text-accent">Privacy and consent</Link></li>
            <li><Link href="/terms" className="text-muted-foreground hover:text-accent">Terms of use</Link></li>
          </ul>
        </nav>
      </Container>

      <div className="border-t border-line">
        <Container className="space-y-2 py-6 text-xs leading-relaxed text-muted-foreground">
          <p>{DISCLAIMER_GUIDANCE}</p>
          <p>{DISCLAIMER_REPORT}</p>
          <p>© {new Date().getFullYear()} LoanScope</p>
        </Container>
      </div>
    </footer>
  );
}
