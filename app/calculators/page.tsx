import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Container } from "@/components/layout/container";
import { calculators } from "@/lib/calculators/registry";

export const metadata: Metadata = {
  title: "Loan calculators",
  description: "Free EMI, safe loan, interest type, prepayment, balance transfer, home affordability, comparison and tax calculators.",
};

export default function CalculatorsPage() {
  return (
    <Container className="py-10 md:py-14">
      <h1 className="text-3xl font-semibold sm:text-4xl">Loan calculators</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        Free to use, no sign-in needed. Every result has a link you can share.
      </p>
      <ul className="mt-10 grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2">
        {calculators.map((calc) => (
          <li key={calc.slug} className="bg-surface">
            <Link href={`/calculators/${calc.slug}`} className="flex h-full items-start justify-between gap-4 p-6 hover:bg-rail">
              <span>
                <span className="block text-lg font-semibold">{calc.title}</span>
                <span className="mt-1 block text-sm text-muted-foreground">{calc.summary}</span>
              </span>
              <ChevronRight className="mt-1 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </Container>
  );
}
