import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink, ShieldCheck } from "lucide-react";
import { Container } from "@/components/layout/container";
import { RequiredConsents } from "@/components/reports/required-consents";
import { UploadForm } from "@/components/reports/upload-form";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { getMyProfile, requireUser } from "@/lib/auth/session";
import { currentConsents, REQUIRED_FOR_UPLOAD } from "@/lib/profile/consents";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Upload your credit report", robots: { index: false } };

// Where people can download their own free report (one free report a year from each bureau).
const bureaus = [
  { name: "TransUnion CIBIL", href: "https://www.cibil.com/freecibilscore" },
  { name: "Experian", href: "https://www.experian.in/" },
  { name: "Equifax", href: "https://www.equifax.co.in/" },
  { name: "CRIF High Mark", href: "https://www.crifhighmark.com/" },
];

const checks = [
  "Your name and date of birth match your profile",
  "The report is from the last 90 days",
  "The file has not been edited after download",
  "Your PAN matches, when the report shows it",
];

type Props = { searchParams: Promise<{ deleted?: string }> };

export default async function UploadPage({ searchParams }: Props) {
  const user = await requireUser("/credit-report/upload");
  const profile = await getMyProfile();
  const supabase = await createSupabaseServerClient();
  const { data: consentRows } = await supabase.from("consents").select("type, granted, granted_at, revoked_at, created_at").eq("user_id", user.id);
  const consents = currentConsents(consentRows ?? []);
  const missingConsent = REQUIRED_FOR_UPLOAD.some((t) => !consents[t]?.granted);
  const { deleted } = await searchParams;

  return (
    <Container className="py-10 md:py-14">
      <h1 className="text-3xl font-semibold sm:text-4xl">Upload your credit report</h1>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        LoanScope reads your report to check eligibility, a safe loan amount and your likely rate. Checking here does not
        affect your credit score.
      </p>
      {deleted && <Alert tone="success" className="mt-6 max-w-2xl" title="Report deleted">The file and everything read from it have been removed.</Alert>}

      <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section aria-labelledby="upload-heading" className="rounded-xl border border-line bg-surface p-5 sm:p-7">
          {!profile?.phone_verified ? (
            <>
              <h2 id="upload-heading" className="text-xl font-semibold">First, verify your mobile number</h2>
              <p className="mt-2 text-muted-foreground">We need a verified mobile number before reading any credit report.</p>
              <Link href="/profile#sign-in" className={`${buttonVariants()} mt-6`}>Verify mobile number</Link>
            </>
          ) : missingConsent ? (
            <>
              <h2 id="upload-heading" className="text-xl font-semibold">Your consent</h2>
              <p className="mt-2 mb-6 text-muted-foreground">Under the DPDP Act 2023 we need your permission before reading your report.</p>
              <RequiredConsents />
            </>
          ) : (
            <>
              <h2 id="upload-heading" className="mb-6 text-xl font-semibold">Your report</h2>
              <UploadForm userId={user.id} />
            </>
          )}
        </section>

        <aside className="grid content-start gap-8">
          <div>
            <h2 className="font-sans text-base font-semibold">Get your free report</h2>
            <p className="mt-1 text-sm text-muted-foreground">Each bureau gives you one free report a year. Download the PDF and upload it here.</p>
            <ul className="mt-3 grid gap-2 text-sm">
              {bureaus.map((b) => (
                <li key={b.name}>
                  <a href={b.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-accent hover:underline">
                    {b.name}
                    <ExternalLink className="size-3.5" aria-hidden="true" />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="flex items-center gap-2 font-sans text-base font-semibold">
              <ShieldCheck className="size-5 text-accent" aria-hidden="true" />
              What we check
            </h2>
            <ul className="mt-3 grid list-disc gap-1.5 pl-5 text-sm text-muted-foreground">
              {checks.map((c) => <li key={c}>{c}</li>)}
            </ul>
            <p className="mt-3 text-sm text-muted-foreground">If anything does not match, a LoanScope officer reviews the report before eligibility opens.</p>
          </div>
        </aside>
      </div>
    </Container>
  );
}
