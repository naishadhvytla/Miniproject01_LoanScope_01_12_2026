"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Field, fieldAria } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { otpLimiterState, pruneSends, RESEND_COOLDOWN_MS } from "@/lib/auth/otp-limiter";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

const STORAGE_KEY = "loanscope.email-code-sends";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * Email one-time-code sign-in (also creates the account on first use).
 * Supabase Auth emails a 6-digit code plus a sign-in link; typing the code
 * works on any device, the link only in this browser.
 */
export function EmailCodeForm({ next }: { next: string }) {
  const router = useRouter();
  const [step, setStep] = useState<"email" | "code">("email");
  const [emailInput, setEmailInput] = useState("");
  const [email, setEmail] = useState("");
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
    const { error: sendError } = await supabase.auth.signInWithOtp({
      email: target,
      options: {
        shouldCreateUser: true,
        emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
      },
    });
    if (sendError) {
      setError(friendlyError(sendError.message));
      return false;
    }
    recordSend();
    return true;
  }

  async function onSubmitEmail(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const target = emailInput.trim().toLowerCase();
    if (!EMAIL.test(target)) {
      setError("Enter a valid email address.");
      return;
    }
    setBusy(true);
    const sent = await sendCode(target);
    setBusy(false);
    if (sent) {
      setEmail(target);
      setStep("code");
    }
  }

  async function onSubmitCode(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit code we emailed you.");
      return;
    }
    setBusy(true);
    const supabase = createSupabaseBrowserClient();
    const { error: verifyError } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
    setBusy(false);
    if (verifyError) {
      setError(friendlyError(verifyError.message));
      return;
    }
    router.replace(next);
    router.refresh();
  }

  if (step === "email") {
    return (
      <form onSubmit={onSubmitEmail} className="grid gap-4" noValidate>
        <Field id="email" label="Email address" hint="We'll email you a 6-digit code." error={error ?? undefined}>
          <Input
            {...fieldAria("email", error ?? undefined, true)}
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
          />
        </Field>
        <Button type="submit" size="lg" disabled={busy || !limiter.canSend}>
          {busy ? "Sending code…" : !limiter.canSend ? `Send code in ${limiter.waitSeconds}s` : "Email me a code"}
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={onSubmitCode} className="grid gap-4" noValidate>
      <p className="text-sm text-muted-foreground">
        We sent a 6-digit code to <span className="font-medium text-foreground [overflow-wrap:anywhere]">{email}</span>. Check your spam
        folder if it hasn&apos;t arrived.{" "}
        <button
          type="button"
          className="font-medium text-accent hover:underline"
          onClick={() => {
            setStep("email");
            setCode("");
            setError(null);
          }}
        >
          Change email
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
        {busy ? "Checking…" : "Verify and sign in"}
      </Button>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <button
          type="button"
          className="font-medium text-accent hover:underline disabled:text-muted-foreground disabled:no-underline"
          disabled={!limiter.canSend || busy}
          onClick={async () => {
            setError(null);
            setBusy(true);
            await sendCode(email);
            setBusy(false);
          }}
        >
          {limiter.canSend ? "Resend code" : `Resend in ${limiter.waitSeconds}s`}
        </button>
        <span className="text-muted-foreground">{limiter.remainingThisHour} of 5 codes left this hour</span>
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
  if (m.includes("signups not allowed") || m.includes("disabled")) return "Email sign-in is not available right now. Try Google instead.";
  return "Something went wrong sending or checking the code. Please try again.";
}
