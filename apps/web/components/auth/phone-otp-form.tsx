"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, fieldAria } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { otpLimiterState, pruneSends, RESEND_COOLDOWN_MS } from "@/lib/auth/otp-limiter";
import { maskPhone, normalizePhone } from "@/lib/auth/phone";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const STORAGE_KEY = "loanscope.otp-sends";

/**
 * Phone one-time-code flow used in two places:
 *  - mode "signin": sign in or sign up with a phone number
 *  - mode "link":   add and verify a phone on an existing account (Google users)
 * Codes are sent by Supabase Auth through Twilio Verify.
 */
export function PhoneOtpForm({
  mode,
  next,
  onVerified,
}: {
  mode: "signin" | "link";
  next?: string;
  onVerified?: () => void;
}) {
  const router = useRouter();
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phoneInput, setPhoneInput] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sends, setSends] = useState<number[]>([]);
  const [now, setNow] = useState(() => Date.now());

  // Restore send history (localStorage may be blocked; that is fine).
  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as number[];
      setSends(pruneSends(Array.isArray(stored) ? stored : [], Date.now()));
    } catch {
      setSends([]);
    }
  }, []);

  // Tick once a second while a countdown is visible.
  const limiter = otpLimiterState(sends, now);
  useEffect(() => {
    if (limiter.canSend) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [limiter.canSend]);

  function recordSend() {
    const updated = pruneSends([...sends, Date.now()], Date.now());
    setSends(updated);
    setNow(Date.now());
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore: the cooldown simply won't survive a reload.
    }
  }

  async function sendCode(target: string) {
    const state = otpLimiterState(sends, Date.now());
    if (!state.canSend) {
      setError(`Please wait ${state.waitSeconds} seconds before asking for another code.`);
      return false;
    }
    const supabase = createSupabaseBrowserClient();
    const { error: sendError } =
      mode === "signin"
        ? await supabase.auth.signInWithOtp({ phone: target })
        : await supabase.auth.updateUser({ phone: target });
    if (sendError) {
      setError(friendlyError(sendError.message));
      return false;
    }
    recordSend();
    return true;
  }

  async function onSubmitPhone(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const result = normalizePhone(phoneInput);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setBusy(true);
    const sent = await sendCode(result.e164);
    setBusy(false);
    if (sent) {
      setPhone(result.e164);
      setStep("code");
    }
  }

  async function onSubmitCode(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit code we sent you.");
      return;
    }
    setBusy(true);
    const supabase = createSupabaseBrowserClient();
    const { error: verifyError } = await supabase.auth.verifyOtp({
      phone,
      token: code,
      type: mode === "signin" ? "sms" : "phone_change",
    });
    setBusy(false);
    if (verifyError) {
      setError(friendlyError(verifyError.message));
      return;
    }
    onVerified?.();
    if (mode === "signin") router.replace(next ?? "/profile");
    router.refresh();
  }

  if (step === "phone") {
    return (
      <form onSubmit={onSubmitPhone} className="grid gap-4" noValidate>
        <Field
          id="phone"
          label={mode === "signin" ? "Mobile number" : "Your mobile number"}
          hint="Indian numbers need no country code. We'll text you a 6-digit code."
          error={error ?? undefined}
        >
          <div className="flex">
            <span className="inline-flex items-center rounded-l-lg border border-r-0 border-line-strong bg-muted px-3 text-sm text-muted-foreground">
              +91
            </span>
            <Input
              {...fieldAria("phone", error ?? undefined, true)}
              type="tel"
              inputMode="tel"
              autoComplete="tel-national"
              placeholder="98765 43210"
              className="rounded-l-none"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
            />
          </div>
        </Field>
        <Button type="submit" size="lg" disabled={busy || !limiter.canSend}>
          {busy ? "Sending code…" : !limiter.canSend ? `Send code in ${limiter.waitSeconds}s` : "Send code"}
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={onSubmitCode} className="grid gap-4" noValidate>
      <p className="text-sm text-muted-foreground">
        We sent a 6-digit code to <span className="font-medium text-foreground">{maskPhone(phone)}</span>.{" "}
        <button
          type="button"
          className="font-medium text-accent hover:underline"
          onClick={() => {
            setStep("phone");
            setCode("");
            setError(null);
          }}
        >
          Change number
        </button>
      </p>
      <Field id="otp" label="Verification code" error={error ?? undefined}>
        <Input
          {...fieldAria("otp", error ?? undefined)}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          placeholder="123456"
          className="text-lg tracking-[0.4em]"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          autoFocus
        />
      </Field>
      <Button type="submit" size="lg" disabled={busy}>
        {busy ? "Checking…" : mode === "signin" ? "Verify and sign in" : "Verify number"}
      </Button>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <button
          type="button"
          className="font-medium text-accent hover:underline disabled:text-muted-foreground disabled:no-underline"
          disabled={!limiter.canSend || busy}
          onClick={async () => {
            setError(null);
            setBusy(true);
            await sendCode(phone);
            setBusy(false);
          }}
        >
          {limiter.canSend ? "Resend code" : `Resend in ${limiter.waitSeconds}s`}
        </button>
        <span className="text-muted-foreground">
          {limiter.remainingThisHour} of 5 codes left this hour
        </span>
      </div>
      <p className="sr-only" aria-live="polite">
        {limiter.canSend ? "You can request a new code." : `New code available in ${Math.ceil(RESEND_COOLDOWN_MS / 1000)} seconds.`}
      </p>
    </form>
  );
}

/** Turn Supabase Auth messages into plain, actionable text. */
function friendlyError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("expired") || m.includes("invalid")) return "That code is wrong or has expired. Check it, or ask for a new one.";
  if (m.includes("rate") || m.includes("too many") || m.includes("security purposes"))
    return "Too many attempts. Wait a few minutes, then try again.";
  if (m.includes("already") && m.includes("registered"))
    return "This number is already linked to another LoanScope account. Sign in with it instead.";
  if (m.includes("phone") && m.includes("disabled")) return "Phone sign-in is not available right now. Try Google instead.";
  return "Something went wrong sending or checking the code. Please try again.";
}
