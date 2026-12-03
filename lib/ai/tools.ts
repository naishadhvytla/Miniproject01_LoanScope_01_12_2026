import "server-only";
import { z } from "zod";
import type { ToolSpec } from "@/lib/ai/llm";
import { maskPii } from "@/lib/ai/guardrails";
import { sql, sqlOne } from "@/lib/db";
import { loanTotals } from "@/lib/finance/emi";
import { safeLoan } from "@/lib/finance/safe-loan";
import { searchKb } from "@/lib/kb/search";
import { EW_FACTOR_LABELS } from "@/lib/ml/early-warning";
import { notify } from "@/lib/notifications/server";

/**
 * Server-side tools for the assistant (PRD §11). Personal tools only ever
 * read the signed-in user's own rows: the user id comes from the session,
 * never from the model. Inputs are validated with Zod; results are small JSON.
 */
export type ToolContext = { userId: string | null; conversation: { role: string; content: string }[]; sources: Source[] };
export type Source = { title: string; url: string | null };

type Tool = { spec: ToolSpec; personal: boolean; schema: z.ZodType; run: (input: never, ctx: ToolContext) => Promise<unknown> };

const ref = z.object({ reference_no: z.string().regex(/^LS-\d{4}-\d{6}$/).optional() });
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const refProp = { reference_no: { type: "string", description: "Application reference like LS-2026-000123. Omit for the latest." } };

const r0 = (n: number) => Math.round(n);

async function latestApplication(userId: string, referenceNo?: string) {
  return sqlOne<{ id: string; reference_no: string; status: string; amount: number; tenure_months: number; emi: number; rate: number; decision_reason: string | null; product: string; assessment_id: string | null }>(
    `select a.id, a.reference_no, a.status, a.amount, a.tenure_months, a.emi, a.rate, a.decision_reason, p.name as product, a.assessment_id
       from public.loan_applications a join public.loan_products p on p.id = a.product_id
      where a.user_id = $1 and ($2::text is null or a.reference_no = $2) order by a.created_at desc limit 1`,
    [userId, referenceNo ?? null],
  );
}

