import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignupForm } from "@/components/auth/auth-forms";
import { GoogleButton } from "@/components/auth/google-button";
import { getCurrentUser } from "@/lib/auth/session";
import { publicEnv } from "@/lib/env";
import { AuthCard } from "../auth-card";

export const metadata: Metadata = { title: "Create an account", robots: { index: false } };

export default async function SignupPage() {
  if (await getCurrentUser()) redirect("/dashboard");
  return (
    <AuthCard title="Create your LoanScope account" intro="See which loans you can get, how much is safe to borrow, and why.">
      <div className="grid gap-6">
        {publicEnv.NEXT_PUBLIC_GOOGLE_LOGIN === "on" && <GoogleButton next="/profile" />}
        <SignupForm />
      </div>
    </AuthCard>
  );
}
