#!/usr/bin/env node
/**
 * Applies db/migrations/*.sql in order (each in its own transaction, recorded
 * in app.schema_migrations), then loads the loan catalogue from db/seed.sql
 * and the assistant's knowledge base (idempotent: insert or update). Safe to run on every deploy; Voroa runs it
 * as the pre-deploy command.
 *
 *   node scripts/migrate.mjs            migrations + catalogue
 *   node scripts/migrate.mjs --no-seed  migrations only
 *   node scripts/migrate.mjs --seed-only
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { loadKnowledgeBase } from "./kb-loader.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));

function connectionConfig() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is not set.");
    process.exit(1);
  }
  const mode = (process.env.DATABASE_SSL ?? "").toLowerCase();
  if (mode === "off" || /localhost|127\.0\.0\.1/.test(url)) return { connectionString: url };
  // Managed Postgres uses TLS. "no-verify" accepts the provider's certificate chain.
  return { connectionString: url.replace(/[?&]sslmode=[^&]*/, ""), ssl: mode === "verify" ? { rejectUnauthorized: true } : { rejectUnauthorized: false } };
}

const client = new pg.Client(connectionConfig());
await client.connect();
try {
  await client.query("select pg_advisory_lock(727001)");
  await client.query("create schema if not exists app");
  await client.query("create table if not exists app.schema_migrations (version text primary key, applied_at timestamptz not null default now())");

  if (!args.has("--seed-only")) {
    const done = new Set((await client.query("select version from app.schema_migrations")).rows.map((r) => r.version));
    const files = readdirSync(join(root, "db/migrations")).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files) {
      const version = file.replace(/\.sql$/, "");
      if (done.has(version)) continue;
      const sql = readFileSync(join(root, "db/migrations", file), "utf8");
      process.stdout.write(`applying ${file} ... `);
      try {
        await client.query("begin");
        await client.query(sql);
        await client.query("insert into app.schema_migrations (version) values ($1)", [version]);
        await client.query("commit");
        console.log("ok");
      } catch (err) {
        await client.query("rollback");
        console.log("FAILED");
        throw err;
      }
    }
  }

  if (!args.has("--no-seed")) {
    process.stdout.write("loading loan catalogue ... ");
    await client.query(readFileSync(join(root, "db/seed.sql"), "utf8"));
    const { rows } = await client.query("select count(*)::int as n from public.loan_products");
    console.log(`ok (${rows[0].n} products)`);
    process.stdout.write("loading assistant knowledge base ... ");
    const kb = await loadKnowledgeBase(client, root);
    console.log(`ok (${kb.docs} documents, ${kb.chunks} chunks, ${kb.changed} updated)`);
  }
} finally {
  await client.query("select pg_advisory_unlock(727001)").catch(() => {});
  await client.end();
}