const TOOLS: Record<string, Tool> = {
  calculate_emi: {
    personal: false,
    spec: {
      name: "calculate_emi",
      description: "Exact EMI, total interest and total payable for a reducing-balance loan.",
      parameters: obj(
        { principal: { type: "number", description: "Loan amount in rupees" }, annual_rate: { type: "number", description: "Yearly interest rate in %" }, months: { type: "integer" } },
        ["principal", "annual_rate", "months"],
      ),
    },
    schema: z.object({ principal: z.number().positive().max(1e10), annual_rate: z.number().positive().max(60), months: z.number().int().min(1).max(480) }),
    run: async (i: { principal: number; annual_rate: number; months: number }) => {
      const t = loanTotals(i.principal, i.annual_rate, i.months);
      return { emi: r0(t.emi), total_interest: r0(t.totalInterest), total_payable: r0(t.totalPayable) };
    },
  },

  estimate_safe_loan: {
    personal: false,
    spec: {
      name: "estimate_safe_loan",
      description: "Largest comfortable loan for an income, keeping total EMIs within a safe share of income (FOIR) and leaving a buffer.",
      parameters: obj(
        {
          monthly_income: { type: "number" },
          monthly_expenses: { type: "number", description: "Living costs excluding EMIs; 0 if unknown" },
          existing_emis: { type: "number" },
          annual_rate: { type: "number" },
          months: { type: "integer" },
        },
        ["monthly_income", "annual_rate", "months"],
      ),
    },
    schema: z.object({
      monthly_income: z.number().positive().max(1e8),
      monthly_expenses: z.number().min(0).max(1e8).default(0),
      existing_emis: z.number().min(0).max(1e8).default(0),
      annual_rate: z.number().positive().max(60),
      months: z.number().int().min(1).max(480),
    }),
    run: async (i: { monthly_income: number; monthly_expenses: number; existing_emis: number; annual_rate: number; months: number }) => {
      const r = safeLoan({ monthlyIncome: i.monthly_income, otherIncome: 0, monthlyExpenses: i.monthly_expenses, existingEmis: i.existing_emis, annualRatePct: i.annual_rate, months: i.months, targetFoir: 0.4 });
      return { safe_emi: r0(r.safeEmi), safe_amount: r0(r.safeAmount), limited_by: r.limitedBy, current_foir_pct: Math.round(r.currentFoir * 100) };
    },
  },

  compare_products: {
    personal: false,
    spec: {
      name: "compare_products",
      description: "LoanScope's loan products with rate range, amount, tenure, fee and minimum score. Filter by category (personal, business, home, other) or a word in the name.",
      parameters: obj({ category: { type: "string" }, query: { type: "string" } }),
    },
    schema: z.object({ category: z.string().max(40).optional(), query: z.string().max(60).optional() }),
    run: async (i: { category?: string; query?: string }) => {
      const rows = await sql<{ name: string; slug: string; category: string; rules: Record<string, number | null | boolean | string> }>(
        `select p.name, p.slug, c.slug as category, p.rules from public.loan_products p join public.loan_categories c on c.id = p.category_id
          where p.active and p.kind = 'product'
            and ($1::text is null or c.slug ilike '%' || $1 || '%')
            and ($2::text is null or p.name ilike '%' || $2 || '%')
          order by c.sort_order, p.sort_order limit 12`,
        [i.category ?? null, i.query ?? null],
      );
      return rows.map((p) => ({
        name: p.name,
        url: `/loans/${p.category}/${p.slug}`,
        rate_pct: `${p.rules.base_rate_min}–${p.rules.base_rate_max}`,
        amount: `₹${Number(p.rules.min_amount).toLocaleString("en-IN")}–₹${Number(p.rules.max_amount).toLocaleString("en-IN")}`,
        tenure_months: `${p.rules.min_tenure_months}–${p.rules.max_tenure_months}`,
        processing_fee_pct: p.rules.processing_fee_pct,
        min_credit_score: p.rules.min_credit_score,
        secured: p.rules.secured,
      }));
    },
  },

  search_knowledge_base: {
    personal: false,
    spec: { name: "search_knowledge_base", description: "Search LoanScope's guides, RBI fair-practice summary, glossary and product pages.", parameters: obj({ query: { type: "string" } }, ["query"]) },
    schema: z.object({ query: z.string().min(2).max(200) }),
    run: async (i: { query: string }, ctx) => {
      const hits = await searchKb(i.query, 4);
      return hits.map((h) => {
        let n = ctx.sources.findIndex((s) => s.title === h.title);
        if (n < 0) n = ctx.sources.push({ title: h.title, url: h.url }) - 1;
        return { source: n + 1, title: h.title, text: h.content.slice(0, 1200) };
      });
    },
  },

  get_my_eligibility: {
    personal: true,
    spec: { name: "get_my_eligibility", description: "The user's latest eligibility results: eligible products with approval chance, safe amount and rate, and the reasons for products they failed.", parameters: obj({}) },
    schema: z.object({}),
    run: async (_i: never, ctx) => {
      const rows = await sql<{ product: string; status: string; failed_rules: { message?: string }[]; approval_prob: number | null; max_safe_amount: number | null; predicted_rate: number | null }>(
        `select distinct on (a.product_id) p.name as product, a.status, a.failed_rules, pr.approval_prob, pr.max_safe_amount, pr.predicted_rate
           from public.eligibility_assessments a join public.loan_products p on p.id = a.product_id
           left join public.predictions pr on pr.assessment_id = a.id
          where a.user_id = $1 and a.expires_at > now() order by a.product_id, a.created_at desc`,
        [ctx.userId],
      );
      if (rows.length === 0) return { note: "No eligibility results yet. The user should upload a credit report and complete their profile at /eligibility." };
      const eligible = rows.filter((r) => r.status === "eligible").sort((a, b) => Number(b.approval_prob) - Number(a.approval_prob));
      return {
        checked: rows.length,
        eligible: eligible.slice(0, 8).map((r) => ({ product: r.product, approval_pct: Math.round(Number(r.approval_prob) * 100), safe_amount: r0(Number(r.max_safe_amount)), rate_pct: Number(r.predicted_rate) })),
        not_eligible_examples: rows.filter((r) => r.status !== "eligible").slice(0, 4).map((r) => ({ product: r.product, reasons: (r.failed_rules ?? []).map((f) => f.message).filter(Boolean).slice(0, 2) })),
      };
    },
  },

  get_my_credit_summary: {
    personal: true,
    spec: { name: "get_my_credit_summary", description: "Summary of the user's latest credit report: score, validity, key factors and improvement plan.", parameters: obj({}) },
    schema: z.object({}),
    run: async (_i: never, ctx) => {
      const r = await sqlOne<{ status: string; bureau: string | null; credit_score: number | null; report_date: string | null; expires_at: string | null; insights: { factors?: { title: string; status: string; value?: string }[]; improvement_plan?: { action: string; why: string }[] } | null }>(
        `select r.status, r.bureau, r.credit_score, r.report_date, r.expires_at, d.insights
           from public.credit_reports r left join public.credit_report_data d on d.report_id = r.id
          where r.user_id = $1 order by r.created_at desc limit 1`,
        [ctx.userId],
      );
      if (!r) return { note: "No credit report uploaded. Upload one at /credit-report/upload." };
      return {
        status: r.status,
        bureau: r.bureau,
        score: r.credit_score,
        report_date: r.report_date,
        valid_until: r.expires_at?.slice(0, 10) ?? null,
        factors: (r.insights?.factors ?? []).map((f) => ({ factor: f.title, status: f.status, value: f.value })),
        improvement_plan: (r.insights?.improvement_plan ?? []).slice(0, 4).map((p) => `${p.action} (${p.why})`),
      };
    },
  },

  get_application_status: {
    personal: true,
    spec: { name: "get_application_status", description: "Status and timeline of the user's loan application.", parameters: obj(refProp) },
    schema: ref,
    run: async (i: { reference_no?: string }, ctx) => {
      const app = await latestApplication(ctx.userId!, i.reference_no);
      if (!app) return { note: "No applications found." };
      const history = await sql<{ to_status: string; created_at: string }>("select to_status, created_at from public.application_status_history where application_id = $1 order by created_at", [app.id]);
      return {
        reference_no: app.reference_no,
        product: app.product,
        status: app.status,
        amount: r0(Number(app.amount)),
        emi: r0(Number(app.emi)),
        rate_pct: Number(app.rate),
        timeline: history.map((h) => `${h.created_at.slice(0, 10)}: ${h.to_status}`),
        url: `/my-loans/${app.id}`,
      };
    },
  },

  get_repayment_schedule: {
    personal: true,
    spec: { name: "get_repayment_schedule", description: "Repayment progress of the user's active loan: EMIs paid, overdue, the next few due, and the early-warning risk.", parameters: obj(refProp) },
    schema: ref,
    run: async (i: { reference_no?: string }, ctx) => {
      const app = await sqlOne<{ id: string; reference_no: string; status: string }>(
        `select id, reference_no, status from public.loan_applications where user_id = $1 and status in ('active', 'closed')
           and ($2::text is null or reference_no = $2) order by created_at desc limit 1`,
        [ctx.userId, i.reference_no ?? null],
      );
      if (!app) return { note: "No disbursed loans yet." };
      const rows = await sql<{ month_no: number; due_date: string; emi: number; paid_amount: number; status: string }>(
        "select month_no, due_date, emi, paid_amount, status from public.repayment_schedules where application_id = $1 order by month_no",
        [app.id],
      );
      const ew = await sqlOne<{ miss_prob: number; risk_band: string; factors: { feature: string }[] }>(
        "select miss_prob, risk_band, factors from public.early_warnings where application_id = $1 order by month_no desc limit 1",
        [app.id],
      );
      return {
        reference_no: app.reference_no,
        status: app.status,
        paid: rows.filter((r) => r.status === "paid").length,
        total: rows.length,
        overdue: rows.filter((r) => r.status === "overdue").map((r) => ({ emi_no: r.month_no, due: r.due_date, amount: r0(r.emi - r.paid_amount) })),
        next_due: rows.filter((r) => r.status !== "paid" && r.status !== "overdue").slice(0, 3).map((r) => ({ emi_no: r.month_no, due: r.due_date, amount: r0(r.emi - r.paid_amount) })),
        early_warning: ew ? { miss_chance_pct: Math.round(Number(ew.miss_prob) * 100), band: ew.risk_band, reasons: ew.factors.map((f) => EW_FACTOR_LABELS[f.feature] ?? f.feature) } : null,
        url: `/repayments/${app.id}`,
      };
    },
  },

  explain_decision: {
    personal: true,
    spec: { name: "explain_decision", description: "Why the user's application was approved or rejected: the officer's reason and the model's main factors.", parameters: obj(refProp) },
    schema: ref,
    run: async (i: { reference_no?: string }, ctx) => {
      const app = await latestApplication(ctx.userId!, i.reference_no);
      if (!app) return { note: "No applications found." };
      const pred = app.assessment_id
        ? await sqlOne<{ approval_prob: number; risk_band: string; shap: { positive?: { label: string }[]; negative?: { label: string }[] }; counterfactuals: unknown }>(
            "select approval_prob, risk_band, shap, counterfactuals from public.predictions where assessment_id = $1",
            [app.assessment_id],
          )
        : null;
      return {
        reference_no: app.reference_no,
        status: app.status,
        officer_reason: app.decision_reason,
        model: pred
          ? {
              approval_pct: Math.round(Number(pred.approval_prob) * 100),
              risk_band: pred.risk_band,
              helped: (pred.shap.positive ?? []).slice(0, 3).map((f) => f.label),
              hurt: (pred.shap.negative ?? []).slice(0, 3).map((f) => f.label),
              what_would_help: pred.counterfactuals,
            }
          : null,
      };
    },
  },

  talk_to_loan_officer: {
    personal: true,
    spec: {
      name: "talk_to_loan_officer",
      description: "Create a support ticket so a human loan officer contacts the user. Use when the user asks for a person, or the question needs a human decision.",
      parameters: obj({ subject: { type: "string", description: "Short subject" }, summary: { type: "string", description: "What the user needs, in 1-3 sentences" } }, ["subject", "summary"]),
    },
    schema: z.object({ subject: z.string().min(3).max(200), summary: z.string().min(5).max(2000) }),
    run: async (i: { subject: string; summary: string }, ctx) => {
      const open = await sqlOne<{ n: number }>("select count(*)::int as n from public.support_tickets where user_id = $1 and status in ('open', 'in_progress')", [ctx.userId]);
      if ((open?.n ?? 0) >= 3) return { error: "The user already has 3 open tickets; an officer will reply to those first." };
      return createSupportTicket(ctx.userId!, i.subject, i.summary, ctx.conversation);
    },
  },
};

