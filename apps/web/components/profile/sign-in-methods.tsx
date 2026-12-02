"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { CircleCheck, Mail, Smartphone } from "lucide-react";
import { GoogleButton } from "@/components/auth/google-button";
import { PhoneOtpForm } from "@/components/auth/phone-otp-form";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, fieldAria } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { maskPhone } from "@/lib/auth/phone";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

/**
 * Account linking (PRD §3.3):
 *  - Google users must verify a mobile number before uploading or applying.
 *  - Phone users must add an email (link Google, or confirm an email link).
 */
export function SignInMethods({
  phone,
  phoneVerified,
  email,
  pendingEmail,
  googleLinked,
  googleEnabled,
}: {
  phone: string | null;
  phoneVerified: boolean;
  email: string | null;
  pendingEmail: string | null;
  googleLinked: boolean;
  googleEnabled: boolean;
}) {
  const router = useRouter();
  const [addingPhone, setAddingPhone] = useState(false);

  return (
    <div className="divide-y divide-line">
      {/* Mobile number */}
      <div className="grid gap-3 py-5 first:pt-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Smartphone className="size-5 text-muted-foreground" aria-hidden="true" />
            <div>
              <p className="font-medium">Mobile number</p>
              <p className="text-sm text-muted-foreground">
                {phoneVerified && phone ? maskPhone(phone) : "Needed before you upload a report or apply"}
              </p>
            </div>
          </div>
          {phoneVerified ? (
            <VerifiedTag />
          ) : (
            !addingPhone && (
              <Button size="sm" onClick={() => setAddingPhone(true)}>
                Verify mobile number
              </Button>
            )
          )}
        </div>
        {!phoneVerified && addingPhone && (
          <div className="max-w-sm rounded-lg border border-line bg-rail p-4">
            <PhoneOtpForm mode="link" onVerified={() => setAddingPhone(false)} />
          </div>
        )}
      </div>

      {/* Email */}
      <div className="grid gap-3 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Mail className="size-5 text-muted-foreground" aria-hidden="true" />
            <div>
              <p className="font-medium">Email address</p>
              <p className="text-sm text-muted-foreground">{email ?? "Needed before you apply, for decisions and statements"}</p>
            </div>
          </div>
          {email && <VerifiedTag />}
        </div>
        {!email && (
          <div className="grid max-w-md gap-4">
            {pendingEmail && (
              <Alert tone="info" title="Check your inbox">
                We sent a confirmation link to {pendingEmail}. Open it on this device to finish adding your email.
              </Alert>
            )}
            <AddEmailForm onSent={() => router.refresh()} />
            {!googleLinked && (
              <>
                <p className="text-center text-xs text-muted-foreground">or</p>
                <GoogleButton next="/profile#sign-in" mode="link" enabled={googleEnabled} label="Use my Google account's email" />
              </>
            )}
          </div>
        )}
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
          email && (
            <div className="w-full sm:w-auto">
              <GoogleButton next="/profile#sign-in" mode="link" enabled={googleEnabled} label="Link Google" />
            </div>
          )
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

function AddEmailForm({ onSent }: { onSent: () => void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const email = value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      setError("Enter a valid email address.");
      return;
    }
    setBusy(true);
    const supabase = createSupabaseBrowserClient();
    const { error: updateError } = await supabase.auth.updateUser(
      { email },
      { emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/profile#sign-in")}` },
    );
    setBusy(false);
    if (updateError) {
      setError(
        updateError.message.toLowerCase().includes("already")
          ? "That email is already used by another account."
          : "We couldn't send the confirmation email. Please try again in a minute.",
      );
      return;
    }
    setSentTo(email);
    onSent();
  }

  if (sentTo) {
    return (
      <Alert tone="success" title="Confirmation sent">
        Open the link we sent to {sentTo} on this device. Your email is added as soon as you do.
      </Alert>
    );
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-3" noValidate>
      <Field id="new_email" label="Add an email address" error={error ?? undefined}>
        <Input
          {...fieldAria("new_email", error ?? undefined)}
          type="email"
          autoComplete="email"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="you@example.com"
        />
      </Field>
      <Button type="submit" variant="secondary" disabled={busy}>
        {busy ? "Sending…" : "Send confirmation link"}
      </Button>
    </form>
  );
}
