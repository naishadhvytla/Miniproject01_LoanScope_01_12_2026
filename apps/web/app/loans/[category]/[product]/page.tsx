import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, FileText, Info } from "lucide-react";
import { Container } from "@/components/layout/container";
import { buttonVariants } from "@/components/ui/button";
import { Breadcrumbs } from "@/components/ui/breadcrumbs";
import { Faqs } from "@/components/ui/faqs";
import { eligibilityCriteria, keyFacts } from "@/lib/catalogue/describe";
import { categoryPath, productPath } from "@/lib/catalogue/paths";
import { getCatalogue, getCategory, getProduct } from "@/lib/catalogue/queries";
import { emi } from "@/lib/finance/emi";
import { formatINR, formatLakhCrore, formatPercent, formatTenure } from "@/lib/format/inr";

// Product pages are statically generated and refreshed hourly (PRD §6: SSG/ISR).
export const revalidate = 3600;

export async function generateStaticParams() {
  const catalogue = await getCatalogue();
  return catalogue.flatMap((c) => c.products.map((p) => ({ category: c.slug, product: p.slug })));
}

type Props = { params: Promise<{ category: string; product: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await getProduct((await params).product);
  if (!product) return {};
  return { title: product.name, description: product.description };
}

export default async function ProductPage({ params }: Props) {
  const { category: categorySlug, product: productSlug } = await params;
  const product = await getProduct(productSlug);
  // The product must belong to the category in the URL.
  if (!product || product.category.slug !== categorySlug) notFound();

  const category = await getCategory(categorySlug);
  const related = (category?.products ?? []).filter((p) => p.group === product.group && p.slug !== product.slug).slice(0, 6);
  const rules = product.rules;

  // A worked EMI example at a mid-range amount, the lowest rate and a typical
  // tenure, so the number on the page is concrete but not a promise.
  const example = rules
    ? (() => {
        const amount = Math.min(rules.max_amount, Math.max(rules.min_amount, roundToLakh(rules.max_amount / 4)));
        // Long-tenure products (home loans) use 20 years; others use 5 years.
        const typical = rules.max_tenure_months >= 240 ? 240 : 60;
        const months = Math.min(rules.max_tenure_months, Math.max(rules.min_tenure_months, typical));
        return { amount, months, rate: rules.base_rate_min, emi: emi(amount, rules.base_rate_min, months) };
      })()
    : null;

  const applyHref = `/credit-report/upload?product=${product.slug}`;

  return (
    <>
      <section className="border-b border-line">
        <Container className="py-10 md:py-14">
          <Breadcrumbs
            items={[
              { href: "/", label: "Home" },
              { href: categoryPath(product.category.slug), label: product.category.name },
              { label: product.name },
            ]}
          />
          <div className="mt-6 grid gap-10 lg:grid-cols-[1.3fr_1fr] lg:items-start">
            <div className="max-w-2xl">
              <h1 className="text-4xl leading-tight font-semibold sm:text-[2.75rem]">{product.name}</h1>
              <p className="mt-3 text-lg font-medium text-accent">{product.content.tagline}</p>
              <p className="mt-4 text-lg leading-relaxed text-muted-foreground">{product.description}</p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                {product.kind === "product" ? (
                  <Link href={applyHref} className={buttonVariants({ size: "lg" })}>
                    Check my eligibility
                  </Link>
                ) : (
                  product.parent && (
                    <Link
                      href={productPath(product.category.slug, product.parent.slug)}
                      className={buttonVariants({ size: "lg" })}
                    >
                      See {product.parent.name}
                    </Link>
                  )
                )}
                <Link href="/calculators/emi" className={buttonVariants({ variant: "secondary", size: "lg" })}>
                  Calculate an EMI
                </Link>
              </div>
              <p className="mt-4 text-sm text-muted-foreground">
                Eligibility is shown after you upload a credit report from the last 90 days.
              </p>
            </div>

            {rules && (
              <aside aria-labelledby="facts-heading" className="rounded-xl border border-line bg-rail p-6">
                <h2 id="facts-heading" className="font-sans text-base font-semibold">
                  Key facts
                </h2>
                <dl className="mt-4 divide-y divide-line">
                  {keyFacts(rules).map((fact) => (
                    <div key={fact.label} className="grid grid-cols-[9rem_1fr] gap-3 py-3 text-sm">
                      <dt className="text-muted-foreground">{fact.label}</dt>
                      <dd className="font-medium">{fact.value}</dd>
                    </div>
                  ))}
                </dl>
                {example && (
                  <p className="mt-4 border-t border-line pt-4 text-sm leading-relaxed text-muted-foreground">
                    Example: {formatLakhCrore(example.amount)} at {formatPercent(example.rate)} for{" "}
                    {formatTenure(example.months)} is an EMI of{" "}
                    <strong className="font-semibold text-foreground">{formatINR(example.emi)}</strong> a month.
                  </p>
                )}
              </aside>
            )}
          </div>
        </Container>
      </section>

      <Container className="grid gap-14 py-12 lg:grid-cols-[1.3fr_1fr]">
        <div className="space-y-12">
          <section aria-labelledby="highlights-heading">
            <h2 id="highlights-heading" className="text-2xl font-semibold">
              At a glance
            </h2>
            <ul className="mt-5 space-y-3">
              {product.content.highlights.map((h) => (
                <li key={h} className="flex gap-3">
                  <Check className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden="true" />
                  <span>{h}</span>
                </li>
              ))}
            </ul>
            <p className="mt-5 text-muted-foreground">
              <span className="font-medium text-foreground">Suits: </span>
              {product.content.ideal_for}
            </p>
          </section>

          {rules && (
            <section aria-labelledby="criteria-heading">
              <h2 id="criteria-heading" className="text-2xl font-semibold">
                Eligibility rules
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                LoanScope checks these first. Passing them is needed, but the final result also depends on the
                models&apos; view of your report.
              </p>
              <ul className="mt-5 divide-y divide-line border-y border-line">
                {eligibilityCriteria(rules).map((item) => (
                  <li key={item} className="py-3">
                    {item}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="faq-heading">
            <h2 id="faq-heading" className="text-2xl font-semibold">
              Questions
            </h2>
            <Faqs items={product.content.faqs} className="mt-5" />
          </section>
        </div>

        <div className="space-y-10">
          <section aria-labelledby="docs-heading" className="rounded-xl border border-line p-6">
            <h2 id="docs-heading" className="flex items-center gap-2 font-sans text-base font-semibold">
              <FileText className="size-5 text-accent" aria-hidden="true" />
              Documents usually needed
            </h2>
            <ul className="mt-4 list-disc space-y-2 pl-5 text-sm">
              {product.content.documents.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          </section>

          {related.length > 0 && (
            <nav aria-labelledby="related-heading">
              <h2 id="related-heading" className="font-sans text-base font-semibold">
                Related loans
              </h2>
              <ul className="mt-3 space-y-2 text-sm">
                {related.map((p) => (
                  <li key={p.slug}>
                    <Link href={productPath(product.category.slug, p.slug)} className="text-accent hover:underline">
                      {p.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          )}

          <p className="flex gap-2 text-xs leading-relaxed text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            Rates and limits are indicative ranges for comparison. Lenders set the final terms.
          </p>
        </div>
      </Container>
    </>
  );
}

function roundToLakh(value: number) {
  return Math.max(100_000, Math.round(value / 100_000) * 100_000);
}
