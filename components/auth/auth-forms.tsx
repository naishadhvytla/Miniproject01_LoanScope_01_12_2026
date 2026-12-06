"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, fieldAria } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

async function post(path: string, body: unknown): Promise<{ ok: boolean; data: { error?: string; redirect?: string } }> {
  const res = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { ok: res.ok, data: (await res.json().catch(() => ({}))) as { error?: string; redirect?: string } };
}

/**
 * After signing in, load the destination fresh. Pages prefetched while signed
 * out (cached "go to login" redirects) must not be reused with the new session.
 */
function goAfterSignIn(path: string) {
  window.location.assign(path);
}

export function LoginForm({ next }: { next: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const { ok, data } = await post("/api/auth/login", { email, password, next });
    setBusy(false);
    if (!ok) return setError(data.error ?? "Could not sign in.");
    goAfterSignIn(data.redirect ?? "/dashboard");
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <Field id="email" label="Email address">
        <Input {...fieldAria("email")} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </Field>
      <Field id="password" label="Password">
        <Input {...fieldAria("password")} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </Field>
      {error && (
        <Alert tone="error">
          {error}
          {error.startsWith("Please confirm your email") && !resent && (
            <button
              type="button"
              className="ml-1 font-medium text-accent underline"
              onClick={async () => {
                await post("/api/auth/resend", { email });
                setResent(true);
              }}
            >
              Send the link again
            </button>
          )}
          {resent && " We sent a new link."}
        </Alert>
      )}
      <Button type="submit" size="lg" disabled={busy}>
        {busy ? "Signing in…" : "Sign in"}
      </Button>
      <div className="flex flex-wrap justify-between gap-2 text-sm">
        <Link href="/forgot-password" className="font-medium text-accent hover:underline">
          Forgot password?
        </Link>
        <Link href={`/signup?next=${encodeURIComponent(next)}`} className="font-medium text-accent hover:underline">
          Create an account
        </Link>
      </div>
    </form>
  );
}

export function SignupForm() {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const { ok, data } = await post("/api/auth/signup", { fullName, email, password });
    setBusy(false);
    if (!ok) return setError(data.error ?? "Could not create the account.");
    setSent(true);
  }

  if (sent) {
    return (
      <Alert tone="success" title="Check your email">
        We sent a confirmation link to <strong>{email}</strong>. Open it to finish creating your account, then you&apos;ll be signed in.
      </Alert>
    );
  }
  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <Field id="full_name" label="Full name" hint="As on your PAN card.">
        <Input {...fieldAria("full_name", undefined, true)} autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
      </Field>
      <Field id="email" label="Email address">
        <Input {...fieldAria("email")} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </Field>
      <Field id="password" label="Password" hint="At least 8 characters, with letters and a number.">
        <Input {...fieldAria("password", undefined, true)} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </Field>
      {error && <Alert tone="error">{error}</Alert>}
      <Button type="submit" size="lg" disabled={busy}>
        {busy ? "Creating account…" : "Create account"}
      </Button>
      <p className="text-sm">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-accent hover:underline">
          Sign in
        </Link>
      </p>
    </form>
  );
}

export function ForgotForm() {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { ok, data } = await post("/api/auth/forgot", { email });
    setBusy(false);
    if (!ok) return setError(data.error ?? "Please try again.");
    setDone(true);
  }
  if (done) {
    return (
      <Alert tone="success" title="Check your email">
        If an account exists for {email}, we sent a link to set a new password.
      </Alert>
    );
  }
  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <Field id="email" label="Email address">
        <Input {...fieldAria("email")} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </Field>
      {error && <Alert tone="error">{error}</Alert>}
      <Button type="submit" size="lg" disabled={busy}>
        {busy ? "Sending…" : "Email me a reset link"}
      </Button>
    </form>
  );
}

/** Reads the access token Voroa Auth puts in the URL fragment after an email link. */
function useFragmentToken() {
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [linkError, setLinkError] = useState<string | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const query = new URLSearchParams(window.location.search);
    const err = params.get("error_description") ?? query.get("error_description");
    if (err) setLinkError(err.replaceAll("+", " "));
    setToken(params.get("access_token"));
    // Remove the token from the address bar and history.
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
  }, []);
  return { token, linkError };
}

export function EmailConfirmed() {
  const { token, linkError } = useFragmentToken();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!token) return;
    void post("/api/auth/session", { accessToken: token, next: "/profile" }).then(({ ok, data }) => {
      if (!ok) return setError(data.error ?? "Could not sign you in.");
      goAfterSignIn(data.redirect ?? "/profile");
    });
  }, [token]);
  if (linkError || error || token === null) {
    return (
      <Alert tone="error" title="That link didn't work">
        {linkError ?? error ?? "It may have expired or already been used."}{" "}
        <Link href="/login" className="font-medium text-accent underline">
          Sign in
        </Link>
      </Alert>
    );
  }
  return <p className="text-muted-foreground">Confirming your email and signing you in…</p>;
}

export function ResetPasswordForm() {
  const { token, linkError } = useFragmentToken();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { ok, data } = await post("/api/auth/reset", { accessToken: token, password });
    setBusy(false);
    if (!ok) return setError(data.error ?? "Could not set the password.");
    goAfterSignIn(data.redirect ?? "/dashboard");
  }
  if (token === undefined) return null;
  if (!token || linkError) {
    return (
      <Alert tone="error" title="That reset link didn't work">
        {linkError ?? "It may have expired or already been used."}{" "}
        <Link href="/forgot-password" className="font-medium text-accent underline">
          Ask for a new one
        </Link>
      </Alert>
    );
  }
  return (
    <form onSubmit={onSubmit} className="grid gap-4" noValidate>
      <Field id="password" label="New password" hint="At least 8 characters, with letters and a number.">
        <Input {...fieldAria("password", undefined, true)} type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </Field>
      {error && <Alert tone="error">{error}</Alert>}
      <Button type="submit" size="lg" disabled={busy}>
        {busy ? "Saving…" : "Set new password"}
      </Button>
    </form>
  );
}
