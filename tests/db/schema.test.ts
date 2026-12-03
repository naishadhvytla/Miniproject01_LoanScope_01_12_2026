/**
 * Database integration tests: the rules Postgres enforces on its own, whatever
 * the app does (ported from the earlier pgTAP suite). Every test runs in a
 * transaction that is rolled back. Needs a migrated database (DATABASE_URL).
 *   npm run test:db
 */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set (copy .env.example to .env.local and run npm run db:migrate).");
const local = /localhost|127\.0\.0\.1/.test(url);
const client = new pg.Client({ connectionString: url.replace(/[?&]sslmode=[^&]*/, ""), ssl: local ? undefined : { rejectUnauthorized: false } });

beforeAll(() => client.connect());
afterAll(() => client.end());
beforeEach(() => client.query("begin"));
afterEach(() => client.query("rollback"));

async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  return (await client.query(text, params as never[])).rows as T[];
}
/** Expect a statement to fail, without aborting the surrounding transaction. */
async function fails(text: string, params: unknown[], message: RegExp) {
  await client.query("savepoint s");
  try {
    await client.query(text, params as never[]);
  } catch (err) {
    await client.query("rollback to savepoint s");
    expect((err as Error).message).toMatch(message);
    return;
  }
  throw new Error(`expected failure: ${message}`);
}

const COMPLETE = {
  full_name: "Test Person", dob: "1990-01-01", phone: "+919876543210", address_line1: "1 Test Road", city: "Pune", state: "Maharashtra",
  pincode: "411001", employment_type: "salaried", employer_name: "Acme", years_in_current_job: 3, monthly_income: 100000,
  monthly_expenses: 30000, existing_emis: 0, dependants: 0, residence_type: "rented",
};

async function customer(extra: Record<string, unknown> = COMPLETE) {
  const id = randomUUID();
  const keys = Object.keys(extra);
  await q(
    `insert into public.profiles (id, email, pan_hash, ${keys.map((k) => `"${k}"`).join(", ")})
     values ($1, $2, $3, ${keys.map((_, i) => `$${i + 4}`).join(", ")})`,
    [id, `${id}@db.test`, randomUUID().replaceAll("-", "").padEnd(64, "0"), ...keys.map((k) => extra[k])],
  );
  return id;
}
const officer = async () => {
  const id = randomUUID();
  await q("insert into public.profiles (id, email, role) values ($1, $2, 'loan_officer')", [id, `${id}@db.test`]);
  return id;
};
const productId = async (slug = "personal-loan") => (await q<{ id: string }>("select id from public.loan_products where slug = $1", [slug]))[0]!.id;

async function report(userId: string, { status = "analysed", daysValid = 60 } = {}) {
  const [r] = await q<{ id: string }>(
    `insert into public.credit_reports (user_id, mime_type, status, report_date, expires_at, credit_score)
     values ($1, 'application/pdf', $2, current_date - 10, now() + make_interval(days => $3), 780) returning id`,
    [userId, status, daysValid],
  );
  return r!.id;
}
async function assessment(userId: string, reportId: string, product: string, status = "eligible", safe = 500000) {
  const [a] = await q<{ id: string }>(
    `insert into public.eligibility_assessments (user_id, report_id, product_id, status, inputs_hash, expires_at)
     values ($1, $2, $3, $4, 'h', now() + interval '30 days') returning id`,
    [userId, reportId, product, status],
  );
  await q(
    `insert into public.predictions (assessment_id, approval_prob, default_prob, risk_band, max_safe_amount, predicted_rate, model_version)
     values ($1, 0.8, 0.03, 'low', $2, 11.5, 'test')`,
    [a!.id, safe],
  );
  return a!.id;
}
const newApplication = (userId: string, product: string, amount = 300000, status = "submitted") =>
  q<{ id: string; assessment_id: string | null; submitted_at: string | null }>(
    `insert into public.loan_applications (user_id, product_id, amount, tenure_months, rate, emi, status)
     values ($1, $2, $3, 36, 11.5, 9893, $4) returning id, assessment_id, submitted_at`,
    [userId, product, amount, status],
  );

