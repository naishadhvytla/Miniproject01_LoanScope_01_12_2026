import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { ensureBootstrapAdmin, getCurrentUser } from "@/lib/auth/session";
import { productRulesSchema } from "@/lib/catalogue/rules";
import { sql, sqlOne, transaction } from "@/lib/db";
import { productToMarkdown, slugify } from "@/lib/kb/chunk";
import { indexKbDocument } from "@/lib/kb/server";
import { notify } from "@/lib/notifications/server";
import { buildInsights } from "@/lib/reports/extract/insights";
import type { Features } from "@/lib/reports/extract/types";
import { manualFeatures, manualFiguresSchema } from "@/lib/reports/manual";

export class AdminError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export type Staff = { id: string; role: "loan_officer" | "admin" };

/** API guard: signed-in loan officer or admin (admin only when asked). */
export async function staffFromRequest({ adminOnly = false } = {}): Promise<Staff | NextResponse> {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const row = await sqlOne<{ role: string }>("select role from public.profiles where id = $1", [user.id]);
  const role = (await ensureBootstrapAdmin(user)) ? "admin" : row?.role;
  const ok = adminOnly ? role === "admin" : role === "admin" || role === "loan_officer";
  if (!ok) return NextResponse.json({ error: adminOnly ? "Only admins can do this." : "Only staff can do this." }, { status: 403 });
  return { id: user.id, role: role as Staff["role"] };
}

export function adminErrorResponse(err: unknown, what: string) {
  if (err instanceof AdminError) return NextResponse.json({ error: err.message }, { status: err.status });
  if (err instanceof z.ZodError) return NextResponse.json({ error: err.issues[0]?.message ?? "Check the form." }, { status: 400 });
  console.error(`${what}_failed`, err instanceof Error ? err.message : err);
  return NextResponse.json({ error: "Something went wrong. Try again." }, { status: 500 });
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/* ---------------------------------------------------------------- Reports */

export const reportReviewSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("accept"),
    credit_score: z.coerce.number().int().min(300).max(900).nullable().optional(),
    report_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the report date."),
    notes: z.string().trim().min(5, "Write a short note on what you checked.").max(1000),
    /** Figures typed from the PDF when the automatic reading got nothing usable. */
    manual: manualFiguresSchema.optional(),
  }),
  z.object({ action: z.literal("reject"), notes: z.string().trim().min(5, "Write a short reason the customer will see.").max(1000) }),
]);

/** Statuses an officer can decide on: waiting for review, or stuck while being read. */
const REVIEWABLE = new Set(["needs_review", "processing", "uploaded"]);
/** A report still "processing" after this long was interrupted (normal reading takes seconds to two minutes). */
export const STALLED_MINUTES = 8;

/** Whether the stored reading has enough data for eligibility (otherwise the officer enters the figures). */
export function needsManualFigures(data: { derived_features: Record<string, unknown> | null } | null): boolean {
  const f = data?.derived_features ?? {};
  return !data || typeof f.total_accounts !== "number";
}

