import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/auth-forms";
import { GoogleButton } from "@/components/auth/google-button";
import { Alert } from "@/components/ui/alert";
import { safeNextPath } from "@/lib/auth/redirect";
import { getCurrentUser } from "@/lib/auth/session";
import { publicEnv } from "@/lib/env";
import { AuthCard } from "../auth-card";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

type Props = { searchParams: Promise<{ next?: string; error?: string }> };

export default async function LoginPage({ searchParams }: Props) {
  const params = await searchParams;
  const next = safeNextPath(params.next, "/dashboard");
  if (await getCurrentUser()) redirect(next);
  return (
    <AuthCard title="Sign in to LoanScope" intro="Welcome back. New here? Create an account in a minute.">
      {params.error && (
        <Alert tone="error" className="mb-5" title="That sign-in didn't work">
          Please try again.
        </Alert>
      )}
      <div className="grid gap-6">
        {publicEnv.NEXT_PUBLIC_GOOGLE_LOGIN === "on" && (
          <>
            <GoogleButton next={next} />
            <div className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden="true">
              <span className="h-px flex-1 bg-line" />
              or with your email
              <span className="h-px flex-1 bg-line" />
            </div>
          </>
        )}
        <LoginForm next={next} />
      </div>
    </AuthCard>
  );
}
