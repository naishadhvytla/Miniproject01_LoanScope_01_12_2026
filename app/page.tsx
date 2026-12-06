import Link from "next/link";
import { Calculator, ChevronRight, FileSearch, KeyRound, LockKeyhole, Scale, ShieldCheck, Trash2 } from "lucide-react";
import { DemoVideo } from "@/components/home/demo-video";
import { ReportLens } from "@/components/home/report-lens";
import { CategoryIcon } from "@/components/layout/category-icon";
import { Container } from "@/components/layout/container";
import { buttonVariants } from "@/components/ui/button";
import { Faqs } from "@/components/ui/faqs";
import { getCatalogue } from "@/lib/catalogue/queries";
import { categoryPath, productPath } from "@/lib/catalogue/paths";
import { emi } from "@/lib/finance/emi";
import { formatINR } from "@/lib/format/inr";

// Catalogue changes rarely: rebuild the page at most once an hour (ISR).
export const revalidate = 3600;

const steps = [
  {
    title: "Create your account",
    body: "Sign up with your email and a password, then confirm your email. It takes a minute.",
  },
  {
    title: "Upload your credit report",
    body: "Download your free report from CIBIL, Experian, Equifax or CRIF and upload the PDF. We check that it is genuine and recent.",
  },
  {
    title: "See where you qualify, and why",
    body: "For each loan you get a clear result, a safe amount, a likely rate and the reasons behind it, plus what to change if you fall short.",
  },
  {
    title: "Apply and track",
    body: "Apply only where you are eligible. Follow the decision, your repayment schedule and every EMI in one place.",
  },
];

const calculators = [
  { href: "/calculators/emi", title: "EMI calculator", body: "Monthly EMI, total interest and the full schedule." },
  { href: "/calculators/safe-loan", title: "Safe loan estimator", body: "How much EMI your budget can carry comfortably." },
  { href: "/calculators/interest-types", title: "Interest types", body: "Flat vs reducing, fixed vs floating, and APR." },
  { href: "/calculators/prepayment", title: "Prepayment", body: "Interest saved by paying extra: lower EMI or shorter tenure." },
];

const safeguards = [
  {
    icon: KeyRound,
    title: "PAN never stored in full",
    body: "We keep a masked copy for display and a one-way hash for matching, nothing more.",
  },
  {
    icon: LockKeyhole,
    title: "Private by default",
    body: "Reports stay in LoanScope's own database, are seen only by you and the officer checking them, and are deleted after 180 days.",
  },
  {
    icon: Trash2,
    title: "Delete whenever you like",
    body: "Revoke consent or delete a report and the file is removed. Reports are auto-deleted after 180 days.",
  },
  {
    icon: Scale,
    title: "Decisions you can question",
    body: "Every result lists the factors behind it. Gender and other protected traits are never used by the models.",
  },
];

const faqs = [
  {
    q: "Is LoanScope a lender?",
    a: "No. LoanScope is a guidance and application-management platform. It is not a bank or an RBI-registered NBFC, and final loan sanction is always subject to lender policies.",
  },
  {
    q: "Why do I need to upload my credit report?",
    a: "Eligibility depends on your repayment history, existing loans and recent enquiries. Without a recent report any number would be a guess, so LoanScope shows eligibility only after it has read a valid report.",
  },
  {
    q: "Where do I get my credit report?",
    a: "Every bureau (CIBIL, Experian, Equifax and CRIF High Mark) gives you one free report a year on its website. Download the PDF and upload it here. Reports older than 90 days are not accepted.",
  },
  {
    q: "Does checking eligibility here affect my credit score?",
    a: "No. LoanScope reads a report you downloaded yourself. It does not make a hard enquiry with any bureau.",
  },
  {
    q: "How accurate are the predictions?",
    a: "They are indicative estimates from machine-learning models trained on historical lending data, combined with each product's rules. Every result is labelled as AI-generated guidance.",
  },
];