/** An officer resolves a report the pipeline could not verify on its own. */
export async function reviewReport(staffId: string, reportId: string, input: z.infer<typeof reportReviewSchema>) {
  const result = await transaction(async (tx) => {
    const [r] = await tx.query<{ user_id: string; status: string; credit_score: number | null; stalled: boolean }>(
      `select user_id, status, credit_score, updated_at < now() - make_interval(mins => $2) as stalled
         from public.credit_reports where id = $1 for update`,
      [reportId, STALLED_MINUTES],
    );
    if (!r) throw new AdminError("Report not found.", 404);
    if (!REVIEWABLE.has(r.status)) throw new AdminError("This report has already been reviewed.", 409);
    if (r.status !== "needs_review" && !r.stalled) throw new AdminError("This report is still being read. Try again in a few minutes.", 409);
    if (input.action === "reject") {
      await tx.query(
        `update public.credit_reports set status = 'rejected', error = 'rejected_by_review', reviewed_by = $2, reviewed_at = now(), review_notes = $3 where id = $1`,
        [reportId, staffId, input.notes],
      );
      await tx.query("delete from public.report_files where report_id = $1", [reportId]);
      return { status: "rejected" as const, userId: r.user_id, overrides: [] as string[] };
    }
    const reportDate = new Date(`${input.report_date}T00:00:00+05:30`);
    if (Number.isNaN(reportDate.getTime()) || reportDate.getTime() > Date.now()) throw new AdminError("The report date cannot be in the future.");
    const expires = new Date(reportDate.getTime() + 90 * 86_400_000);
    const status = expires.getTime() > Date.now() ? "analysed" : "expired";
    const score = input.credit_score ?? r.credit_score;
    const [data] = await tx.query<{ derived_features: Record<string, unknown> | null }>("select derived_features from public.credit_report_data where report_id = $1", [reportId]);
    if (needsManualFigures(data ?? null) && !input.manual) {
      throw new AdminError("The report could not be read automatically: enter its key figures before accepting.");
    }
    await tx.query(
      `update public.credit_reports set status = $2, report_date = $3, expires_at = $4, credit_score = $5,
         reviewed_by = $6, reviewed_at = now(), review_notes = $7, error = null,
         bureau = coalesce($8, bureau) where id = $1`,
      [reportId, status, input.report_date, `${expires.toISOString().slice(0, 10)}T23:59:59+05:30`, score, staffId, input.notes, input.manual?.bureau ?? null],
    );
    const overrides: Record<string, unknown> = { report_date: input.report_date };
    if (input.credit_score != null && input.credit_score !== r.credit_score) overrides.credit_score = input.credit_score;
    if (input.manual) {
      // The officer's figures replace the (missing or unusable) automatic reading.
      const features = manualFeatures(input.manual, score ?? null);
      const extracted = { bureau: input.manual.bureau, report_date: input.report_date, credit_score: score ?? null, addresses: [], accounts: [], enquiries: [], entered_by_officer: true };
      overrides.manual = input.manual;
      await tx.query(
        `insert into public.credit_report_data (report_id, extracted, derived_features, field_confidence, insights, parser_version, overrides)
         values ($1, $2, $3, '{}'::jsonb, $4, 'manual', $5)
         on conflict (report_id) do update set derived_features = excluded.derived_features, insights = excluded.insights,
           extracted = case when public.credit_report_data.extracted ? 'accounts' and jsonb_array_length(public.credit_report_data.extracted -> 'accounts') > 0
                            then public.credit_report_data.extracted else excluded.extracted end,
           overrides = public.credit_report_data.overrides || excluded.overrides`,
        [reportId, JSON.stringify(extracted), JSON.stringify(features), JSON.stringify(buildInsights(features as unknown as Features)), JSON.stringify(overrides)],
      );
      await tx.query("update public.profiles set existing_emis = $2 where id = $1 and not existing_emis_overridden", [r.user_id, Math.round(input.manual.total_existing_emi)]);
    } else {
      await tx.query("update public.credit_report_data set overrides = overrides || $2::jsonb where report_id = $1", [reportId, JSON.stringify(overrides)]);
    }
    return { status, userId: r.user_id, overrides: Object.keys(overrides) };
  }, staffId);

  // After commit, so email and push go out only for a saved decision.
  const link = `/credit-report/${reportId}`;
  const dedupeKey = `report_review:${reportId}`;
  if (result.status === "rejected") {
    await notify(result.userId, { type: "credit_report.rejected", title: "We could not accept your credit report", body: `Our team reviewed it: ${input.notes}`, link, dedupeKey, email: true });
  } else {
    const ok = result.status === "analysed";
    await notify(result.userId, {
      type: `credit_report.${result.status}`,
      title: ok ? "Your credit report is verified" : "Your credit report is verified but too old",
      body: ok ? "Our team checked it. You can now check your loan eligibility." : "Reports older than 90 days cannot be used for eligibility. Upload a newer one.",
      link, dedupeKey, email: true,
    });
  }
  return result;
}

/* ---------------------------------------------------------------- Support */

export const ticketReplySchema = z.object({
  reply: z.string().trim().min(5, "Write a reply of at least 5 characters.").max(4000),
  status: z.enum(["in_progress", "resolved", "closed"]).default("resolved"),
});

export async function replyToTicket(staffId: string, ticketId: string, input: z.infer<typeof ticketReplySchema>) {
  const row = await sqlOne<{ user_id: string; subject: string }>(
    `update public.support_tickets set reply = $2, replied_at = now(), status = $3, assigned_to = $4
      where id = $1 returning user_id, subject`,
    [ticketId, input.reply, input.status, staffId],
  );
  if (!row) throw new AdminError("Ticket not found.", 404);
  await notify(row.user_id, {
    type: "support.reply", title: `Reply from a loan officer: ${row.subject}`.slice(0, 200), body: input.reply,
    link: "/notifications", email: true,
  });
  return row;
}

/* --------------------------------------------------------------- Products */

