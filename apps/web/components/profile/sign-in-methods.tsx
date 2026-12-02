"use client";

import { CircleCheck, Mail } from "lucide-react";
import { GoogleButton } from "@/components/auth/google-button";

/**
 * Sign-in methods. Everyone signs in with an email code or Google, so every
 * account has a verified email. Email-code users can also link Google.
 */
export function SignInMethods({
  email,
  googleLinked,
  googleEnabled,
}: {
  email: string | null;
  googleLinked: boolean;
  googleEnabled: boolean;
}) {
  return (
    <div className="divide-y divide-line">
      {/* Email */}
      <div className="flex flex-wrap items-center justify-between gap-3 py-5 first:pt-0">
        <div className="flex min-w-0 items-center gap-3">
          <Mail className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-medium">Email address</p>
            <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{email ?? "Not set"}</p>
          </div>
        </div>
        {email && <VerifiedTag />}
      </div>

      {/* Google */}
      <div className="flex flex-wrap items-center justify-between gap-3 py-5 last:pb-0">
        <div>
          <p className="font-medium">Google</p>
          <p className="text-sm text-muted-foreground">{googleLinked ? "You can sign in with Google." : "Not linked"}</p>
        </div>
        {googleLinked ? (
          <VerifiedTag label="Linked" />
        ) : (
          <div className="w-full sm:w-auto">
            <GoogleButton next="/profile#sign-in" mode="link" enabled={googleEnabled} label="Link Google" />
          </div>
        )}
      </div>
    </div>
  );
}

function VerifiedTag({ label = "Verified" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-soft px-2.5 py-1 text-xs font-medium text-accent">
      <CircleCheck className="size-3.5" aria-hidden="true" />
      {label}
    </span>
  );
}
