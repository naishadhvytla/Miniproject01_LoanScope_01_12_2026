import { LogoMark } from "@/components/brand/logo";
import { Container } from "@/components/layout/container";

export function AuthCard({ title, intro, children }: { title: string; intro?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Container className="flex justify-center py-12 md:py-20">
      <div className="w-full max-w-md">
        <div className="rounded-xl border border-line bg-surface p-6 shadow-card sm:p-8">
          <LogoMark className="size-10 text-navy dark:text-white" />
          <h1 className="mt-5 text-2xl font-semibold">{title}</h1>
          {intro && <p className="mt-2 text-sm text-muted-foreground">{intro}</p>}
          <div className="mt-6">{children}</div>
        </div>
        <p className="mt-5 px-2 text-xs leading-relaxed text-muted-foreground">
          LoanScope is not a lender; checking eligibility here does not affect your credit score.
        </p>
      </div>
    </Container>
  );
}