export const productUpdateSchema = z.object({
  description: z.string().trim().min(10, "The description is too short.").max(600),
  active: z.boolean(),
  rules: z.string().max(20_000),
});

export async function updateProduct(slug: string, input: z.infer<typeof productUpdateSchema>) {
  const product = await sqlOne<{ id: string; kind: string; name: string; content: Record<string, unknown>; category: string }>(
    `select p.id, p.kind, p.name, p.content, c.slug as category from public.loan_products p
       join public.loan_categories c on c.id = p.category_id where p.slug = $1`,
    [slug],
  );
  if (!product) throw new AdminError("Product not found.", 404);
  let parsed: unknown;
  try {
    parsed = JSON.parse(input.rules);
  } catch {
    throw new AdminError("The rules are not valid JSON.");
  }
  let rules: Record<string, unknown>;
  if (product.kind === "product") {
    const result = productRulesSchema.safeParse(parsed);
    if (!result.success) {
      const issue = result.error.issues[0]!;
      throw new AdminError(`Rules: ${issue.path.join(".") || "document"}: ${issue.message}`);
    }
    rules = result.data;
  } else {
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new AdminError("Rules must be a JSON object.");
    rules = parsed as Record<string, unknown>;
  }
  await sql("update public.loan_products set description = $2, active = $3, rules = $4 where id = $1", [
    product.id, input.description, input.active, JSON.stringify(rules),
  ]);
  // Keep the assistant's knowledge base in step with the catalogue.
  const kbSlug = `product-${slug}`;
  if (input.active) {
    await indexKbDocument({
      slug: kbSlug, sourceType: "product_page", url: `/loans/${product.category}/${slug}`,
      markdown: productToMarkdown({ slug, name: product.name, description: input.description, content: product.content }),
    });
  } else {
    await sql("delete from public.kb_documents where slug = $1", [kbSlug]);
  }
  return { category: product.category };
}

/* --------------------------------------------------------- Knowledge base */

export const kbAddSchema = z.object({
  title: z.string().trim().min(3, "Give the document a title.").max(150),
  text: z.string().trim().min(40, "Paste at least a few sentences.").max(200_000),
  sourceType: z.enum(["markdown", "pdf", "faq"]),
});

export async function addKnowledgeDocument(adminId: string, input: z.infer<typeof kbAddSchema>) {
  const base = slugify(input.title).slice(0, 60) || "document";
  const slug = `admin-${base}-${crypto.randomUUID().slice(0, 8)}`;
  const markdown = /^#\s/m.test(input.text) ? input.text : `# ${input.title}\n\n${input.text}`;
  await indexKbDocument({ slug, sourceType: input.sourceType, markdown, title: input.title, createdBy: adminId });
  const doc = await sqlOne<{ id: string; chunks: number }>(
    "select d.id, (select count(*)::int from public.kb_chunks where document_id = d.id) as chunks from public.kb_documents d where slug = $1",
    [slug],
  );
  return { id: doc!.id, slug, chunks: doc!.chunks };
}

/** Only documents added in the portal can be deleted; the seeded ones come back on deploy. */
export async function deleteKnowledgeDocument(id: string) {
  const row = await sqlOne<{ title: string }>("delete from public.kb_documents where id = $1 and created_by is not null returning title", [id]);
  if (!row) throw new AdminError("Only documents added in the portal can be deleted.", 404);
  return row;
}

/* ------------------------------------------------------------------ Users */

export const ROLES = ["customer", "loan_officer", "admin"] as const;
export const roleSchema = z.object({ role: z.enum(ROLES) });

export async function setRole(adminId: string, userId: string, role: (typeof ROLES)[number]) {
  if (adminId === userId) throw new AdminError("You cannot change your own role. Ask another admin.", 409);
  return transaction(async (tx) => {
    const [before] = await tx.query<{ role: string }>("select role from public.profiles where id = $1 for update", [userId]);
    if (!before) throw new AdminError("User not found.", 404);
    if (before.role === "admin" && role !== "admin") {
      const [admins] = await tx.query<{ n: number }>("select count(*)::int as n from public.profiles where role = 'admin'");
      if ((admins?.n ?? 0) <= 1) throw new AdminError("There must be at least one admin.", 409);
    }
    await tx.query("update public.profiles set role = $2 where id = $1", [userId, role]);
    // Sign the user out everywhere so the new role applies at once.
    if (before.role !== role) await tx.query("update public.sessions set revoked_at = now() where user_id = $1 and revoked_at is null", [userId]);
    return { from: before.role, to: role };
  }, adminId);
}