describe("profiles", () => {
  it("computes completeness in the database", async () => {
    const full = await customer();
    const partial = await customer({ full_name: "Half Done", employment_type: "salaried" });
    const rows = await q<{ id: string; completeness: number }>("select id, completeness from public.profiles where id = any($1)", [[full, partial]]);
    expect(rows.find((r) => r.id === full)?.completeness).toBe(100);
    expect(rows.find((r) => r.id === partial)?.completeness).toBeLessThan(50);
  });

  it("allows one account per PAN and only masked PANs", async () => {
    const id = await customer();
    const [row] = await q<{ pan_hash: string }>("select pan_hash from public.profiles where id = $1", [id]);
    const panHash = row!.pan_hash;
    await fails("insert into public.profiles (id, email, pan_hash) values ($1, 'dup@db.test', $2)", [randomUUID(), panHash], /duplicate key/);
    await fails("update public.profiles set pan_masked = 'ABCDE1234F' where id = $1", [id], /pan_masked/);
  });
});

describe("eligibility gate", () => {
  it("needs the applicant's own, valid report and a complete profile", async () => {
    const product = await productId();
    const user = await customer();
    const other = await customer();
    const valid = await report(user);
    await expect(assessment(user, valid, product)).resolves.toBeTruthy();
    await fails(
      "insert into public.eligibility_assessments (user_id, report_id, product_id, status, inputs_hash, expires_at) values ($1, $2, $3, 'eligible', 'h', now() + interval '1 day')",
      [other, valid, product],
      /own credit report/,
    );
    const expired = await report(user, { daysValid: -1 });
    await fails(
      "insert into public.eligibility_assessments (user_id, report_id, product_id, status, inputs_hash, expires_at) values ($1, $2, $3, 'eligible', 'h', now() + interval '1 day')",
      [user, expired, product],
      /not analysed or has expired/,
    );
    const half = await customer({ full_name: "Half Done" });
    const halfReport = await report(half);
    await fails(
      "insert into public.eligibility_assessments (user_id, report_id, product_id, status, inputs_hash, expires_at) values ($1, $2, $3, 'eligible', 'h', now() + interval '1 day')",
      [half, halfReport, product],
      /profile must be complete/,
    );
  });

  it("never lets a result outlive its report", async () => {
    const product = await productId();
    const user = await customer();
    const rep = await report(user, { daysValid: 5 });
    const id = await assessment(user, rep, product);
    const [row] = await q<{ ok: boolean }>(
      "select a.expires_at <= r.expires_at as ok from public.eligibility_assessments a join public.credit_reports r on r.id = a.report_id where a.id = $1",
      [id],
    );
    expect(row?.ok).toBe(true);
  });
});

describe("applications", () => {
  it("submits only when eligible and within the safe amount, and records history", async () => {
    const product = await productId();
    const user = await customer();
    await fails(
      "insert into public.loan_applications (user_id, product_id, amount, tenure_months, rate, emi, status) values ($1, $2, 100000, 36, 11.5, 3300, 'submitted')",
      [user, product],
      /not eligible/,
    );
    const rep = await report(user);
    const a = await assessment(user, rep, product, "eligible", 400000);
    await fails(
      "insert into public.loan_applications (user_id, product_id, amount, tenure_months, rate, emi, status) values ($1, $2, 450000, 36, 11.5, 14800, 'submitted')",
      [user, product],
      /exceeds the safe amount/,
    );
    const [app] = await newApplication(user, product);
    expect(app?.assessment_id).toBe(a);
    expect(app?.submitted_at).not.toBeNull();
    const history = await q("select to_status from public.application_status_history where application_id = $1", [app!.id]);
    expect(history).toEqual([{ to_status: "submitted" }]);
  });

  it("follows the status machine and re-checks eligibility at approval", async () => {
    const product = await productId();
    const user = await customer();
    const staff = await officer();
    const rep = await report(user);
    await assessment(user, rep, product);
    const [app] = await newApplication(user, product);
    await fails("update public.loan_applications set status = 'active' where id = $1", [app!.id], /cannot move an application from submitted to active/);
    await fails("update public.loan_applications set status = 'approved', decision_reason = 'Looks good to us' where id = $1", [app!.id], /deciding officer/);
    await fails("update public.loan_applications set status = 'approved', decided_by = $2 where id = $1", [app!.id, staff], /decision_reason/);
    await q("update public.credit_reports set expires_at = now() - interval '1 minute' where id = $1", [rep]);
    await fails(
      "update public.loan_applications set status = 'approved', decided_by = $2, decision_reason = 'Looks good to us' where id = $1",
      [app!.id, staff],
      /no longer eligible/,
    );
    await q("update public.credit_reports set expires_at = now() + interval '30 days' where id = $1", [rep]);
    await q("update public.loan_applications set status = 'approved', decided_by = $2, decision_reason = 'Looks good to us' where id = $1", [app!.id, staff]);
    const [decided] = await q<{ decided_at: string | null }>("select decided_at from public.loan_applications where id = $1", [app!.id]);
    expect(decided?.decided_at).not.toBeNull();
    await fails("insert into public.loan_applications (user_id, product_id, amount, tenure_months, rate, emi, status) values ($1, $2, 1000, 12, 10, 90, 'approved')", [user, product], /must start as draft or submitted/);
  });
});

