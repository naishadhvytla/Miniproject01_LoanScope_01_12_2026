"use client";

import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Props = {
  /** API route to call. */
  action: string;
  method?: "POST" | "PATCH" | "DELETE";
  /** Send the form as multipart (for file uploads) instead of JSON. */
  multipart?: boolean;
  /** Checkbox names sent as true/false. */
  booleans?: string[];
  /** Number fields; empty means null. */
  numbers?: string[];
  /** Extra values sent with the form (for example which button was pressed). */
  extra?: Record<string, string>;
  submitLabel: string;
  busyLabel?: string;
  successText?: string;
  /** Ask before sending (for destructive actions). */
  confirmText?: string;
  /** Go here after success instead of refreshing. */
  redirectTo?: string;
  reset?: boolean;
  variant?: "primary" | "secondary" | "ghost";
  className?: string;
  children?: ReactNode;
};

/** A small form that calls an admin API route and refreshes the page. */
export function ApiForm({
  action, method = "POST", multipart, booleans = [], numbers = [], extra, submitLabel, busyLabel, successText,
  confirmText, redirectTo, reset, variant = "primary", className, children,
}: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (confirmText && !window.confirm(confirmText)) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    for (const [k, v] of Object.entries(extra ?? {})) data.set(k, v);
    let body: BodyInit | undefined;
    const headers: HeadersInit = {};
    if (method !== "DELETE") {
      if (multipart) body = data;
      else {
        const json: Record<string, unknown> = {};
        for (const [k, v] of data.entries()) if (typeof v === "string") json[k] = numbers.includes(k) ? (v.trim() === "" ? null : Number(v)) : v;
        for (const k of booleans) json[k] = data.get(k) === "on" || data.get(k) === "true";
        body = JSON.stringify(json);
        headers["content-type"] = "application/json";
      }
    }
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      const res = await fetch(action, { method, body, headers });
      const out = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(out.error ?? "Something went wrong.");
        return;
      }
      setDone(true);
      if (reset) form.reset();
      if (redirectTo) router.push(redirectTo);
      router.refresh();
    } catch {
      setError("Network error. Check your connection.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className={cn("grid gap-4", className)} noValidate>
      {children}
      <div>
        <Button type="submit" variant={variant} disabled={busy}>
          {busy ? (busyLabel ?? "Saving…") : submitLabel}
        </Button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {done && successText && <Alert tone="success">{successText}</Alert>}
    </form>
  );
}