/** Create a support ticket (also used by the "Talk to a loan officer" button). */
export async function createSupportTicket(userId: string, subject: string, body: string, conversation: { role: string; content: string }[]) {
  const [ticket] = await sql<{ id: string }>(
    "insert into public.support_tickets (user_id, subject, body, context) values ($1, $2, $3, $4) returning id",
    [userId, maskPii(subject), maskPii(body), JSON.stringify({ source: "assistant", conversation: conversation.slice(-8).map((m) => ({ role: m.role, content: maskPii(m.content).slice(0, 1000) })) })],
  );
  await notify(userId, {
    type: "support.created",
    title: "A loan officer will contact you",
    body: `We've passed your question to a loan officer: "${maskPii(subject)}". You'll get their reply here.`,
    link: "/notifications",
  });
  return { ticket_id: ticket!.id.slice(0, 8), status: "open", note: "Tell the user an officer will reply in their notifications, usually within one working day." };
}

export function toolsFor(signedIn: boolean): ToolSpec[] {
  return Object.values(TOOLS)
    .filter((t) => signedIn || !t.personal)
    .map((t) => t.spec);
}

/** Run a tool by name for this user. Errors come back as data for the model. */
export async function runTool(name: string, input: unknown, ctx: ToolContext): Promise<unknown> {
  const tool = TOOLS[name];
  if (!tool) return { error: `Unknown tool ${name}` };
  if (tool.personal && !ctx.userId) return { error: "The user is not signed in. Ask them to sign in for personal answers." };
  const parsed = tool.schema.safeParse(input ?? {});
  if (!parsed.success) return { error: `Invalid input: ${parsed.error.issues[0]?.message ?? "check the fields"}` };
  try {
    return await tool.run(parsed.data as never, ctx);
  } catch (err) {
    console.error("assistant_tool_failed", name, err instanceof Error ? err.message : err);
    return { error: "This information is unavailable right now." };
  }
}
