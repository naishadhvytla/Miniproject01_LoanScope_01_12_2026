import "server-only";
import pg from "pg";
import { serverEnv } from "@/lib/env.server";

// Numeric columns come back as strings by default; money and rates fit in a JS number.
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v)));
// int8 (count(*)) as number.
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v)));
// Dates (no time) stay as "YYYY-MM-DD" strings.
pg.types.setTypeParser(1082, (v) => v);
// Timestamps as ISO strings (the app compares, sorts and serialises them as text).
const isoTimestamp = (v: string) => (v === null ? null : new Date(v).toISOString());
pg.types.setTypeParser(1184, isoTimestamp);
pg.types.setTypeParser(1114, (v) => (v === null ? null : new Date(`${v}Z`).toISOString()));

const globalForPg = globalThis as unknown as { loanscopePool?: pg.Pool };

/** One pool per server process (kept small: a free Voroa database has few connections). */
export function pool(): pg.Pool {
  if (!globalForPg.loanscopePool) {
    const env = serverEnv();
    const local = /localhost|127\.0\.0\.1/.test(env.DATABASE_URL);
    const mode = env.DATABASE_SSL ?? (local ? "off" : "no-verify");
    globalForPg.loanscopePool = new pg.Pool({
      connectionString: env.DATABASE_URL.replace(/[?&]sslmode=[^&]*/, ""),
      ssl: mode === "off" ? undefined : { rejectUnauthorized: mode === "verify" },
      max: Number(process.env.DATABASE_POOL_MAX ?? 5),
      // Opening a TLS connection to a hosted database takes several round-trips;
      // keep idle connections for 10 minutes so the next visitor does not pay for it.
      idleTimeoutMillis: 10 * 60_000,
      keepAlive: true,
      connectionTimeoutMillis: 15_000,
    });
    // A dropped idle connection (database restart, network blip) must not crash the server.
    globalForPg.loanscopePool.on("error", (err) => console.error("db_pool_error", err.message));
  }
  return globalForPg.loanscopePool;
}

// DB_SLOW_MS=200 logs queries slower than 200 ms (the SQL text only, never the values).
// DB_TRACE=1 logs every query with its time (local profiling only).
const slowMs = Number(process.env.DB_SLOW_MS ?? 0);
const trace = process.env.DB_TRACE === "1";

/** Run one parameterised query and return its rows. Never interpolate values into SQL. */
export async function sql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const started = slowMs || trace ? performance.now() : 0;
  const res = await pool().query(text, params as never[]);
  if (slowMs || trace) {
    const ms = performance.now() - started;
    if (trace || ms >= slowMs) console.warn(trace ? "db_query" : "db_slow_query", { ms: Math.round(ms * 10) / 10, sql: text.replace(/\s+/g, " ").slice(0, 160) });
  }
  return res.rows as T[];
}

/** First row or null. */
export async function sqlOne<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await sql<T>(text, params);
  return rows[0] ?? null;
}

export type Tx = { query: <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]> };

/**
 * Run work in a transaction. `actorId` is recorded by database triggers that
 * write history (for example application status changes).
 */
export async function transaction<T>(work: (tx: Tx) => Promise<T>, actorId?: string | null): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query("begin");
    if (actorId) await client.query("select set_config('app.actor_id', $1, true)", [actorId]);
    const tx: Tx = { query: async (text, params = []) => (await client.query(text, params as never[])).rows };
    const result = await work(tx);
    await client.query("commit");
    return result;
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Postgres error code (e.g. 23514 check violation, 23505 unique) or null. */
export function pgCode(err: unknown): string | null {
  return typeof err === "object" && err !== null && "code" in err ? String((err as { code: unknown }).code) : null;
}
