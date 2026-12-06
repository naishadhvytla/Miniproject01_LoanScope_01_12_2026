import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginEntry } from "@/components/auth/auth-entry";
import { AuthCard } from "../auth-card";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

/** Static page (served instantly); the form reads ?next= and ?error= in the browser. */
export default function LoginPage() {
  return (
    <AuthCard title="Sign in to LoanScope" intro="Welcome back. New here? Create an account in a minute.">
      <Suspense>
        <LoginEntry />
      </Suspense>
    </AuthCard>
  );
}
