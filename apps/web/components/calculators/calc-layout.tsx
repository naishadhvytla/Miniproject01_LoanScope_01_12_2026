import Link from "next/link";
import type { ReactNode } from "react";
import { Container } from "@/components/layout/container";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";

/** Page frame shared by all calculators: inputs on the left, results on the right. */
export function CalcPage({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <Container className="py-10 md:py-12">
      <Breadcrumbs items={[{ href: "/", label: "Home" }, { href: "/calculators", label: "Calculators" }, { label: title }]} />
      <h1 className="mt-5 text-3xl font-semibold sm:text-4xl">{title}</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">{intro}</p>
      <div className="mt-8">{children}</div>
      <p className="mt-10 text-xs text-muted-foreground">
        Results are estimates for planning. Lenders set final terms.{" "}
        <Link href="/credit-report/upload" className="text-accent underline">
          Upload your credit report
        </Link>{" "}
        to see real eligibility.
      </p>
    </Container>
  );
}

export function CalcGrid({ inputs, results }: { inputs: ReactNode; results: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start">
      <section aria-label="Inputs" className="grid gap-6 rounded-xl border border-line bg-surface p-5 sm:p-6 lg:sticky lg:top-24">
        {inputs}
      </section>
      <section aria-label="Results" aria-live="polite" className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
        {results}
      </section>
    </div>
  );
}

export function Panel({ title, children, className }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl border border-line bg-surface p-5 sm:p-6 ${className ?? ""}`}>
      {title && <h2 className="mb-4 font-sans text-base font-semibold">{title}</h2>}
      {children}
    </div>
  );
}
