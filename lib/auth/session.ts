import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { sql, sqlOne } from "@/lib/db";
import type { Profile } from "@/lib/db/types";
import { writeAudit } from "@/lib/audit";
import { REFERRAL_CODE, REFERRAL_COOKIE } from "@/lib/referrals";
import { isBootstrapAdmin } from "./admin-emails";

export const SESSION_COOKIE = "ls_session";
const SESSION_DAYS = 30;

const hash = (s: string) => createHash("sha256").update(s).digest("hex");

async function clientInfo() {
  const h = await headers();
  const ip = (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "").trim() || null;
  return { ip, userAgent: h.get("user-agent")?.slice(0, 300) ?? null };
}

/**
 * The owner's first admin (ADMIN_EMAILS on the server): no terminal needed.
 * Checked at sign-in and when opening the admin area, so it also works for an
 * account that was already signed in when the setting was added. Returns true
 * if the account is (now) an admin through this setting.
 */
export async function ensureBootstrapAdmin(user: { id: string; email: string }): Promise<boolean> {
  if (!isBootstrapAdmin(user.email)) return false;
  const promoted = await sqlOne<{ id: string }>("update public.profiles set role = 'admin' where id = $1 and role <> 'admin' returning id", [user.id]);
  if (promoted) await writeAudit({ actorId: user.id, action: "profile.role_changed", entity: "profile", entityId: user.id, diff: { to: "admin", via: "ADMIN_EMAILS" } });
  return true;
}

/**
 * Start a session for a Voroa Auth user: make sure the profile exists, store a
 * hashed secret, and set an http-only cookie "<session id>.<secret>".
 */
export async function createSession(user: { id: string; email: string; fullName?: string | null }) {
  const created = await sqlOne<{ inserted: boolean }>(
    `insert into public.profiles (id, email, full_name) values ($1, lower($2), nullif($3, ''))
     on conflict (id) do update set email = excluded.email
     returning (xmax = 0) as inserted`,
    [user.id, user.email, user.fullName ?? ""],
  );
  await ensureBootstrapAdmin(user);
  const jar = await cookies();
  // A new account that arrived through someone's referral link (/r/<code>).
  const ref = jar.get(REFERRAL_COOKIE)?.value;
  if (ref) {
    if (created?.inserted && REFERRAL_CODE.test(ref)) {
      await sql(
        `update public.profiles set referred_by = r.id from public.profiles r
          where profiles.id = $1 and profiles.referred_by is null and r.referral_code = lower($2) and r.id <> $1`,
        [user.id, ref],
      );
    }
    jar.delete(REFERRAL_COOKIE);
  }
  const secret = randomBytes(32).toString("base64url");
  const { ip, userAgent } = await clientInfo();
  const row = await sqlOne<{ id: string }>(
    `insert into public.sessions (user_id, secret_hash, user_agent, ip, expires_at)
     values ($1, $2, $3, $4::inet, now() + make_interval(days => $5)) returning id`,
    [user.id, hash(secret), userAgent, ip, SESSION_DAYS],
  );
  jar.set(SESSION_COOKIE, `${row!.id}.${secret}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

/**
 * The current session and the signed-in user's profile, in one query (each
 * database round-trip adds latency on a hosted database). Cached per request.
 */
const loadSession = cache(async (): Promise<{ sessionId: string; userId: string; profile: Profile } | null> => {
  const raw = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!raw || !/^[0-9a-f-]{36}\.[A-Za-z0-9_-]{20,}$/.test(raw)) return null;
  const [id, secret] = raw.split(".") as [string, string];
  const row = await sqlOne<{ id: string; user_id: string; stale: boolean; profile: Profile }>(
    `select s.id, s.user_id, s.last_active_at < now() - interval '5 minutes' as stale, to_jsonb(p) as profile
       from public.sessions s join public.profiles p on p.id = s.user_id
      where s.id = $1 and s.secret_hash = $2 and s.revoked_at is null and s.expires_at > now()`,
    [id, hash(secret)],
  );
  if (!row) return null;
  // Touch at most every 5 minutes, without making the page wait for it.
  if (row.stale) sql("update public.sessions set last_active_at = now() where id = $1", [row.id]).catch(() => {});
  return { sessionId: row.id, userId: row.user_id, profile: row.profile };
});

/** The current session id and user, or null. */
export const getSession = cache(async () => {
  const s = await loadSession();
  return s ? { sessionId: s.sessionId, userId: s.userId } : null;
});

/** The signed-in user's profile, or null. */
export const getMyProfile = cache(async (): Promise<Profile | null> => (await loadSession())?.profile ?? null);

/** Kept for existing callers: the signed-in user ({ id, email }) or null. */
export const getCurrentUser = cache(async () => {
  const profile = await getMyProfile();
  return profile ? { id: profile.id, email: profile.email } : null;
});

/** Like getCurrentUser, but sends signed-out visitors to /login. */
export async function requireUser(nextPath: string) {
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  return user;
}

export async function endSession() {
  const session = await getSession();
  if (session) await sql("update public.sessions set revoked_at = now() where id = $1", [session.sessionId]);
  (await cookies()).delete(SESSION_COOKIE);
}

export async function endAllSessions(userId: string) {
  await sql("update public.sessions set revoked_at = now() where user_id = $1 and revoked_at is null", [userId]);
  (await cookies()).delete(SESSION_COOKIE);
}

export type SessionInfo = { id: string; created_at: string; last_active_at: string; user_agent: string | null; ip: string | null };

export async function listSessions(userId: string): Promise<SessionInfo[]> {
  return sql<SessionInfo>(
    `select id, created_at, last_active_at, user_agent, host(ip) as ip from public.sessions
     where user_id = $1 and revoked_at is null and expires_at > now() order by last_active_at desc`,
    [userId],
  );
}

export async function revokeSession(userId: string, sessionId: string): Promise<boolean> {
  const rows = await sql("update public.sessions set revoked_at = now() where id = $1 and user_id = $2 and revoked_at is null returning id", [sessionId, userId]);
  return rows.length > 0;
}
