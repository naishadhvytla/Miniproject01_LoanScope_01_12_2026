/**
 * Give a signed-up user a role (the first admin has to be made this way).
 *   npm run user:role -- you@example.com admin
 * Roles: customer, loan_officer, admin. Uses DATABASE_URL (from .env.local or
 * the environment): for Voroa, the connection URL on the database's Connect tab.
 */
import pg from "pg";

const [email, role] = process.argv.slice(2);
const ROLES = ["customer", "loan_officer", "admin"];
if (!email || !ROLES.includes(role)) {
  console.error("Usage: npm run user:role -- <email> <customer|loan_officer|admin>");
  process.exit(1);
}
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}
const local = /localhost|127\.0\.0\.1/.test(url);
const client = new pg.Client({ connectionString: url.replace(/[?&]sslmode=[^&]*/, ""), ssl: local ? undefined : { rejectUnauthorized: false } });
await client.connect();
try {
  const { rows } = await client.query("update public.profiles set role = $2 where email = lower($1) returning id", [email, role]);
  if (rows.length === 0) {
    console.error(`No account for ${email}. Sign up on the site first, then run this again.`);
    process.exitCode = 1;
  } else {
    await client.query("update public.sessions set revoked_at = now() where user_id = $1 and revoked_at is null", [rows[0].id]);
    await client.query("insert into public.audit_logs (action, entity, entity_id, diff) values ('profile.role_changed', 'profile', $1, $2)", [rows[0].id, JSON.stringify({ to: role, via: "script" })]);
    console.log(`${email} is now ${role}. Sign in again to use it.`);
  }
} finally {
  await client.end();
}
