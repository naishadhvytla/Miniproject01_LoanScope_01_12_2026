import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LogoMark } from "@/components/brand/logo";
import { GoogleButton } from "@/components/auth/google-button";
import { PhoneOtpForm } from "@/components/auth/phone-otp-form";
import { Container } from "@/components/layout/container";
import { Alert } from "@/components/ui/alert";
import { getAuthProviders } from "@/lib/auth/providers";
import { safeNextPath } from "@/lib/auth/redirect";
import { getCurrentUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

type Props = { searchParams: Promise<{ next?: string; error?: string }> };

export default async function LoginPage({ searchParams }: Props) {
  const params = await searchParams;
  const next = safeNextPath(params.next);
  if (await getCurrentUser()) redirect(next);
  const providers = await getAuthProviders();

  return (
    <Container className="flex justify-center py-12 md:py-20">
      <div className="w-full max-w-md">
        <div className="rounded-xl border border-line bg-surface p-6 shadow-card sm:p-8">
          <LogoMark className="size-10 text-navy dark:text-white" />
          <h1 className="mt-5 text-2xl font-semibold">Sign in to LoanScope</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            New here? Signing in creates your account. You&apos;ll verify your mobile number before uploading a report.
          </p>

          {params.error && (
            <Alert tone="error" className="mt-5" title="That sign-in link didn't work">
              It may have expired or already been used. Please sign in again.
            </Alert>
          )}

          <div className="mt-6 grid gap-6">
            <GoogleButton next={next} enabled={providers.google} />
            <div className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden="true">
              <span className="h-px flex-1 bg-line" />
              or use your mobile number
              <span className="h-px flex-1 bg-line" />
            </div>
            <PhoneOtpForm mode="signin" next={next} />
          </div>
        </div>
        <p className="mt-5 px-2 text-xs leading-relaxed text-muted-foreground">
          By continuing you agree to the Terms of use and Privacy policy. LoanScope is not a lender; checking eligibility
          here does not affect your credit score.
        </p>
      </div>
    </Container>
  );
}