export default async function HomePage() {
  const catalogue = await getCatalogue();
  const sampleEmi = emi(1_000_000, 10.5, 60);

  return (
    <>
      {/* Hero */}
      <section className="overflow-hidden border-b border-line">
        <Container className="grid items-center gap-16 py-14 md:py-20 lg:grid-cols-[1.05fr_1fr]">
          <div className="max-w-xl">
            <h1 className="text-[2.35rem] leading-[1.08] font-semibold sm:text-5xl">
              Know what you can safely borrow before you apply
            </h1>
            <p className="mt-5 text-lg leading-relaxed text-muted-foreground">
              Upload your credit report. LoanScope reads it, checks your eligibility across{" "}
              {catalogue.reduce((n, c) => n + c.products.filter((p) => p.kind === "product").length, 0)} loan types and
              explains every result, including what to change to qualify.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href="/credit-report/upload" className={buttonVariants({ size: "lg" })}>
                Check my eligibility
              </Link>
              <Link href="/calculators/emi" className={buttonVariants({ variant: "secondary", size: "lg" })}>
                Calculate an EMI
              </Link>
            </div>
            <p className="mt-5 flex items-center gap-2 text-sm text-muted-foreground">
              <ShieldCheck className="size-4 text-accent" aria-hidden="true" />
              Free to use. Checking here does not affect your credit score.
            </p>
            <a href="#how-it-works" className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
              Watch the 2½-minute demo <ChevronRight className="size-4" aria-hidden="true" />
            </a>
          </div>
          <div className="pb-40 sm:pb-24">
            <ReportLens />
          </div>
        </Container>
      </section>

      {/* Categories */}
      <section aria-labelledby="categories-heading" className="py-16 md:py-20">
        <Container>
          <h2 id="categories-heading" className="text-3xl font-semibold">
            Loans for every need
          </h2>
          <p className="mt-3 max-w-2xl text-muted-foreground">
            Browse by category, then open any loan to see its rules, rates and documents.
          </p>
          <div className="mt-10 grid gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
            {catalogue.map((category) => (
              <div key={category.slug} className="flex flex-col bg-surface p-6">
                <CategoryIcon name={category.icon} className="size-7 text-accent" />
                <h3 className="mt-4 text-xl font-semibold">
                  <Link href={categoryPath(category.slug)} className="hover:text-accent">
                    {category.name}
                  </Link>
                </h3>
                <p className="mt-2 text-sm text-muted-foreground">{category.tagline}</p>
                <ul className="mt-5 space-y-2 text-sm">
                  {category.products
                    .filter((p) => p.kind === "product")
                    .slice(1, 5)
                    .map((p) => (
                      <li key={p.slug}>
                        <Link href={productPath(category.slug, p.slug)} className="hover:text-accent hover:underline">
                          {p.name}
                        </Link>
                      </li>
                    ))}
                </ul>
                <Link
                  href={categoryPath(category.slug)}
                  className="mt-auto pt-6 text-sm font-medium text-accent hover:underline"
                >
                  All {category.products.length} {category.name.toLowerCase()} options
                </Link>
              </div>
            ))}
          </div>
        </Container>
      </section>

      {/* How it works: a real sequence, so the steps are numbered */}
      <section id="how-it-works" aria-labelledby="how-heading" className="scroll-mt-20 bg-rail py-16 md:py-20">
        <Container>
          <h2 id="how-heading" className="text-3xl font-semibold">
            How it works
          </h2>
          <p className="mt-3 max-w-2xl text-muted-foreground">Watch one customer go from uploading a credit report to paying an EMI, or read the four steps below.</p>
          <div className="max-w-4xl">
            <DemoVideo />
          </div>
          <ol className="mt-10 grid gap-8 md:grid-cols-2 lg:grid-cols-4">
            {steps.map((step, index) => (
              <li key={step.title}>
                <span className="flex size-9 items-center justify-center rounded-full bg-navy font-display text-sm font-semibold text-white dark:bg-teal dark:text-navy">
                  {index + 1}
                </span>
                <h3 className="mt-4 text-lg font-semibold">{step.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
              </li>
            ))}
          </ol>
        </Container>
      </section>

      {/* Calculators teaser */}
      <section aria-labelledby="calc-heading" className="py-16 md:py-20">
        <Container className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:items-start">
          <div>
            <h2 id="calc-heading" className="text-3xl font-semibold">
              Run the numbers first
            </h2>
            <p className="mt-3 text-muted-foreground">
              Free calculators, no sign-in needed. For example, {formatINR(1_000_000)} at 10.5% for 5 years is an EMI
              of <strong className="font-semibold text-foreground">{formatINR(sampleEmi)}</strong> a month.
            </p>
            <Link href="/calculators" className={`${buttonVariants({ variant: "secondary" })} mt-6`}>
              <Calculator aria-hidden="true" />
              See all 8 calculators
            </Link>
          </div>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {calculators.map((c) => (
              <li key={c.href}>
                <Link href={c.href} className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-muted">
                  <span>
                    <span className="block font-medium">{c.title}</span>
                    <span className="block text-sm text-muted-foreground">{c.body}</span>
                  </span>
                  <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      {/* Trust and security */}
      <section aria-labelledby="trust-heading" className="border-y border-line py-16 md:py-20">
        <Container>
          <div className="flex items-center gap-3">
            <FileSearch className="size-7 text-accent" aria-hidden="true" />
            <h2 id="trust-heading" className="text-3xl font-semibold">
              Your report, handled carefully
            </h2>
          </div>
          <div className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {safeguards.map((item) => (
              <div key={item.title}>
                <item.icon className="size-6 text-accent" strokeWidth={1.75} aria-hidden="true" />
                <h3 className="mt-3 font-semibold">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.body}</p>
              </div>
            ))}
          </div>
        </Container>
      </section>

      {/* FAQ */}
      <section aria-labelledby="faq-heading" className="py-16 md:py-20">
        <Container className="max-w-3xl">
          <h2 id="faq-heading" className="text-3xl font-semibold">
            Questions people ask
          </h2>
          <Faqs items={faqs} className="mt-8" />
        </Container>
      </section>
    </>
  );
}
