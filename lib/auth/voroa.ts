import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { serverEnv } from "@/lib/env.server";

/**
 * Client for Voroa Auth (the sign-in service built into Voroa Postgres). It
 * speaks the standard GoTrue API: /signup, /token, /user, /recover, /verify,
 * /authorize. LoanScope uses it only to check passwords and send emails; the
 * app keeps its own sessions (lib/auth/session.ts).
 */
export type AuthUser = { id: string; email: string; email_confirmed_at?: string | null; user_metadata?: Record<string, unknown> };

export class AuthError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  const env = serverEnv();
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (env.AUTH_API_KEY) headers.apikey = env.AUTH_API_KEY;
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  const res = await fetch(`${env.AUTH_URL}${path}`, {
    method: init.method ?? "POST",
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { message: `Auth service returned non-JSON (HTTP ${res.status})` };
  }
  if (!res.ok) {
    const message = String(data.msg ?? data.error_description ?? data.message ?? data.error ?? `Auth error ${res.status}`);
    const code = (data.error_code ?? data.code ?? data.error) as string | undefined;
    // The real reason, for the service logs (email addresses removed).
    console.error("auth_error", { path: path.split("?")[0], status: res.status, code: code ?? null, message: redactEmails(message).slice(0, 300) });
    throw new AuthError(message, res.status, code);
  }
  return data as T;
}

const redactEmails = (s: string) => s.replace(/[^\s"'<>@]+@[^\s"'<>]+/g, "<email>");

/** Create an account; Voroa Auth emails a confirmation link that returns to `redirectTo`. */
export function signUp(email: string, password: string, redirectTo: string, fullName?: string) {
  return call<AuthUser & { user?: AuthUser }>(`/signup?redirect_to=${encodeURIComponent(redirectTo)}`, {
    body: { email, password, data: fullName ? { full_name: fullName } : {} },
  });
}

/** Check an email and password. Throws AuthError (e.g. invalid login, email not confirmed). */
export function passwordLogin(email: string, password: string) {
  return call<{ access_token: string; refresh_token: string; user: AuthUser }>("/token?grant_type=password", { body: { email, password } });
}

/** Who an access token belongs to (used after email links and Google login). */
export function userFromToken(accessToken: string) {
  return call<AuthUser>("/user", { method: "GET", token: accessToken });
}

/** Send a password-reset email that returns to `redirectTo`. */
export function sendPasswordReset(email: string, redirectTo: string) {
  return call<Record<string, never>>(`/recover?redirect_to=${encodeURIComponent(redirectTo)}`, { body: { email } });
}

/** Set a new password, with the access token from a reset link. */
export function updatePassword(accessToken: string, password: string) {
  return call<AuthUser>("/user", { method: "PUT", token: accessToken, body: { password } });
}

/** Re-send the confirmation email. */
export function resendConfirmation(email: string, redirectTo: string) {
  return call<Record<string, never>>(`/resend?redirect_to=${encodeURIComponent(redirectTo)}`, { body: { type: "signup", email } });
}

/** Google login (PKCE): where to send the browser, plus the verifier to keep in a cookie. */
export function googleAuthorizeUrl(redirectTo: string) {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const url = new URL(`${serverEnv().AUTH_URL}/authorize`);
  url.searchParams.set("provider", "google");
  url.searchParams.set("redirect_to", redirectTo);
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "s256");
  return { url: url.toString(), verifier };
}

/** Finish Google login: exchange the code from the callback. */
export function exchangeCode(authCode: string, codeVerifier: string) {
  return call<{ access_token: string; user: AuthUser }>("/token?grant_type=pkce", { body: { auth_code: authCode, code_verifier: codeVerifier } });
}

/** Plain-language messages for common sign-in errors. */
export function friendlyAuthError(err: unknown): string {
  if (!(err instanceof AuthError)) {
    console.error("auth_unreachable", { err: err instanceof Error ? `${err.name}: ${redactEmails(err.message).slice(0, 200)}` : "unknown" });
    return "The sign-in service did not respond. Please try again in a minute.";
  }
  const m = err.message.toLowerCase();
  if (m.includes("not confirmed")) return "Please confirm your email first. We sent you a link when you signed up.";
  if (m.includes("invalid login") || m.includes("invalid credentials") || err.code === "invalid_credentials") return "That email and password don't match.";
  if (m.includes("already registered") || m.includes("already exists") || err.code === "user_already_exists") return "An account with this email already exists. Sign in instead.";
  if (m.includes("weak") || m.includes("password should")) return "Choose a stronger password: at least 8 characters.";
  if (err.status === 429 || m.includes("rate limit") || m.includes("security purposes")) return "Too many attempts. Please wait a minute and try again.";
  if (m.includes("validate email") || err.code === "email_address_invalid") return "Enter a valid email address.";
  // The auth service could not send the confirmation or reset email (for example its
  // test sender only reaches the hosting workspace's members, or the mail server failed).
  if (m.includes("not authorized") || err.code === "email_address_not_authorized" || m.includes("sending") || m.includes("smtp") || m.includes("mail")) {
    return "We couldn't send an email to this address right now, so the account wasn't created. Please try again later.";
  }
  if (m.includes("signups not allowed") || (m.includes("signup") && m.includes("disabled")) || err.code === "signup_disabled") return "New sign-ups are closed right now.";
  if (m.includes("expired") || m.includes("invalid")) return "That link has expired or was already used. Please try again.";
  return "Something went wrong. Please try again.";
}
