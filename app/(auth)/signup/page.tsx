import type { Metadata } from "next";
import { SignupEntry } from "@/components/auth/auth-entry";
import { AuthCard } from "../auth-card";

export const metadata: Metadata = { title: "Create an account", robots: { index: false } };

export default function SignupPage() {
  return (
    <AuthCard title="Create your LoanScope account" intro="See which loans you can get, how much is safe to borrow, and why.">
      <SignupEntry />
    </AuthCard>
  );
}
