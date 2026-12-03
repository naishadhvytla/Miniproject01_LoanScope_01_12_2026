import type { Metadata } from "next";
import { EmailConfirmed } from "@/components/auth/auth-forms";
import { AuthCard } from "@/app/(auth)/auth-card";

export const metadata: Metadata = { title: "Confirming your email", robots: { index: false } };

export default function ConfirmedPage() {
  return (
    <AuthCard title="Welcome to LoanScope">
      <EmailConfirmed />
    </AuthCard>
  );
}