describe("repayments", () => {
  async function approvedLoan() {
    const product = await productId();
    const user = await customer();
    const staff = await officer();
    const rep = await report(user);
    await assessment(user, rep, product);
    const [app] = await newApplication(user, product, 30000);
    await q("update public.loan_applications set status = 'approved', decided_by = $2, decision_reason = 'Approved for test' where id = $1", [app!.id, staff]);
    return app!.id;
  }
  const schedule = (appId: string, rows: number) =>
    q(
      `insert into public.repayment_schedules (application_id, month_no, due_date, emi, principal, interest, opening_balance, closing_balance)
       select $1, n, current_date + (n * 30), 10000, 9700, 300, 30000 - (n - 1) * 10000, 30000 - n * 10000 from generate_series(1, $2) n`,
      [appId, rows],
    );

  it("needs an approved loan and a schedule before the loan is active", async () => {
    const product = await productId();
    const user = await customer();
    const rep = await report(user);
    await assessment(user, rep, product);
    const [draft] = await newApplication(user, product, 30000);
    await fails(
      "insert into public.repayment_schedules (application_id, month_no, due_date, emi, principal, interest, opening_balance, closing_balance) values ($1, 1, current_date, 1, 1, 0, 1, 0)",
      [draft!.id],
      /needs an approved loan/,
    );
    const appId = await approvedLoan();
    await q("update public.loan_applications set status = 'disbursed' where id = $1", [appId]);
    await fails("update public.loan_applications set status = 'active' where id = $1", [appId], /needs a repayment schedule/);
    await schedule(appId, 3);
    await q("update public.loan_applications set status = 'active' where id = $1", [appId]);
  });

  it("locks schedule amounts, never reduces payments, and closes only when all is paid", async () => {
    const appId = await approvedLoan();
    await q("update public.loan_applications set status = 'disbursed' where id = $1", [appId]);
    await schedule(appId, 2);
    await q("update public.loan_applications set status = 'active' where id = $1", [appId]);
    await fails("update public.repayment_schedules set emi = 1 where application_id = $1 and month_no = 1", [appId], /cannot be changed/);
    await q("update public.repayment_schedules set paid_amount = 10000, paid_at = now() where application_id = $1 and month_no = 1", [appId]);
    const [first] = await q<{ status: string }>("select status from public.repayment_schedules where application_id = $1 and month_no = 1", [appId]);
    expect(first?.status).toBe("paid");
    await fails("update public.repayment_schedules set paid_amount = 0 where application_id = $1 and month_no = 1", [appId], /cannot be reduced/);
    await fails("update public.loan_applications set status = 'closed' where id = $1", [appId], /every instalment is paid/);
    await q("update public.repayment_schedules set paid_amount = 10000, paid_at = now() where application_id = $1 and month_no = 2", [appId]);
    await q("update public.loan_applications set status = 'closed' where id = $1", [appId]);
  });

  it("derives instalment status from dates and payments", async () => {
    const rows = await q<{ s: string }>(
      `select app.instalment_status(d, 1000, p, current_date) as s from (values
         (current_date - 1, 0::numeric), (current_date + 2, 0), (current_date + 20, 0), (current_date + 20, 400), (current_date - 5, 999.6)) v(d, p)`,
    );
    expect(rows.map((r) => r.s)).toEqual(["overdue", "due", "upcoming", "partially_paid", "paid"]);
  });
});
